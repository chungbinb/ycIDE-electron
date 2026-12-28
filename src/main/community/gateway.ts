import { randomUUID } from 'node:crypto'
import type { AIModelEndpoint } from '../../shared/ai'
import { COMMUNITY_AI_ORIGIN, type COMMUNITY_MODELS, type CommunityQuotaResult } from '../../shared/communityAccount'
import { CommunityError, readCommunityJson } from './api'

export interface CommunityAccess {
  uid: number
  session: symbol
  authorize(signal?: AbortSignal): Promise<string>
}

const signIn = '请先在左侧「社区账号」登录，再使用社区额度。'
const endpoint = COMMUNITY_AI_ORIGIN + '/v1/chat/completions'
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

export async function readQuota(access?: CommunityAccess, send = fetch): Promise<CommunityQuotaResult> {
  if (!access) return { ok: false, error: signIn }
  try {
    const signal = AbortSignal.timeout(18_000)
    const ticket = await access.authorize(signal)
    const response = await send(COMMUNITY_AI_ORIGIN + '/v1/quota', {
      method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal,
      headers: { Authorization: 'Bearer ' + ticket, Accept: 'application/json' }
    })
    const { uid, available, held, used, blocked, enabled, pro } = await readCommunityJson(response)
    if (!response.ok || uid !== access.uid || !count(available) || !count(held) || !count(used) ||
        typeof enabled !== 'boolean' || typeof blocked !== 'boolean' || typeof pro !== 'boolean') throw new Error()
    return { ok: true, quota: { uid, available, held, used, blocked, enabled, pro } }
  } catch {
    return { ok: false, error: '暂时无法读取社区额度，请稍后刷新。' }
  }
}

// 与插件和个人 Key 的请求彻底分开。仅允许将单次票据发给固定网关，禁止重定向及自动重试。
export function communityEndpoint(model: typeof COMMUNITY_MODELS[number], access?: CommunityAccess, send = fetch): AIModelEndpoint {
  return {
    id: model.id, endpoint, modelName: model.modelName, session: access?.session,
    request: async (url, init) => {
      if (url !== endpoint || init?.method !== 'POST' || typeof init.body !== 'string') {
        throw new Error('社区模型请求无效。')
      }
      const id = randomUUID().replace(/-/g, '')
      const timeout = AbortSignal.timeout(285_000)
      const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
      try {
        if (!access) throw new CommunityError(signIn)
        const ticket = await access.authorize(signal)
        const response = await send(endpoint, {
          method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', signal,
          headers: { Authorization: 'Bearer ' + ticket, 'Content-Type': 'application/json', 'X-Request-ID': id },
          body: init.body,
        })
        const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        if (type === 'application/json' || (response.ok && type === 'text/event-stream')) return response
        await response.body?.cancel()
        throw new Error()
      } catch (error) {
        if (init.signal?.aborted) throw error
        const message = error instanceof CommunityError ? error.message : '社区 AI 连接异常，请先核对额度记录。请求号 ' + id
        return Response.json({ error: { message } }, { status: error instanceof CommunityError ? 401 : 502 })
      }
    }
  }
}
