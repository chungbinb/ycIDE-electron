import { validateExistingDirectory } from './security/pathGuard'
import { approvalPrompt, executeTool } from './openCodeTools'
import { app, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { OpenCodeSession, OpenCodeSetupError, type AgentProvider } from './openCode'
import type { OpenCodeRequest, OpenCodeResult, OpenCodeToolResult } from '../shared/openCode'

export function registerOpenCode(getProvider: (id: string, event: IpcMainInvokeEvent) => AgentProvider | undefined, enabled: () => boolean) {
  const binary = join(app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath(),
    'node_modules', 'opencode-windows-x64', 'bin', 'opencode.exe')
  const sessions = new Map<WebContents, OpenCodeSession>()
  // 仅保留当前工作台最近成功的文本轮次，不从项目文件加载指令、附件或工具结果。
  const contexts = new WeakMap<WebContents, {
    project: string
    provider: AgentProvider
    activeId: string
    histories: Map<string, string[]>
  }>()
  const disposing = new Set<Promise<void>>()
  const watched = new WeakSet<WebContents>()
  const callbacks = new Map<string, { owner: WebContents; finish: (result: OpenCodeToolResult) => void }>()
  const stop = (owner: WebContents) => {
    sessions.get(owner)?.close()
    sessions.delete(owner)
    for (const entry of callbacks.values()) {
      if (entry.owner === owner) entry.finish({ ok: false, data: '任务已取消' })
    }
  }
  let quitting = false
  app.on('before-quit', event => {
    for (const owner of sessions.keys()) stop(owner)
    if (quitting || !disposing.size) return
    event.preventDefault()
    quitting = true
    void Promise.race([Promise.all(disposing), new Promise(resolve => setTimeout(resolve, 2500))]).then(() => app.quit())
  })
  ipcMain.on('ai:openCodeStop', ({ sender }) => stop(sender))
  ipcMain.on('ai:openCodeResult', ({ sender }, callId: string, result: OpenCodeToolResult) => {
    const entry = callbacks.get(callId)
    if (entry?.owner === sender) entry.finish(result)
  })
  // 内置助手也走与 OpenCode、MCP 一致的参数和真实路径校验。这里不读取文件内容。
  ipcMain.handle('ai:validateSymbolQuery', async (_event, projectDir: string, input: unknown) => {
    const result = await executeTool({ id: randomUUID(), mode: 'plan', model: 'builtin', prompt: 'query_symbol', projectDir: await validateExistingDirectory(projectDir) },
      'query_symbol', input, async (_name, args) => ({ ok: true, data: args }))
    return result.data
  })
  ipcMain.handle('ai:openCodeAvailable', () => process.platform === 'win32' && process.arch === 'x64' && existsSync(binary))
  ipcMain.handle('ai:openCode', async (event, request: OpenCodeRequest): Promise<OpenCodeResult> => {
    const { sender } = event
    try {
      if (!enabled() || !existsSync(binary)) throw new Error('OpenCode 不可用，可切换至自研引擎。')
      if (typeof request.projectDir !== 'string' || !request.prompt.trim()) throw new Error('请输入任务。')
      const provider = getProvider(request.model, event)
      if (!provider?.key && !provider?.request) throw new Error('请在模型配置中设置当前模型的 API Key。')
      if (!/^https?:\/\//i.test(provider.endpoint)) throw new Error('模型地址无效。')
      const createSession = () => {
        const next = new OpenCodeSession(binary, request.projectDir, provider)
        sessions.set(sender, next)
        disposing.add(next.disposed)
        void next.disposed.then(() => disposing.delete(next.disposed))
        return next
      }
      const conversationId = request.conversationId ?? 'default'
      const previous = contexts.get(sender)
      let session = sessions.get(sender)
      if (session?.busy) throw new Error('OpenCode 正在执行任务。')
      if (!session || session.closed || previous?.activeId !== conversationId || session.project !== request.projectDir ||
        session.provider.key !== provider.key || session.provider.session !== provider.session ||
        session.provider.model !== provider.model || session.provider.endpoint !== provider.endpoint) {
        if (!watched.has(sender)) {
          watched.add(sender)
          const cleanup = () => {
            stop(sender)
            contexts.delete(sender)
            watched.delete(sender)
            sender.removeListener('did-start-loading', cleanup)
            sender.removeListener('render-process-gone', cleanup)
            sender.removeListener('destroyed', cleanup)
          }
          sender.once('destroyed', cleanup)
          sender.once('render-process-gone', cleanup)
          sender.once('did-start-loading', cleanup)
        }
        session?.close()
        session = createSession()
      }
      const histories = previous && previous.project === request.projectDir &&
        previous.provider.model === provider.model && previous.provider.endpoint === provider.endpoint &&
        previous.provider.key === provider.key && previous.provider.session === provider.session ? previous.histories : new Map<string, string[]>()
      const turns = histories.get(conversationId) ?? []
      histories.delete(conversationId)
      histories.set(conversationId, turns)
      if (histories.size > 32) histories.delete(histories.keys().next().value!)
      contexts.set(sender, { project: request.projectDir, provider, activeId: conversationId, histories })
      const history = turns.join('\n').slice(-16000)
      const askPanel = (event: { type: 'approval'; title: string; detail: string } | { type: 'tool'; name: string; args: Record<string, string> }) =>
        new Promise<OpenCodeToolResult>(resolve => {
          const callId = randomUUID()
          const finish = (result: OpenCodeToolResult) => {
            clearTimeout(timer)
            callbacks.delete(callId)
            resolve(result)
          }
          const timer = setTimeout(() => finish({ ok: false, data: 'IDE 工具响应超时。' }), event.type === 'approval' ? 15 * 60_000 : 120000)
          callbacks.set(callId, { owner: sender, finish })
          sender.send('ai:openCodeEvent', { id: request.id, ...event, callId })
        })
      const run = (active: OpenCodeSession) => active.run(request, event => sender.send('ai:openCodeEvent', event), async (name, args) => {
        const approval = approvalPrompt(name)
        if (approval && request.permission !== 'full') {
          const detail = name === 'edit_source'
            ? args.path + '\n\n原文\n' + args.oldText + '\n\n替换为\n' + args.newText
            : (args.path || name === 'create_project') ? JSON.stringify(args, null, 2) : request.projectDir
          const choice = await askPanel({ type: 'approval', title: approval, detail })
          if (choice.ok !== true || choice.data !== true) return { ok: false, data: '用户拒绝了操作，请勿重试。' }
        }
        if (active.closed || !enabled()) throw new Error('OpenCode 已停用。')
        return askPanel({ type: 'tool', name, args })
      }, history)
      let message: string
      try {
        message = await run(session)
      } catch (error) {
        // 停止、切换项目或关闭工作台后，旧请求不得重建进程。
        if (!(error instanceof OpenCodeSetupError) || sessions.get(sender) !== session ||
          sender.isDestroyed() || !enabled()) throw error
        sender.send('ai:openCodeEvent', { id: request.id, type: 'activity', text: '正在重新连接 OpenCode，恢复最近对话…' })
        session = createSession()
        message = await run(session)
      }
      if (sessions.get(sender) === session) {
        turns.push(JSON.stringify({ mode: request.mode, user: request.prompt.slice(-4000), assistant: message.slice(-6000) }))
        if (turns.length > 8) turns.shift()
      }
      return { ok: true, message }
    } catch (error) {
      return { ok: false, message: '', error: error instanceof Error ? error.message : 'OpenCode 执行失败。' }
    }
  })
}
