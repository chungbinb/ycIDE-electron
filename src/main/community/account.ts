import { createHash, randomBytes } from 'node:crypto'
import { COMMUNITY_AI_PLUGIN, COMMUNITY_PLUGIN, type CommunityAccountState, type CommunityAction, type CommunityProfile } from '../../shared/communityAccount'
import type { CommunityAccess } from './gateway'
import { CommunityApi, CommunityError } from './api'
import { listenForCommunityLogin, type LoginListener, type LoginReply, type LoginResult } from './loopback'
import type { CommunitySessionStore } from './sessionStore'

interface AccountOptions {
  api: CommunityApi
  storage: CommunitySessionStore
  open: (url: string) => Promise<void>
  changed: (state: CommunityAccountState) => void
  focus: () => void
}

interface LoginAttempt {
  controller: AbortController
  timer: ReturnType<typeof setTimeout>
  listener?: LoginListener
}

function message(error: unknown): string {
  return error instanceof CommunityError ? error.message : '无法完成社区登录，请重试。'
}

export class CommunityAccount {
  private state: CommunityAccountState = { phase: 'signedOut' }
  private token: string | null = null
  private session = Symbol()
  private profile?: CommunityProfile
  private persistent = false
  private login?: LoginAttempt
  private checking?: AbortController
  private lastChecked = 0
  private disposed = false

  constructor(private readonly options: AccountOptions) {}

  private show(state: CommunityAccountState): void {
    if (this.disposed) return
    this.state = state
    this.options.changed(state)
  }

  async restore(): Promise<void> {
    try {
      this.token = this.options.storage.read()
    } catch {
      this.show({ phase: 'signedOut', message: '无法读取本机登录记录，请重新登录。' })
      return
    }
    if (this.token) {
      this.persistent = true
      await this.refresh()
    }
  }

  async run(action: CommunityAction): Promise<CommunityAccountState> {
    if (this.disposed) return this.state
    switch (action) {
      case 'login':
        if (this.state.phase === 'signedOut') await this.startLogin()
        break
      case 'cancel':
        if (this.login && this.state.phase !== 'finishing') this.cancel(this.login)
        break
      case 'refresh':
        await this.refresh()
        break
      case 'logout':
        if (this.token) await this.logout()
        break
      case 'devices':
        // 用户可能在浏览器中撤销本机授权，回到编辑器后立即重新检查。
        this.lastChecked = 0
        await this.options.open(COMMUNITY_PLUGIN + 'devices')
        break
      case 'quotaCenter':
        await this.options.open(COMMUNITY_AI_PLUGIN + 'portal')
        break
      case 'status':
        break
      default:
        throw new Error('不支持的账号操作')
    }
    return this.state
  }

  // 长任务只绑定本次登录。每次请求重新换票，切换账号后旧任务不能使用新账号的额度。
  aiAccess(): CommunityAccess | undefined {
    if (this.disposed || this.state.phase !== 'signedIn' || !this.token) return
    const uid = this.state.profile.uid
    const session = this.session
    const current = (): boolean => !this.disposed && session === this.session &&
      this.state.phase === 'signedIn' && this.state.profile.uid === uid && this.state.profile.expiresAt > Date.now() / 1000
    return {
      uid, session,
      authorize: async signal => {
        if (!current() || !this.token) throw new CommunityError('账号已变更或授权过期，请重新登录。')
        try {
          const ticket = await this.options.api.aiTicket(this.token, signal)
          if (!current()) throw new CommunityError('社区账号已变更，请重新发起请求。')
          return ticket
        } catch (error) {
          if (current() && error instanceof CommunityError && error.revoke) {
            this.forget()
            this.show({ phase: 'signedOut', message: message(error) })
          }
          throw error
        }
      }
    }
  }

  private cancel(attempt: LoginAttempt, reason?: string): void {
    if (this.login !== attempt) return
    this.login = undefined
    clearTimeout(attempt.timer)
    attempt.controller.abort()
    attempt.listener?.close()
    this.show({ phase: 'signedOut', message: reason })
  }

