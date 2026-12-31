import { app, clipboard, dialog, ipcMain, safeStorage, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { mcpProtocol, type McpTask } from './mcpProtocol'
import type { IDESettings } from '../shared/settings'
import { approvalPrompt, executeTool, listTools, validToolArgs } from './openCodeTools'
import type { OpenCodeToolResult } from '../shared/openCode'
import { devTool } from './ideMcpDev'

function tool(name: string, description: string, required: string[] = []) {
  const properties = Object.fromEntries(required.map(key => [key, { type: key === 'args' ? 'array' : 'string' }]))
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } }
}

const tools = [
  ...listTools(),
  tool('get_state', '获取当前项目目录、活动文件、编译和运行状态。'),
  tool('list_commands', '列出工作台和插件贡献的命令。'),
  tool('execute_command', '执行已注册命令，args 是位置参数数组，无参数传 []。需要用户批准。', ['id', 'args']),
  tool('reload_plugins', '重新加载插件，可能启动插件代码。'),
  tool('dev_list', '列出用户插件源码（scope=plugin）或开发版原生编译器源码（scope=compiler）。', ['scope']),
  tool('dev_read', '读取 plugin 的 插件ID/文件名 或 compiler 的 文件名.ts。', ['scope', 'path']),
  tool('dev_patch', '批准后唯一匹配替换源码。新文件 oldText 为空，插件需 plugin.json 和入口脚本。', ['scope', 'path', 'oldText', 'newText']),
  tool('verify_compiler', '开发版运行原生编译器、窗口和计算器测试。'),
]

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

const endpointFile = () => join(app.getPath('userData'), 'mcp-endpoint.json')

function loadEndpoint() {
  const file = endpointFile()
  if (!existsSync(file)) return { port: 0, token: randomBytes(32).toString('hex') }
  try {
    const { port, secret } = JSON.parse(readFileSync(file, 'utf8'))
    const token = secret.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(secret.slice(4), 'base64'))
      : secret
    if (Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[a-f0-9]{64}$/.test(token)) return { port: Number(port), token: String(token) }
  } catch { /* 不把配置内容或密钥写入错误信息 */ }
  throw new Error('无法读取已保存的 MCP 地址。请检查系统密钥服务，或停用再启用插件以重置地址。')
}

function saveEndpoint(port: number, token: string) {
  const file = endpointFile()
  const secret = safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(token).toString('base64') : token
  const temp = file + '.' + randomUUID()
  try {
    writeFileSync(temp, JSON.stringify({ port, secret }), { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
}

// The renderer echoes only the request ID. Compiler control stays in the main process.
const builds = new Map<string,{dir:string;task:McpTask}>()
export function mcpBuildTask(id:string,dir:string) {
  const build=builds.get(id)
  if(!build || build.dir!==dir || build.task.signal.aborted)throw Error('MCP 编译任务已取消或项目已切换。')
  return build.task
}

async function startBridge(win: BrowserWindow) {
  const owner = win.webContents
  const { port, token } = loadEndpoint()
  const path = '/' + token + '/mcp'
  let host = ''
  let stopped = false
  const grants = new Map<string,string>()
  const pending = new Map<string, (result: OpenCodeToolResult) => void>()
  function receive(event: Electron.IpcMainEvent, id: string, result: OpenCodeToolResult) {
    if (event.sender === owner && event.senderFrame === owner.mainFrame) pending.get(id)?.(result)
  }
  function invoke(name: string, args: unknown, dir?: string, session?:string, task?:McpTask) {
    return new Promise<OpenCodeToolResult>((resolve, reject) => {
      if (stopped) return reject(new Error('连接已关闭。'))
      task?.signal.throwIfAborted()
      const id = randomUUID()
      const job=new AbortController()
      const abort=()=>job.abort()
      if(task && dir && name==='compile'){
        task.signal.addEventListener('abort',abort,{once:true})
        builds.set(id,{dir,task:{progress:task.progress,signal:job.signal}})
      }
      const cleanup=()=>{
        builds.delete(id)
        task?.signal.removeEventListener('abort',abort)
        pending.delete(id)
      }
      const timer = setTimeout(() => {
        job.abort()
        cleanup()
        reject(new Error('IDE 响应超时，请确认执行状态后再试。'))
      }, 120000)
      pending.set(id, result => {
        clearTimeout(timer)
        cleanup()
        resolve(result)
      })
      owner.send('ai:mcpRequest', id, name, args, dir, session)
    })
  }

  async function call(name: string, args: Record<string, unknown>, task:McpTask): Promise<OpenCodeToolResult> {
    const spec = tools.find(t => t.name === name)
    if (!spec || !validToolArgs(spec.inputSchema,args)) {
      throw new Error('工具或参数无效。')
    }
    const state = await invoke('get_state', {})
    if (!state.ok || name === 'get_state') return state
    task.signal.throwIfAborted()
    const dir = (state.data as { projectDir: string }).projectDir
    const session = (state.data as {projectSession?:string}).projectSession
    const group = name==='compile' ? 'compile' : ['edit_source','add_event','set_property','add_control'].includes(name) ? 'edit' : ''
    const policy = getSettings()
    if(!policy.mcpSessionEdits)grants.delete('edit')
    if(!policy.mcpSessionCompile)grants.delete('compile')
    const canGrant = !!(dir && session && group && (group==='compile'?policy.mcpSessionCompile:policy.mcpSessionEdits))
    async function approve(title: string) {
      task.signal.throwIfAborted()
      if(canGrant && grants.get(group)===session)return
      const detail = JSON.stringify(args, null, 2)
      if (detail.length > 6000) throw new Error('请求过长，请拆分为较小的修改。')
      const answer = await dialog.showMessageBox(win, {
        type: 'warning', title: 'ycIDE · 外部 MCP 请求', message: title,
        detail: [name, dir || '未打开项目', detail].join('\n'),
        buttons: canGrant ? ['拒绝','仅允许本次','本工程会话允许所有客户端'+(group==='compile'?'编译':'编辑')] : ['拒绝', '仅允许本次'], defaultId: 0, cancelId: 0,
      })
      task.signal.throwIfAborted()
      if (!stopped && canGrant && session && answer.response===2) { grants.set(group,session); return }
      if (stopped || answer.response !== 1) throw new Error('请求已拒绝或连接已关闭。')
    }
    if (name.startsWith('dev_') || name === 'verify_compiler') {
      return { ok: true, data: await devTool(name, args as Record<string, string>, approve, task) }
    }
    if (name === 'list_commands') return invoke(name, {}, dir)
    if (name === 'execute_command' || name === 'reload_plugins') {
      await approve(name === 'reload_plugins' ? '允许重新加载并运行插件？' : '允许执行 IDE 命令？该操作可能运行代码或修改文件。')
      return invoke(name, args, dir,session,task)
    }
    return executeTool({ id: randomUUID(), mode: 'agent', model: 'external', prompt: name, projectDir: dir }, name, args, async (verb, input) => {
      const title = approvalPrompt(verb)
      if (title) await approve(title)
      return invoke(verb, input, dir,session,task)
    })
  }

  const rpc=mcpProtocol(tools,call,app.getVersion(),'操作当前 ycIDE 工程，编辑默认保留在内存中，使用 save_file 保存。')
  const server = createServer(async (req, res) => {
    if (stopped || req.headers.host !== host || req.headers.origin !== undefined || req.url !== path) {
      res.writeHead(403).end()
      return
    }
    await rpc.http(req,res)
  })
  server.requestTimeout = 15000
  return new Promise<{ url: string; stop: () => void; revoke: () => void; persist: () => void }>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      if (owner.isDestroyed()) {
        server.close()
        return reject(new Error('工作台已关闭。'))
      }
      const address = server.address()
      if (!address || typeof address === 'string') return reject(new Error('监听失败'))
      host = '127.0.0.1:' + address.port
      const url = 'http://' + host + path
      function stop() {
        if (stopped) return
        stopped = true
        void rpc.close()
        server.close()
        server.closeAllConnections()
        ipcMain.off('ai:mcpResult', receive)
        for (const done of pending.values()) done({ ok: false, data: '连接已关闭。' })
        if (clipboard.readText() === url) clipboard.clear()
        owner.off('destroyed', stop)
        owner.off('did-start-loading', stop)
        app.off('before-quit', stop)
        if (current?.url === url) current = undefined
      }
      ipcMain.on('ai:mcpResult', receive)
      owner.once('destroyed', stop)
      owner.once('did-start-loading', stop)
      app.once('before-quit', stop)
      resolve({ url, stop, revoke:()=>grants.clear(), persist: () => {
        if (!port) saveEndpoint(address.port, token)
      } })
    })
  })
}

