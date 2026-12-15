import { agentProjectInfo, createProjectTool } from '../shared/agentProject'
import { readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { OpenCodeRequest, OpenCodeToolResult } from '../shared/openCode'

const source = /\.(eyc|ecc|egv|ecs|edt|ell|erc)$/i
const projectFile = /\.(eyc|ecc|egv|ecs|edt|ell|erc|efw|epp)$/i

function tool(name: string, description: string, required: string[] = [], approval = '') {
  const properties = Object.fromEntries(required.map(key => [key, { type: 'string' }]))
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, approval }
}

const tools = [
  createProjectTool,
  tool('get_project', '列出当前 ycIDE 工程的项目文件、易语言源码和窗口相对路径。'),
  tool('read_source', '读取项目相对路径对应的文本，含编辑器未保存内容。', ['path']),
  tool('get_window', '读取 .efw 窗口布局、控件和属性。', ['path']),
  tool('find_subroutine', '按子程序名称关键词查找指定源文件中的声明和行号。', ['path', 'keyword']),
  tool('get_errors', '读取当前项目的 IDE 诊断。'),
  tool('search_library', '按关键词查询易语言支持库命令。', ['keyword']),
  tool('edit_source', '在已有易语言源码中精确替换一处唯一文本。先读取，oldText 和 newText 必须为完整片段。由 IDE 管理授权并应用到编辑器，不自动保存。', ['path', 'oldText', 'newText'], '允许修改编辑器中的源码？'),
  tool('add_control', '给 .efw 添加控件。type 为支持库控件中文名，name 必须唯一，位置和尺寸为十进制整数字符串。', ['path', 'type', 'name', 'text', 'left', 'top', 'width', 'height'], '允许添加控件？'),
  tool('set_property', '修改 .efw 窗口或控件，target 为名称，property 可用标题、内容、左边、顶边、宽度、高度。', ['path', 'target', 'property', 'value'], '允许修改窗口属性？'),
  tool('add_event', '给关联 .eyc 源码追加无参数事件子程序。target 为控件名，event 例如被单击，body 为易语言语句。', ['path', 'target', 'event', 'body'], '允许添加事件子程序？'),
  tool('debug', '获取当前调试暂停位置和运行状态，使用 run 按 IDE 已有断点启动调试。'),
  tool('compile', '由 IDE 管理授权，用项目编译器编译，返回结果。', [], '允许编译项目？'),
  tool('run', '由 IDE 管理授权，编译运行当前项目。', [], '允许编译并运行项目？'),
]

export function approvalPrompt(name: string) {
  return tools.find(t => t.name === name)?.approval
}

export function listTools(hasProject?: boolean) {
  const available = hasProject === undefined ? tools : tools.filter(t => hasProject
    ? t.name !== 'create_project' : ['get_project', 'create_project', 'search_library'].includes(t.name))
  return available.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
}

async function projectFiles(root: string) {
  const queue = [root]
  const files: string[] = []
  for (let i = 0; i < queue.length && i < 500 && files.length < 2000; i++) {
    for (const entry of await readdir(queue[i], { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const file = join(queue[i], entry.name)
      if (entry.isDirectory() && !/^(build|out|dist|temp|output|node_modules)$/i.test(entry.name)) queue.push(file)
      if (entry.isFile() && projectFile.test(file)) files.push(relative(root, file).replace(/\\/g, '/'))
      if (files.length >= 2000) break
    }
  }
  return files
}

export async function executeTool(request: OpenCodeRequest, name: string, input: unknown,
  invoke: (name: string, args: Record<string, string>) => Promise<OpenCodeToolResult>): Promise<OpenCodeToolResult> {
  const spec = tools.find(t => t.name === name)
  if (!spec || (spec.approval && request.mode !== 'agent')) throw new Error('当前模式不允许此操作。')
  const args: Record<string, string> = {}
  for (const key of spec.inputSchema.required) {
    const value = (input as Record<string, unknown> | null)?.[key]
    if (typeof value !== 'string' || (!value && !['newText', 'value', 'text', 'body'].includes(key))) throw new Error('缺少参数 ' + key)
    args[key] = value
  }
  if (name === 'create_project') {
    if (request.projectDir) throw new Error('请先关闭当前项目再新建项目。')
    agentProjectInfo(args)
  }
  if (name === 'get_project') return { ok: true, data: request.projectDir ? await projectFiles(request.projectDir) : [] }
  if (!request.projectDir && !['create_project', 'search_library'].includes(name)) throw new Error('请先新建或打开项目。')
  if (args.path) {
    if (isAbsolute(args.path) || /[:\0]/.test(args.path) || args.path.split(/[\\/]/).includes('..')) throw new Error('仅允许项目相对路径。')
    const file = resolve(request.projectDir, args.path)
    const target = await realpath(file)
    const rel = relative(await realpath(request.projectDir), target)
    const allowed = ['get_window', 'add_control', 'set_property'].includes(name) ? /\.efw$/i : name === 'read_source' ? projectFile : name === 'add_event' ? /\.eyc$/i : source
    if (isAbsolute(rel) || rel.startsWith('..') || !allowed.test(file) || !allowed.test(target)) throw new Error('不允许访问该文件。')
    const info = await stat(target)
    if (!info.isFile() || info.size > 1024 * 1024) throw new Error('文件无效或超过 1 MiB。')
    args.path = file
  }
  return invoke(name, args)
}
