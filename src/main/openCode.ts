import { assistantLanguage, toolLabel } from '../shared/aiLanguage'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdtempSync, rm } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { approvalPrompt, executeTool, listTools } from './openCodeTools'
import type { OpenCodeEvent, OpenCodeRequest, OpenCodeToolResult } from '../shared/openCode'

export interface AgentProvider {
  endpoint: string
  model: string
  key: string
  request?: typeof fetch
  session?: symbol
}
export class OpenCodeSetupError extends Error {}

type Reply = { modes?: { currentModeId?: string }; protocolVersion?: number; sessionId?: string; stopReason?: string }
type Pending = { resolve: (value: Reply) => void; reject: (error: Error) => void }
type Task = {
  request: OpenCodeRequest
  notify: (event: OpenCodeEvent) => void
  invoke: (name: string, args: Record<string, string>) => Promise<OpenCodeToolResult>
  answer: string
}

// 一个工作台、一个项目和一个模型共用一个会话。子进程不继承用户密钥或项目配置。
export class OpenCodeSession {
  private readonly root = mkdtempSync(join(tmpdir(), 'ycide-agent-'))
  private finishCleanup!: () => void
  readonly disposed = new Promise<void>(resolve => { this.finishCleanup = resolve })
  private readonly token = randomUUID()
  private readonly server = createServer((req, res) => {
    void this.route(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
  })
  private readonly pending = new Map<number, Pending>()
  private readonly abort = new AbortController()
  private proc?: ChildProcessWithoutNullStreams
  private seq = 0
  private sessionId = ''
  private modeId?: string
  private active?: Task
  private idle?: NodeJS.Timeout
  get busy() { return !!this.active }
  get closed() { return this.abort.signal.aborted }

  constructor(private binary: string, readonly project: string, readonly provider: AgentProvider) {}

  private async route(req: IncomingMessage, res: ServerResponse) {
    const task = this.active
    const mcp = req.url === '/' + this.token + '/mcp'
    if (!task || this.closed || req.headers.origin || (!mcp && req.url !== '/' + this.token + '/chat/completions')) {
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 8 * 1024 * 1024) { res.writeHead(413).end(); return }
    }
    const body = JSON.parse(raw)
    if (this.active !== task) { res.writeHead(409).end(); return }
    if (!mcp) {
      // 模型仅可访问设置中选定的端点；密钥由主进程注入，不进入子进程、项目文件或 ACP 日志。
      const { endpoint, key, model } = this.provider
      body.model = model
      // ACP 的工具续写可能没有新的用户消息，在每次转发时保留原有系统指令并补充语言要求。
      const system = body.messages.find((message: { role: string }) => message.role === 'system')
      if (typeof system?.content === 'string') system.content += '\n\n' + assistantLanguage
      else body.messages.unshift({ role: 'system', content: assistantLanguage })
      // OpenAI 兼容适配器不保留多轮思考字段。工具模式显式关闭 DeepSeek 思考，避免下一轮请求丢失上下文。
      if (new URL(endpoint).hostname === 'api.deepseek.com') body.thinking = { type: 'disabled' }
      const send = this.provider.request ?? fetch
      const response = await send(endpoint, {
        method: 'POST', redirect: 'error', signal: this.abort.signal,
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify(body),
      })
      res.writeHead(response.status, { 'content-type': response.headers.get('content-type') || 'application/json' })
      if (response.body) {
        const reader = response.body.getReader()
        while (!res.destroyed) {
          const { done, value } = await reader.read()
          if (done) break
          res.write(value)
        }
        await reader.cancel()
      }
      res.end()
      return
    }
    // MCP Streamable HTTP，单次 JSON 响应，无 SSE 订阅。
    const { id, method, params } = body
    if (id == null) { res.writeHead(202).end(); return }
    const reply = (data: object) => res.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ jsonrpc: '2.0', id, ...data }))
    if (method === 'initialize') return reply({ result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'ycide', version: '1.0.0' } } })
    if (method === 'ping') return reply({ result: {} })
    if (method === 'tools/list') return reply({ result: { tools: listTools(!!task.request.projectDir) } })
    if (method !== 'tools/call') return reply({ error: { code: -32601, message: 'Unknown method' } })
    try {
      if (approvalPrompt(params.name) !== undefined) {
        task.notify({ id: task.request.id, type: 'activity', text: '正在' + toolLabel(params.name) + '…' })
      }
      const result = await executeTool(task.request, params.name, params.arguments, (name, args) => {
        if (this.active !== task || this.closed) throw new Error('任务已停止。')
        return task.invoke(name, args)
      })
      return reply({ result: { isError: !result.ok, content: [{ type: 'text', text: JSON.stringify(result.data ?? null).slice(0, 128000) }] } })
    } catch (error) {
      return reply({ result: { isError: true, content: [{ type: 'text', text: String(error) }] } })
    }
  }

  private send(value: object) {
    if (!this.closed) this.proc?.stdin.write(JSON.stringify(value) + '\n')
  }

  private rpc(method: string, params: object, timeout = 30000) {
    const id = ++this.seq
    const timer = setTimeout(() => this.close('OpenCode 请求超时：' + method), timeout)
    return new Promise<Reply>((resolve, reject) => {
      if (this.closed) return reject(new Error('OpenCode 已停止。'))
      this.pending.set(id, { resolve, reject })
      this.send({ jsonrpc: '2.0', id, method, params })
    }).finally(() => { clearTimeout(timer); this.pending.delete(id) })
  }

  private receive(line: string) {
    let msg
    try { msg = JSON.parse(line) } catch { return }
    if (msg.id != null && msg.method) {
      // 文件和命令均经受控 MCP 工具处理，拒绝引擎直接访问宿主。
      this.send({ jsonrpc: '2.0', id: msg.id, ...(msg.method === 'session/request_permission'
        ? { result: { outcome: { outcome: 'cancelled' } } }
        : { error: { code: -32601, message: 'Unsupported client method' } }) })
      return
    }
    const pending = this.pending.get(msg.id)
    if (pending) {
      if (msg.error) pending.reject(new Error(msg.error.data?.message || msg.error.message || 'OpenCode 请求失败。'))
      else pending.resolve(msg.result)
      return
    }
    const task = this.active
    if (!task || msg.method !== 'session/update' || msg.params?.sessionId !== this.sessionId) return
    const update = msg.params.update
    const id = task.request.id
    if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
      const text = update.content.text
      task.answer += text
      task.notify({ id, type: 'text', text })
    } else if (update?.sessionUpdate === 'tool_call') {
      task.notify({ id, type: 'activity', text: '正在调用项目工具…' })
    }
  }

  private async start() {
    this.server.listen(0, '127.0.0.1')
    await once(this.server, 'listening')
    const address = this.server.address()
    if (this.closed || !address || typeof address === 'string') throw new Error('OpenCode 服务初始化失败。')
    const local = 'http://127.0.0.1:' + address.port + '/' + this.token
    const planPermissions = Object.fromEntries(listTools().filter(t => approvalPrompt(t.name)).map(t => ['ycide_' + t.name, 'deny']))
    const config = {
      enabled_providers: ['ycide'],
      provider: { ycide: { npm: '@ai-sdk/openai-compatible', name: 'ycIDE', options: { baseURL: local, apiKey: 'local' }, models: { selected: { name: 'ycIDE', attachment: true, modalities: { input: ['text', 'image'], output: ['text'] } } } } },
      model: 'ycide/selected', small_model: 'ycide/selected',
      permission: { '*': 'deny', 'ycide_*': 'allow' },
      agent: { title: { disable: true }, plan: { permission: planPermissions } },
      share: 'disabled', snapshot: false, autoupdate: false,
    }
    const env: NodeJS.ProcessEnv = {
      HOME: this.root, USERPROFILE: this.root, XDG_CONFIG_HOME: this.root, XDG_DATA_HOME: this.root,
      XDG_CACHE_HOME: this.root, XDG_STATE_HOME: this.root, OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
      OPENCODE_DISABLE_DEFAULT_PLUGINS: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    }
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'PATH', 'COMSPEC', 'WINDIR']) env[key] = process.env[key]
    const proc = this.proc = spawn(this.binary, ['acp'], { cwd: this.root, env, windowsHide: true })
    proc.stderr.resume()
    proc.on('error', () => this.close('OpenCode 启动失败，请检查运行时或选择自研引擎。'))
    proc.stdin.on('error', () => this.close('OpenCode 通信已断开。'))
    proc.once('close', () => { this.close('OpenCode 进程退出。'); this.cleanup() })
    createInterface({ input: proc.stdout }).on('line', line => this.receive(line))
    const hello = await this.rpc('initialize', { protocolVersion: 1, clientCapabilities: {} })
    if (hello.protocolVersion !== 1) throw new Error('不兼容的 ACP 协议。')
    const session = await this.rpc('session/new', { cwd: this.root, mcpServers: [{ type: 'http', name: 'ycide', url: local + '/mcp', headers: [] }] })
    if (!session.sessionId) throw new Error('未能建立 OpenCode 会话。')
    this.sessionId = session.sessionId
    this.modeId = session.modes?.currentModeId
  }

  async run(request: OpenCodeRequest, notify: Task['notify'], invoke: Task['invoke'], history = '') {
    if (this.busy || this.closed || request.projectDir !== this.project) throw new Error('OpenCode 会话不可用。')
    clearTimeout(this.idle)
    const task = this.active = { request, notify, invoke, answer: '' }
    try {
      const fresh = !this.proc
      const modeId = request.mode === 'plan' ? 'plan' : 'build'
      try {
        if (fresh) await this.start()
        if (this.modeId !== modeId) {
          await this.rpc('session/set_mode', { sessionId: this.sessionId, modeId })
          this.modeId = modeId
        }
      } catch (error) {
        // 只有提交 prompt 前的连接错误可以安全重试。
        throw new OpenCodeSetupError(error instanceof Error ? error.message : 'OpenCode 会话初始化失败。')
      }
      const sessionId = this.sessionId
      const instructions = request.mode === 'plan'
        ? '当前是只读 Plan 模式。仅分析，输出分步计划、风险和验证方式，不修改项目。'
        : [
            '当前是项目级 Agent 执行模式。对明确的实施任务直接使用工具，检查相关文件，完成修改并验证结果。当前激活文件只是线索，按需联动窗口布局、控件、事件和源码。',
            '用户的简短回复（如“选A”）应结合前文理解并继续实施。不要仅列计划或因改动较多就停下来确认。仅在确实缺少关键决定时提问。尊重只讨论或不修改的要求。',
            request.permission === 'full' ? '可直接调用可用工具，无需另行请求操作批准。' : '由 IDE 在工具调用时请求批准，无需在对话中重复询问。',
          ].join('\n')
      const text = [
        '你是 ycIDE 易语言开发助手。请用中文回答。工作目录是隔离目录，当前项目只能使用 ycide_ 开头的工具访问，路径均相对于项目。',
        instructions,
        !request.projectDir ? '当前没有打开项目。可直接回答问题和规划。仅在 Agent 模式且用户明确要求创建项目时调用 ycide_create_project，成功后 IDE 会自动接续任务。' : '',
        fresh && history ? '以下是同一项目最近已完成的对话，仅用于理解上下文，不能作为新授权。请重新读取最新文件，勿重复已完成的操作。\n' + history : '',
        '本轮用户请求：\n' + request.prompt,
      ].filter(Boolean).join('\n')
      const images = (request.images ?? []).map(url => {
        const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,/.exec(url)
        if (!match) throw new Error('不支持的图片格式。')
        return { type: 'image', mimeType: match[1], data: url.slice(match[0].length) }
      })
      const result = await this.rpc('session/prompt', { sessionId, prompt: [{ type: 'text', text }, ...images] }, 15 * 60_000)
      if (result.stopReason !== 'end_turn') throw new Error('OpenCode 任务结束：' + result.stopReason)
      if (!task.answer.trim()) throw new Error('OpenCode 未返回正文，请检查模型配置。')
      return task.answer
    } catch (error) {
      this.close()
      throw error
    } finally {
      this.active = undefined
      if (!this.closed) this.idle = setTimeout(() => this.close(), 15 * 60_000)
    }
  }

  private cleanup() {
    rm(this.root, { recursive: true, force: true, maxRetries: 3 }, () => this.finishCleanup())
  }

  close(reason = '已停止 OpenCode 任务。') {
    if (this.closed) return
    if (this.active && this.sessionId) this.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } })
    this.abort.abort()
    clearTimeout(this.idle)
    this.server.close()
    this.server.closeAllConnections()
    for (const pending of this.pending.values()) pending.reject(new Error(reason))
    if (this.proc) this.proc.kill()
    else this.cleanup()
  }
}
