import type { AIPermission } from './ai'

export interface OpenCodeRequest {
  conversationId?: string
  permission?: AIPermission
  id: string
  projectDir: string
  model: string
  mode: 'plan' | 'agent'
  prompt: string
  images?: string[]
}

export type OpenCodeEvent =
  | { id: string; type: 'text' | 'activity'; text: string }
  | { id: string; type: 'approval'; callId: string; title: string; detail: string }
  | { id: string; type: 'tool'; callId: string; name: string; args: Record<string, string> }

export interface OpenCodeResult {
  ok: boolean
  message: string
  error?: string
}

export interface OpenCodeToolResult {
  ok: boolean
  data: unknown
}
