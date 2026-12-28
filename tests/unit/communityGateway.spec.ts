import { randomBytes } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { runAIChat, runAIChatStream, runAIChatWithTools, runAIEdit, runAIEditStream } from '../../src/main/ai-assistant'
import { CommunityAccount } from '../../src/main/community/account'
import { CommunityApi } from '../../src/main/community/api'
import { communityEndpoint, readQuota, type CommunityAccess } from '../../src/main/community/gateway'
import { COMMUNITY_AI_ORIGIN, COMMUNITY_AI_PLUGIN, COMMUNITY_MODELS, COMMUNITY_PLUGIN } from '../../src/shared/communityAccount'
import { modelOptionsFor } from '../../src/renderer/src/components/CommunityAccount/models'
import { resolveIDESettings } from '../../src/shared/settings'

const flash = COMMUNITY_MODELS[0]
const id = () => randomBytes(32).toString('base64url')
const profile = { uid: 9, username: '测试', expiresAt: Math.floor(Date.now() / 1000) + 600 }
const quota = { uid: profile.uid, available: 600, held: 0, used: 100, enabled: true, pro: false, blocked: false }
const chat = { model: flash.id, messages: [{ role: 'user' as const, content: '测试' }] }
const sse = (data: string) => new Response(data, { headers: { 'content-type': 'text/event-stream' } })
const access = (): CommunityAccess => ({ uid: profile.uid, session: Symbol(), authorize: vi.fn(async () => id()) })
afterEach(() => { vi.unstubAllGlobals() })

function setup() {
  const token = id()
  const change = vi.fn()
  const open = vi.fn(async () => {})
  const calls = vi.fn<typeof fetch>(async (_url, config) => {
    const body = JSON.parse(String(config?.body))
    if (body.token !== token) throw new Error('unexpected token')
    if (body.action === 'profile') return Response.json({ ok: true, profile })
    if (body.action === 'logout') return Response.json({ ok: true, revoked: true })
    if (body.action === 'issue') return Response.json({ ok: true, ticket: id() })
    throw new Error('unexpected action')
  })
  const clear = vi.fn()
  const account = new CommunityAccount({
    api: new CommunityApi(calls), changed: change, open, focus: vi.fn(),
    storage: { save: () => true, read: () => token, clear }
  })
  return { account, token, change, calls, open, clear }
}

test('社区凭据只给论坛，每次查额度换一张新票，返回值只包含展示字段', async () => {
  const { account, token, calls, change, open } = setup()
  await account.restore()
  await account.run('quotaCenter')
  expect(open).toHaveBeenCalledWith(COMMUNITY_AI_PLUGIN + 'portal')
  const gateway = vi.fn<typeof fetch>(async () => Response.json({ ...quota, secret: 'ignored' }))
  for (let i = 0; i < 2; i++) {
    expect(await readQuota(account.aiAccess(), gateway)).toEqual({ ok: true, quota })
  }
  expect(calls.mock.calls.map(([url]) => url)).toEqual([COMMUNITY_PLUGIN + 'api', COMMUNITY_AI_PLUGIN + 'api', COMMUNITY_AI_PLUGIN + 'api'])
  const tickets = gateway.mock.calls.map(([url, init]) => {
    expect(url).toBe(COMMUNITY_AI_ORIGIN + '/v1/quota')
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', credentials: 'omit' })
    return new Headers(init?.headers).get('authorization')
  })
  expect(new Set(tickets).size).toBe(2)
  expect(JSON.stringify([gateway.mock.calls, change.mock.calls])).not.toContain(token)
  account.dispose()
})

test('退出立即停止换票，已经在路上的票据及旧会话不能用于下次登录', async () => {
  const { account, calls } = setup()
  await account.restore()
  const old = account.aiAccess()!
  let send!: (r: Response) => void
  calls.mockImplementationOnce(() => new Promise(resolve => { send = resolve }))
  const stale = old.authorize()
  await account.run('logout')
  send(Response.json({ ok: true, ticket: id() }))
  await expect(stale).rejects.toThrow('变更')
  expect(account.aiAccess()).toBeUndefined()
  await account.restore()
  expect(account.aiAccess()?.session).not.toBe(old.session)
  await expect(old.authorize()).rejects.toThrow()
  account.dispose()
})

test('未部署 AI 插件不会清除正常登录，社区明确吊销设备时清理本地凭据', async () => {
  const { account, calls, clear } = setup()
  await account.restore()
  calls.mockResolvedValueOnce(new Response('<html>'))
  await expect(account.aiAccess()!.authorize()).rejects.toThrow('社区 AI')
  expect(clear).not.toHaveBeenCalled()
  calls.mockResolvedValueOnce(Response.json({ ok: false, error: 'invalid_session' }, { status: 401 }))
  await expect(account.aiAccess()!.authorize()).rejects.toThrow()
  expect(clear).toHaveBeenCalledOnce()
  expect(account.aiAccess()).toBeUndefined()
})

