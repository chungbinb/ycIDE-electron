import { COMMUNITY_AI_PLUGIN, COMMUNITY_PLUGIN, COMMUNITY_ORIGIN, type CommunityProfile } from '../../shared/communityAccount'

export class CommunityError extends Error {
  constructor(message: string, readonly revoke = false) {
    super(message)
  }
}

type JsonObject = Record<string, unknown>
const invalidResponse = (): CommunityError => new CommunityError('社区登录服务暂不可用，请稍后重试。')
const errorMessages: Record<string, string> = {
  expired_request: '登录请求已过期，请重新发起登录。',
  rate_limited: '登录请求过于频繁，请稍后再试。',
  invalid_grant: '授权校验未通过，请重新登录。',
  invalid_session: '登录已过期或授权已撤销，请重新登录。',
  account_unavailable: '社区账号当前不可用，请在社区检查账号状态。'
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

function profileOf(value: unknown): CommunityProfile {
  if (!value || typeof value !== 'object') throw invalidResponse()
  const { uid, username, avatar, expiresAt } = value as JsonObject
  if (typeof uid !== 'number' || !Number.isSafeInteger(uid) || uid < 1 ||
      typeof username !== 'string' || !username.trim() || username.length > 128 ||
      typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() / 1000) {
    throw invalidResponse()
  }
  let image = ''
  if (typeof avatar === 'string' && avatar && avatar.length < 1024) {
    try {
      const url = new URL(avatar, COMMUNITY_ORIGIN)
      if (url.origin === COMMUNITY_ORIGIN && !url.username && !url.password &&
          /^\/(?:data\/avatar\/|avatar\/|(?:uc_server\/)?avatar\.php$)/.test(url.pathname) &&
          !url.pathname.includes('/noavatar.')) image = url.href
    } catch { /* 自定义头像不可用时使用昵称首字 */ }
  }
  return { uid, username, avatar: image, expiresAt }
}

export async function readCommunityJson(response: Response): Promise<JsonObject> {
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json') ||
      !response.body || Number(response.headers.get('content-length')) > 16384) {
    await response.body?.cancel()
    throw invalidResponse()
  }
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > 16384) {
      await reader.cancel()
      throw invalidResponse()
    }
    parts.push(value)
  }
  const result: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (!result || typeof result !== 'object') throw invalidResponse()
  return result as JsonObject
}

export class CommunityApi {
  constructor(private readonly request: typeof fetch = fetch) {}

  private async post(body: JsonObject, signal?: AbortSignal, purpose: 'login' | 'ai' = 'login'): Promise<JsonObject> {
    const timeout = AbortSignal.timeout(12_000)
    try {
      const plugin = purpose === 'ai' ? COMMUNITY_AI_PLUGIN : COMMUNITY_PLUGIN
      const response = await this.request(plugin + 'api', {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body)
      })
      const data = await readCommunityJson(response)
      if (!response.ok || data.ok !== true) {
        const name = data.error
        if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(errorMessages, name)) throw invalidResponse()
        throw new CommunityError(errorMessages[name],
          (response.status === 401 && name === 'invalid_session') || (response.status === 403 && name === 'account_unavailable'))
      }
      return data
    } catch (error) {
      if (error instanceof CommunityError) throw error
      throw new CommunityError(timeout.aborted ? '连接社区超时，请稍后重试。' : '无法连接 ycIDE 社区，请检查网络后重试。')
    }
  }

  async prepare(port: number, challenge: string, state: string, signal: AbortSignal): Promise<{ url: string; match: string }> {
    const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
    const { ticket, match } = await this.post({ action: 'prepare', challenge, state, port, platform }, signal)
    if (!validId(ticket) || typeof match !== 'string' || !/^[0-9A-F]{6}$/.test(match)) throw invalidResponse()
    return { url: COMMUNITY_PLUGIN + 'authorize&ticket=' + ticket, match }
  }

  async exchange(code: string, state: string, verifier: string, signal: AbortSignal): Promise<{ token: string; profile: CommunityProfile }> {
    const data = await this.post({ action: 'exchange', code, state, verifier }, signal)
    if (!validId(data.token)) throw invalidResponse()
    return { token: data.token, profile: profileOf(data.profile) }
  }

  async current(token: string, signal: AbortSignal): Promise<CommunityProfile> {
    return profileOf((await this.post({ action: 'profile', token }, signal)).profile)
  }

  async aiTicket(token: string, signal?: AbortSignal): Promise<string> {
    try {
      const { ticket } = await this.post({ action: 'issue', token }, signal, 'ai')
      if (!validId(ticket)) throw invalidResponse()
      return ticket
    } catch (error) {
      if (error instanceof CommunityError && error.revoke) throw error
      throw new CommunityError('无法获取社区 AI 授权，请稍后重试。')
    }
  }

  async logout(token: string): Promise<void> {
    const result = await this.post({ action: 'logout', token })
    if (result.revoked !== true) throw invalidResponse()
  }
}
