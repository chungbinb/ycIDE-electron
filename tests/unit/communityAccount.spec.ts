import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { CommunityAccount } from '../../src/main/community/account'
import { CommunityApi } from '../../src/main/community/api'
import { createSessionStore } from '../../src/main/community/sessionStore'
import { COMMUNITY_PLUGIN, type CommunityAccountState } from '../../src/shared/communityAccount'

const active: CommunityAccount[] = []
afterEach(() => {
  for (const account of active.splice(0)) account.dispose()
})

function setup() {
  const ticket = randomBytes(32).toString('base64url')
  const token = randomBytes(32).toString('base64url')
  const code = randomBytes(32).toString('base64url')
  const profile = { uid: 17, username: '社区测试', expiresAt: Math.floor(Date.now() / 1000) + 86400, avatar: './data/avatar/example.jpg' }
  const calls: string[] = []
  const shown: CommunityAccountState[] = []
  const open = vi.fn(async (_url: string) => {})
  const focus = vi.fn()
  const storage = {
    read: vi.fn((): string | null => null),
    save: vi.fn((_value: string) => true),
    clear: vi.fn()
  }
  let pending: { port: number; state: string; challenge: string }
  const requestApi = vi.fn<typeof fetch>(async (url, config) => {
    expect(url).toBe(COMMUNITY_PLUGIN + 'api')
    expect(config).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store' })
    const body = JSON.parse(String(config?.body))
    calls.push(body.action)
    switch (body.action) {
      case 'prepare':
        expect(body).not.toHaveProperty('verifier')
        pending = body
        return Response.json({ ok: true, ticket, match: 'AA970E' })
      case 'exchange':
        expect(body.code).toBe(code)
        expect(body.state).toBe(pending.state)
        expect(createHash('sha256').update(body.verifier).digest('base64url')).toBe(pending.challenge)
        return Response.json({ ok: true, token, profile: { ...profile, privateData: 'not-for-renderer' } })
      case 'profile':
        expect(body.token).toBe(token)
        return Response.json({ ok: true, profile })
      case 'logout':
        expect(body.token).toBe(token)
        return Response.json({ ok: true, revoked: true })
      default:
        throw new Error('unexpected request')
    }
  })
  const account = new CommunityAccount({
    api: new CommunityApi(requestApi), storage, open, changed: state => shown.push(state), focus
  })
  active.push(account)
  const callback = (params: Record<string, string>, host?: string): Promise<number | undefined> => new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port: pending.port, method: 'GET',
      path: '/ycide/callback?' + new URLSearchParams({ state: pending.state, ...params }),
      headers: host ? { Host: host } : {}, agent: false
    }, response => {
      response.resume()
      response.on('end', () => resolve(response.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
  return { account, callback, code, token, profile, ticket, requestApi, storage, calls, shown, focus, open }
}

test('PKCE 登录只接受本机 Host、正确 state 和单个回调，状态中没有凭据', async () => {
  const t = setup()
  const { account, code, callback } = t
  await Promise.all([account.run('login'), account.run('login')])
  expect(t.open).toHaveBeenCalledExactlyOnceWith(COMMUNITY_PLUGIN + 'authorize&ticket=' + t.ticket)
  expect(await account.run('status')).toEqual({ phase: 'pending', match: 'AA970E' })
  expect(await callback({ code, state: 'wrong' })).toBe(400)
  expect(await callback({ code }, 'not-local.invalid')).toBe(400)
  expect(await callback({ code, error: 'access_denied' })).toBe(400)
  expect(t.calls).toEqual(['prepare'])
  expect(await callback({ code })).toBe(200)
  await expect(callback({ code })).rejects.toThrow()
  expect(t.calls).toEqual(['prepare', 'exchange'])
  expect(t.storage.save).toHaveBeenCalledWith(t.token)
  expect(t.focus).toHaveBeenCalledOnce()
  expect(await account.run('status')).toMatchObject({
    phase: 'signedIn', persistent: true,
    profile: { uid: 17, username: '社区测试', avatar: 'https://bbs.ycide.dev/data/avatar/example.jpg' }
  })
  const serialized = JSON.stringify(t.shown)
  for (const secret of [code, t.token, t.ticket, 'not-for-renderer']) expect(serialized).not.toContain(secret)
  await account.run('devices')
  expect(t.open).toHaveBeenLastCalledWith(COMMUNITY_PLUGIN + 'devices')
  await account.run('logout')
  expect(t.calls.at(-1)).toBe('logout')
  expect(t.storage.clear).toHaveBeenCalledOnce()
  expect(await account.run('status')).toMatchObject({ phase: 'signedOut' })
})

test('用户取消、浏览器拒绝均关闭回环监听，不能继续换取会话', async () => {
  const t = setup()
  await t.account.run('login')
  await t.account.run('cancel')
  await expect(t.callback({ code: t.code })).rejects.toThrow()
  await t.account.run('login')
  expect(await t.callback({ error: 'access_denied' })).toBe(200)
  expect(await t.account.run('status')).toMatchObject({ phase: 'signedOut' })
  expect(t.calls).toEqual(['prepare', 'prepare'])
  expect(t.storage.save).not.toHaveBeenCalled()
})

test('断网、HTML 维护页及非协议错误不清除凭据，收到明确撤销后清除', async () => {
  const t = setup()
  t.storage.read.mockReturnValue(t.token)
  t.requestApi.mockRejectedValueOnce(new Error('offline'))
  await t.account.restore()
  expect(await t.account.run('status')).toMatchObject({ phase: 'offline' })
  t.requestApi.mockResolvedValueOnce(new Response('<html>maintenance</html>', { status: 401 }))
  expect(await t.account.run('refresh')).toMatchObject({ phase: 'offline' })
  expect(t.storage.clear).not.toHaveBeenCalled()
  expect(await t.account.run('refresh')).toMatchObject({ phase: 'signedIn', persistent: true })
  t.requestApi.mockResolvedValueOnce(Response.json({ ok: false, error: 'invalid_session' }, { status: 401 }))
  expect(await t.account.run('refresh')).toMatchObject({ phase: 'signedOut' })
  expect(t.storage.clear).toHaveBeenCalledOnce()
})

test('退出时迟到的验证结果不会恢复会话，网络失败仍清除本机凭据', async () => {
  const t = setup()
  t.storage.read.mockReturnValue(t.token)
  await t.account.restore()
  let release!: (response: Response) => void
  t.requestApi.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const refresh = t.account.run('refresh')
  t.requestApi.mockRejectedValueOnce(new Error('offline'))
  expect(await t.account.run('logout')).toMatchObject({ phase: 'signedOut', message: expect.stringContaining('撤销') })
  release(Response.json({ ok: true, profile: t.profile }))
  await refresh
  expect(t.storage.clear).toHaveBeenCalledOnce()
  expect(await t.account.run('status')).toMatchObject({ phase: 'signedOut' })
})

test('刚登录时普通焦点切换不重复验证，从授权设备页面返回立即检查撤销', async () => {
  const t = setup()
  t.storage.read.mockReturnValue(t.token)
  await t.account.restore()
  t.account.refreshIfDue()
  expect(t.requestApi).toHaveBeenCalledOnce()
  await t.account.run('devices')
  t.requestApi.mockResolvedValueOnce(Response.json({ ok: false, error: 'invalid_session' }, { status: 401 }))
  t.account.refreshIfDue()
  await vi.waitFor(() => expect(t.shown.at(-1)).toMatchObject({ phase: 'signedOut' }))
  expect(t.storage.clear).toHaveBeenCalledOnce()
})

test('准备阶段取消后，即使服务器稍后返回也不会打开浏览器', async () => {
  const t = setup()
  let release!: (response: Response) => void
  t.requestApi.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const login = t.account.run('login')
  await vi.waitFor(() => expect(t.requestApi).toHaveBeenCalledOnce())
  expect(await t.account.run('cancel')).toMatchObject({ phase: 'signedOut' })
  release(Response.json({ ok: true, ticket: t.ticket, match: 'AA970E' }))
  await login
  expect(t.open).not.toHaveBeenCalled()
  expect(t.storage.save).not.toHaveBeenCalled()
})

test('拒绝非预期的授权链接和第三方头像，浏览器打开失败允许重试', async () => {
  const t = setup()
  t.requestApi.mockResolvedValueOnce(Response.json({ ok: true, ticket: 'invalid&url=https://example.org', match: 'AA970E' }))
  expect(await t.account.run('login')).toMatchObject({ phase: 'signedOut' })
  expect(t.open).not.toHaveBeenCalled()
  t.open.mockRejectedValueOnce(new Error('no browser'))
  expect(await t.account.run('login')).toMatchObject({ phase: 'signedOut' })
  await t.account.run('login')
  t.storage.save.mockReturnValue(false)
  t.requestApi.mockResolvedValueOnce(Response.json({ ok: true, token: t.token, profile: { ...t.profile, avatar: '//example.org/avatar' } }))
  await t.callback({ code: t.code })
  expect(await t.account.run('status')).toMatchObject({ phase: 'signedIn', persistent: false, profile: { avatar: '' } })
  expect(t.storage.clear).toHaveBeenCalledOnce()
})

test('只允许加密落盘，系统密钥环不可用时不保存明文', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ycide-community-unit-'))
  try {
    const file = join(dir, 'session.bin')
    const token = randomBytes(32).toString('base64url')
    const storage = {
      isEncryptionAvailable: vi.fn(() => false),
      getSelectedStorageBackend: () => 'gnome_libsecret' as const,
      encryptString: vi.fn(() => Buffer.from('sealed')),
      decryptString: vi.fn(() => token)
    }
    const store = createSessionStore(file, storage)
    expect(store.save(token)).toBe(false)
    expect(store.read()).toBeNull()
    expect(storage.encryptString).not.toHaveBeenCalled()
    storage.isEncryptionAvailable.mockReturnValue(true)
    expect(store.save(token)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('sealed')
    expect(store.read()).toBe(token)
    store.clear()
    expect(store.read()).toBeNull()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
