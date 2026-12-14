import { expect, it } from 'vitest'
import { restoreArchive, serializeArchive } from '../../src/renderer/src/components/AIAssistantPanel/useConversations'

it('旧版四种模式合并到一个会话，按首次提问命名，图片不落盘', () => {
  const message = { role: 'user', content: '聊天', startedAt: 20 }
  const archive = restoreArchive({
    version: 1, agent: [{ ...message, content: '重构计算器', startedAt: 10 }],
    chat: [message], plan: [message], edit: [message],
  }, 'agent')
  expect(archive.sessions).toHaveLength(1)
  const item = archive.sessions[0]
  expect(item.title).toBe('重构计算器')
  item.agent[0].images = ['data:image/png;base64,AAA']
  const payload = serializeArchive(archive)
  expect(JSON.stringify(payload)).not.toContain('data:image')
  const loaded = restoreArchive(payload, 'chat')
  expect(loaded.activeId).toBe(item.id)
  expect(loaded.sessions[0].mode).toBe('agent')
  for (const mode of ['chat', 'plan', 'agent', 'edit'] as const) expect(loaded.sessions[0][mode]).toHaveLength(1)
})

it('新会话使用独立标识并保留上次选中的会话', () => {
  const first = restoreArchive(null, 'chat')
  const second = restoreArchive(null, 'plan')
  expect(first.activeId).not.toBe(second.activeId)
  const archive = { activeId: second.activeId, sessions: [...first.sessions, ...second.sessions] }
  expect(restoreArchive(serializeArchive(archive), 'chat')).toEqual(archive)
})