let current: Awaited<ReturnType<typeof startBridge>> | undefined
let starting: Promise<void> | undefined
let getWindow: () => BrowserWindow | undefined
let isEnabled: () => boolean
let failure = ''
let revocationPending = false
let retry: ReturnType<typeof setTimeout> | undefined

export function revokeIdeMcpGrants(){current?.revoke()}

export function syncIdeMcp(): void {
  const win = getWindow?.()
  const enabled = isEnabled()
  if (!win || win.isDestroyed() || !enabled || win.webContents.isLoadingMainFrame()) {
    clearTimeout(retry)
    retry = undefined
    starting = undefined
    current?.stop()
    failure = ''
    // 退出、刷新保留连接配置，只有停用插件才撤销地址。
    if (!enabled) {
      try {
        rmSync(endpointFile(), { force: true })
        revocationPending = false
      } catch { revocationPending = true }
    }
    return
  }
  if (revocationPending) {
    failure = '无法撤销旧地址，请检查用户目录权限后停用再启用。'
    return
  }
  if (current || starting || retry) return
  failure = ''
  const task: Promise<void> = startBridge(win).then(bridge => {
    if (starting !== task || getWindow() !== win || !isEnabled()) bridge.stop()
    else {
      try {
        bridge.persist()
        current = bridge
      } catch (e) { bridge.stop(); throw e }
    }
  }).catch(e => {
    if (starting !== task) return
    if (e?.code === 'EADDRINUSE') {
      failure = '原端口被占用，正在自动重试'
      retry = setTimeout(() => {
        retry = undefined
        syncIdeMcp()
      }, 3000)
      retry.unref()
    } else failure = 'MCP 启动失败。' + errorText(e)
  }).finally(() => {
    if (starting === task) starting = undefined
  })
  starting = task
}

let getSettings: () => IDESettings
export function registerIdeMcp(main: () => BrowserWindow | undefined, enabled: () => boolean, settings: () => IDESettings) {
  getSettings = settings
  getWindow = main
  isEnabled = enabled
  async function activeBridge(event: Electron.IpcMainInvokeEvent) {
    if (event.sender !== main()?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('仅允许主工作台访问。')
    await starting
    if (!enabled() || !current) throw new Error(failure || 'MCP 服务尚未启动。')
    return current
  }
  ipcMain.handle('plugins:mcpStatus', async event => {
    try { await activeBridge(event); return '正在运行' }
    catch (e) { return errorText(e) }
  })
  ipcMain.handle('plugins:copyMcpUrl', async event => {
    const bridge = await activeBridge(event)
    clipboard.writeText(bridge.url)
  })
}
