import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from 'react'
import type { ChatEntry } from './ChatTimeline'

export type PanelMode = 'chat' | 'edit' | 'plan' | 'agent'
const modes: PanelMode[] = ['chat', 'edit', 'plan', 'agent']
type History = Record<PanelMode, ChatEntry[]>
type Conversation = History & {
  id: string
  mode: PanelMode
  title: string
  updatedAt: number
}
type Archive = { activeId: string; sessions: Conversation[] }

function newConversation(mode: PanelMode): Conversation {
  return { id: crypto.randomUUID(), mode, title: '', updatedAt: Date.now(), chat: [], plan: [], edit: [], agent: [] }
}

function firstTitle(history: History) {
  return modes.flatMap(mode => history[mode].filter(item => item.role === 'user'))
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))[0]?.content.trim().replace(/\s+/g, ' ').slice(0, 80) || ''
}

function restoreMessages(value: unknown): ChatEntry[] {
  if (!Array.isArray(value)) return []
  return value.filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string')
    .map(item => ({ ...item, images: undefined, reasoningDone: item.kind === 'reasoning' || item.reasoningDone }))
}

export function restoreArchive(raw: unknown, initialMode: PanelMode): Archive {
  const data = raw as Partial<Archive> | null
  const rows = Array.isArray(data?.sessions) ? data.sessions : [data]
  const ids = new Set<string>()
  const sessions: Conversation[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const item = row as Partial<Conversation>
    const history = {
      chat: restoreMessages(item.chat), plan: restoreMessages(item.plan),
      edit: restoreMessages(item.edit), agent: restoreMessages(item.agent),
    }
    const id = typeof item.id === 'string' && item.id && !ids.has(item.id) ? item.id : crypto.randomUUID()
    ids.add(id)
    sessions.push({
      ...history, id, mode: item.mode && modes.includes(item.mode) ? item.mode : initialMode,
      title: typeof item.title === 'string' ? item.title : firstTitle(history),
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    })
  }
  if (!sessions.length) sessions.push(newConversation(initialMode))
  const activeId = data?.activeId && ids.has(data.activeId) ? data.activeId : sessions[0].id
  return { activeId, sessions }
}

export function serializeArchive(archive: Archive) {
  const cap = (entries: ChatEntry[]) => entries.slice(-200).map(entry => ({ ...entry, images: undefined }))
  return { version: 2, activeId: archive.activeId, sessions: archive.sessions.map(item => ({
    ...item, chat: cap(item.chat), agent: cap(item.agent), plan: cap(item.plan), edit: cap(item.edit),
  })) }
}

// 项目切换或快速关闭再打开时，先等上次写入完成再读取。
const pending = new Map<string, Promise<unknown>>()
let temporary: Archive | undefined

export function useConversations(dir: string | null | undefined, initialMode: PanelMode) {
  const [archive, setArchive] = useState<Archive | null>(() => dir ? null : temporary ?? restoreArchive(null, initialMode))
  const [error, setError] = useState('')
  const snapshot = useRef<Archive | null>(null)
  const saved = useRef<Archive | null>(null)
  const save = useCallback(() => {
    const state = snapshot.current
    if (!state || saved.current === state) return
    saved.current = state
    if (!dir) { temporary = state; return }
    const payload = serializeArchive(state)
    const job = Promise.resolve(pending.get(dir)).then(() => window.api.project.saveAiChat(dir, payload))
      .then(() => setError(''))
      .catch(() => { saved.current = null; setError('会话记录保存失败，请检查项目目录是否可写。') })
      .finally(() => { if (pending.get(dir) === job) pending.delete(dir) })
    pending.set(dir, job)
  }, [dir])

  useEffect(() => {
    if (!dir) return
    let closed = false
    void (async () => {
      await pending.get(dir)
      if (closed) return
      const raw = await window.api.project.loadAiChat(dir)
      if (closed) return
      const state = restoreArchive(raw, initialMode)
      saved.current = state
      setArchive(state)
    })().catch(() => { if (!closed) setError('无法读取会话记录，请检查项目目录。') })
    return () => { closed = true }
  }, [dir, initialMode])

  useLayoutEffect(() => {
    const switched = snapshot.current && snapshot.current.activeId !== archive?.activeId
    snapshot.current = archive
    if (switched) save()
    const timer = window.setTimeout(save, 800)
    return () => window.clearTimeout(timer)
  }, [archive, save])
  useLayoutEffect(() => () => save(), [save])

  const current = archive?.sessions.find(item => item.id === archive.activeId)
  const select = (id?: string) => {
    if (!archive || id === archive.activeId) return
    if (id) {
      setArchive({ ...archive, activeId: id })
      return
    }
    const next = newConversation(current?.mode ?? initialMode)
    setArchive({ activeId: next.id, sessions: [next, ...archive.sessions] })
  }
  const change = (fn: (item: Conversation) => Conversation) => setArchive(prev => {
    if (!prev || prev.activeId !== current?.id) return prev
    return { ...prev, sessions: prev.sessions.map(item => item.id === prev.activeId ? fn(item) : item) }
  })
  const update = (mode: PanelMode) => (action: SetStateAction<ChatEntry[]>) => {
    const now = Date.now()
    change(item => {
      const entries = typeof action === 'function' ? action(item[mode]) : action
      const next = { ...item, [mode]: entries, updatedAt: now }
      if (!next.title) next.title = firstTitle(next)
      return next
    })
  }
  const setMode = (mode: PanelMode) => change(item => item.mode === mode ? item : { ...item, mode })
  return { current, sessions: archive?.sessions ?? [], error, select, update, setMode }
}