  private async startLogin(): Promise<void> {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(32).toString('base64url')
    const attempt: LoginAttempt = {
      controller: new AbortController(),
      timer: setTimeout(() => this.cancel(attempt, '等待授权超时，请重新登录。'), 300_000)
    }
    this.login = attempt
    this.show({ phase: 'starting' })
    const listenFailed = (): void => this.cancel(attempt, '无法启动本机登录回调，请重试。')
    try {
      attempt.listener = await listenForCommunityLogin(
        state, reply => this.finishLogin(attempt, reply, state, verifier), listenFailed
      )
    } catch {
      listenFailed()
      return
    }
    if (this.login !== attempt) {
      attempt.listener.close()
      return
    }
    try {
      const { url, match } = await this.options.api.prepare(attempt.listener.port, challenge, state, attempt.controller.signal)
      if (this.login !== attempt) return
      this.show({ phase: 'pending', match })
      await this.options.open(url)
    } catch (error) {
      this.cancel(attempt, error instanceof CommunityError ? error.message : '无法打开系统浏览器，请检查默认浏览器设置。')
    }
  }

  private async finishLogin(attempt: LoginAttempt, reply: LoginReply, state: string, verifier: string): Promise<LoginResult> {
    if (this.login !== attempt) return 'failure'
    clearTimeout(attempt.timer)
    if ('denied' in reply) {
      this.login = undefined
      this.show({ phase: 'signedOut', message: '已取消本次登录。' })
      this.options.focus()
      return 'denied'
    }
    this.show({ phase: 'finishing' })
    try {
      const { token, profile } = await this.options.api.exchange(reply.code, state, verifier, attempt.controller.signal)
      if (this.login !== attempt) return 'failure'
      this.token = token
      this.profile = profile
      this.persistent = this.options.storage.save(token)
      if (!this.persistent) {
        // 本次已经换了账号，不能在密钥环恢复后自动登录之前的账号。
        try { this.options.storage.clear() } catch { /* 仍仅在内存中保持本次登录 */ }
      }
      this.lastChecked = Date.now()
      this.show({ phase: 'signedIn', profile, persistent: this.persistent })
      return 'success'
    } catch (error) {
      if (this.login === attempt) this.show({ phase: 'signedOut', message: message(error) })
      return 'failure'
    } finally {
      if (this.login === attempt) {
        this.login = undefined
        this.options.focus()
      }
    }
  }

  refreshIfDue(): void {
    // 返回编辑器时检查设备授权；频繁切换窗口无需重复访问服务。
    if (Date.now() - this.lastChecked > 60_000 || (this.profile && this.profile.expiresAt <= Date.now() / 1000)) {
      void this.refresh()
    }
  }

  private async refresh(): Promise<void> {
    if (!this.token || this.checking || this.disposed) return
    const controller = new AbortController()
    this.checking = controller
    this.lastChecked = Date.now()
    if (!this.profile) this.show({ phase: 'checking' })
    try {
      const profile = await this.options.api.current(this.token, controller.signal)
      if (controller.signal.aborted) return
      this.profile = profile
      this.show({ phase: 'signedIn', profile, persistent: this.persistent })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof CommunityError && error.revoke) {
        this.forget()
        this.show({ phase: 'signedOut', message: message(error) })
      } else {
        // 暂时离线或网站维护不能销毁原凭据，也不能当成验证成功。
        this.show({ phase: 'offline', profile: this.profile, message: message(error) })
      }
    } finally {
      if (this.checking === controller) this.checking = undefined
    }
  }

  private forget(): boolean {
    this.session = Symbol()
    this.checking?.abort()
    this.checking = undefined
    this.profile = undefined
    this.token = null
    this.persistent = false
    try {
      this.options.storage.clear()
      return true
    } catch { return false }
  }

  private async logout(): Promise<void> {
    const token = this.token
    if (!token) return
    const removed = this.forget()
    this.show({ phase: 'signingOut' })
    try {
      await this.options.api.logout(token)
      this.show({ phase: 'signedOut' })
    } catch {
      this.show({ phase: 'signedOut', message: removed
        ? '已退出本机。未能连接社区，请在“授权设备”中撤销本次授权。'
        : '未能清除登录记录，请在社区“授权设备”中撤销本次授权。' })
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.login) this.cancel(this.login)
    this.checking?.abort()
    this.token = null
  }
}
