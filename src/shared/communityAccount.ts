/** 仅允许把展示资料交给渲染进程。登录凭据和 PKCE 参数始终留在主进程。 */
export interface CommunityProfile {
  uid: number
  username: string
  avatar: string
  expiresAt: number
}

export type CommunityAccountState =
  | { phase: 'unavailable' | 'signedOut' | 'starting' | 'checking' | 'finishing' | 'signingOut'; message?: string }
  | { phase: 'pending'; match: string }
  | { phase: 'signedIn'; profile: CommunityProfile; persistent: boolean }
  | { phase: 'offline'; profile?: CommunityProfile; message: string }

export type CommunityAction = 'status' | 'login' | 'cancel' | 'refresh' | 'logout' | 'devices' | 'quotaCenter'

export const COMMUNITY_ORIGIN = 'https://bbs.ycide.dev'
export const COMMUNITY_PLUGIN = COMMUNITY_ORIGIN + '/plugin.php?id=ycide:'
export const COMMUNITY_AI_PLUGIN = COMMUNITY_ORIGIN + '/plugin.php?id=ycideai:'
export const COMMUNITY_AI_ORIGIN = 'https://api.ycide.dev'

export interface CommunityQuota {
  uid: number
  available: number
  held: number
  used: number
  blocked: boolean
  enabled: boolean
  pro: boolean
}

export type CommunityQuotaResult = { ok: true; quota: CommunityQuota } | { ok: false; error: string }

export const COMMUNITY_MODELS = [
  { id: 'ycide:deepseek-flash', modelName: 'deepseek-flash', label: '社区额度 · DeepSeek Flash' },
  { id: 'ycide:deepseek-pro', modelName: 'deepseek-v4-pro', label: '社区额度 · DeepSeek Pro' },
] as const

export const communityModel = (id: string) => COMMUNITY_MODELS.find(item => item.id === id)