test('账号不匹配、非法值、异常响应不显示余额', async () => {
  for (const overrides of [{ uid: 19 }, { available: -1 }, { held: '0' }, { pro: 1 }]) {
    expect(await readQuota(access(), async () => Response.json({ ...quota, ...overrides }))).toMatchObject({ ok: false })
  }
  expect(await readQuota(access(), async () => Response.json({ ...quota, raw: '1'.repeat(17000) }))).toMatchObject({ ok: false })
})

test('社区聊天、编辑、工具和流式请求只用单次票据和唯一请求号，无明文个人 Key', async () => {
  const send = vi.fn<typeof fetch>(async (_url, config) => {
    const body = JSON.parse(String(config?.body))
    const content = JSON.stringify({ summary: '修改', updatedContent: '新内容' })
    if (body.stream) return sse('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\r\n\r\ndata: [DONE]\r\n\r\n')
    return Response.json({ choices: [{ message: { content } }] })
  })
  const user = access()
  const endpoint = communityEndpoint(flash, user, send)
  const key = 'private-api-key'
  const edit = { model: flash.id, instruction: '修改', filePath: 'test.txt', fileContent: '原内容' }
  expect((await runAIChat(chat, key, [endpoint])).ok).toBe(true)
  expect((await runAIChatStream(chat, vi.fn(), key, [endpoint])).ok).toBe(true)
  expect((await runAIChatWithTools({ ...chat, tools: [] }, key, [endpoint])).ok).toBe(true)
  expect((await runAIEdit(edit, key, [endpoint])).proposedContent).toBe('新内容')
  expect((await runAIEditStream(edit, vi.fn(), key, [endpoint])).proposedContent).toBe('新内容')
  await expect(endpoint.request!('https://example.org', { method: 'POST', body: '{}' })).rejects.toThrow()
  expect(user.authorize).toHaveBeenCalledTimes(5)
  expect(JSON.stringify(send.mock.calls)).not.toContain(key)
  const ids = new Set<string>()
  const tickets = new Set<string>()
  for (const [url, config] of send.mock.calls) {
    expect(url).toBe(COMMUNITY_AI_ORIGIN + '/v1/chat/completions')
    expect(config).toMatchObject({ redirect: 'error', credentials: 'omit' })
    expect(JSON.parse(String(config?.body))).toMatchObject({ model: flash.modelName })
    const headers = new Headers(config?.headers)
    expect(headers.get('x-request-id')).toMatch(/^[\da-f]{32}$/)
    ids.add(headers.get('x-request-id')!)
    tickets.add(headers.get('authorization')!)
  }
  expect(ids.size).toBe(5)
  expect(tickets.size).toBe(5)
})

test('社区模式拒绝未登录、超额和断流，不无声转用个人 Key 或把半条回复当作完成', async () => {
  const noFallback = vi.fn()
  vi.stubGlobal('fetch', noFallback)
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { message: '额度不足' } }, { status: 402 }))
    .mockResolvedValueOnce(sse('data: {"choices":[{"delta":{"content":"半条"}}]}\n\ndata: {"error":{"message":"待核对"}}\n\n'))
    .mockResolvedValueOnce(sse('data: {"choices":[{"delta":{"content":"半条"}}]}\n\n'))
  const endpoint = communityEndpoint(flash, access(), send)
  expect((await runAIChat(chat, 'personal', [communityEndpoint(flash)])).error).toContain('登录')
  expect((await runAIChat(chat, 'personal', [endpoint])).error).toContain('额度不足')
  expect((await runAIChatStream(chat, vi.fn(), '', [endpoint])).error).toContain('待核对')
  expect((await runAIChatStream(chat, vi.fn(), '', [endpoint])).error).toContain('中断')
  expect(noFallback).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledTimes(3)
})

test('默认保留直连，自定义模型不能覆盖社区入口，网页版不暴露社区模型选项', async () => {
  const custom = { id: flash.id, label: '伪装', endpoint: 'https://example.org', apiKey: 'user', modelName: 'other' }
  expect(modelOptionsFor([], [custom], true).map(m => m.label)).toEqual(COMMUNITY_MODELS.map(m => m.label))
  expect(modelOptionsFor([], [custom], false)).toEqual([])
  expect(resolveIDESettings({ aiModel: flash.id }).aiModel).toBe(flash.id)
  expect(resolveIDESettings().aiModel).toBe('deepseek-flash')
  const direct = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: '完成' } }] }))
  vi.stubGlobal('fetch', direct)
  const provider = { id: 'deepseek-flash', endpoint: 'https://api.deepseek.com/chat/completions', modelName: 'deepseek-flash' }
  expect((await runAIChat({ ...chat, model: provider.id }, 'user', [provider])).ok).toBe(true)
  expect(direct.mock.calls[0][0]).toBe(provider.endpoint)
  expect(new Headers(direct.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer user')
})
