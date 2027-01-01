import { agentProjectInfo, createProjectTool } from '../shared/agentProject'
import { readdir, realpath, stat } from 'node:fs/promises'
import { validateExistingDirectory } from './security/pathGuard'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { OpenCodeRequest, OpenCodeToolResult } from '../shared/openCode'

const source = /\.(eyc|ecc|egv|ecs|edt|ell|erc)$/i
const projectFile = /\.(eyc|ecc|egv|ecs|edt|ell|erc|efw|epp)$/i

function tool(name: string, description: string, required: string[] = [], approval = '', optional: Record<string,object> = {}) {
  const properties: Record<string,object> = { ...optional }
  for(const key of required) {
    properties[key] = key==='value' ? {type:['string','boolean','number','object','array']} :
      ['left','top','width','height'].includes(key) ? {type:['string','integer']} : {type:'string'}
  }
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, approval }
}

const tools = [
  createProjectTool,
  tool('get_project', '列出当前 ycIDE 工程的项目文件、易语言源码和窗口相对路径。'),
  tool('read_source', '读取项目相对路径对应的文本，含编辑器未保存内容。', ['path']),
  tool('get_property','读取窗口或控件的设计器属性，含默认值及枚举名称。',['path','target','property']),
  tool('get_window', '读取 .efw 窗口布局、控件和属性。', ['path']),
  tool('query_symbol', '只读查询项目源码中指定名称的声明和文件内引用。path 为项目相对路径，name 为完整标识符，line 可选，按从 1 开始的行号消除同名歧义。', ['path','name'], '', { line: { type: 'integer', minimum: 1 } }),
  tool('find_subroutine', '按子程序名称关键词查找指定源文件中的声明和行号。', ['path', 'keyword']),
  tool('get_errors', '读取当前项目的 IDE 诊断。'),
  tool('search_library', '按关键词查询易语言支持库命令。', ['keyword']),
  tool('query_library','按目标平台查询支持库。kind 为 controls、commands、methods 或 types。keyword 可选，methods 用 owner 指定组件，detail=true 返回控件全部属性、枚举、事件和方法。offset 从 0 开始。', ['kind'], '', {
    keyword:{type:'string'},library:{type:'string'},owner:{type:'string'},detail:{type:'boolean'},offset:{type:'integer'},limit:{type:'integer'}
  }),
  tool('save_file','保存当前工程中已打开的指定源码或窗口文件，包含用户未保存的修改。磁盘冲突时拒绝覆盖。',['path'],'允许保存该文件的全部编辑器修改？'),
  tool('edit_source', '在已有易语言源码中精确替换一处唯一文本。先读取，oldText 和 newText 必须为完整片段。由 IDE 管理授权并应用到编辑器，不自动保存。', ['path', 'oldText', 'newText'], '允许修改编辑器中的源码？'),
  tool('add_control', '给 .efw 添加控件。type 为支持库控件中文名，name 必须唯一，位置和尺寸为十进制整数字符串。', ['path', 'type', 'name', 'text', 'left', 'top', 'width', 'height'], '允许添加控件？'),
  tool('set_property', '修改 .efw 窗口或控件，target 为名称，支持组件元数据声明的可写属性，枚举可传序号或名称，逻辑型可传真/假，字体可传对象。', ['path', 'target', 'property', 'value'], '允许修改窗口属性？'),
  tool('add_event', '给关联 .eyc 源码按窗口组件声明追加事件子程序，自动生成参数、传址及返回类型。target 为控件名，event 例如被单击，body 为易语言语句。', ['path', 'target', 'event', 'body'], '允许添加事件子程序？'),
  tool('debug', '获取当前调试暂停位置和运行状态，使用 run 按 IDE 已有断点启动调试。'),
  tool('compile', '由 IDE 管理授权，用当前编辑器内容编译。staticLink 缺省跟随设置。yc 模块可用 packageModule=true 生成本地分发包。', [], '允许编译项目？', { staticLink:{type:'boolean'}, packageModule:{type:'boolean'} }),
  tool('run', '由 IDE 管理授权，编译运行当前项目。', [], '允许编译并运行项目？'),
]

export function approvalPrompt(name: string) {
  return tools.find(t => t.name === name)?.approval
}

export function listTools(hasProject?: boolean) {
  const available = hasProject === undefined ? tools : tools.filter(t => hasProject
    ? t.name !== 'create_project' : ['get_project', 'create_project', 'search_library', 'query_library'].includes(t.name))
  return available.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
}

export async function projectFiles(root: string) {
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

export function validToolArgs(schema: {properties:Record<string,object>;required:string[]},input:unknown): input is Record<string,unknown> {
  if(!input || typeof input!=='object' || Array.isArray(input))return false
  return schema.required.every(k=>Object.prototype.hasOwnProperty.call(input,k)) && Object.entries(input).every(([key,v])=>{
    if(!Object.prototype.hasOwnProperty.call(schema.properties,key)||v==null)return false
    const {type,enum:choices}=schema.properties[key] as {type:string|string[];enum?:unknown[]}
    if(choices && !choices.includes(v))return false
    return [type].flat().some(t=>t==='integer'?Number.isSafeInteger(v):t==='array'?Array.isArray(v):
      t==='number'?Number.isFinite(v):typeof v===t && !Array.isArray(v))
  })
}

export async function executeTool(request: OpenCodeRequest, name: string, input: unknown,
  invoke: (name: string, args: Record<string, string>) => Promise<OpenCodeToolResult>): Promise<OpenCodeToolResult> {
  const spec = tools.find(t => t.name === name)
  if (!spec || (spec.approval && request.mode !== 'agent')) throw new Error('当前模式不允许此操作。')
  const args: Record<string, string> = {}
  if(!validToolArgs(spec.inputSchema,input))throw new Error('工具参数无效。')
  for(const [key,value] of Object.entries(input)){
    if(value==='' && spec.inputSchema.required.includes(key) && !['newText','value','text','body'].includes(key))throw new Error('缺少参数 '+key)
    args[key]=typeof value==='string'?value:JSON.stringify(value)
  }
  if (name === 'create_project') {
    if (request.projectDir) throw new Error('请先关闭当前项目再新建项目。')
    agentProjectInfo(args)
    if(args.path!==undefined){
      if(!isAbsolute(args.path))throw new Error('项目父目录必须是已授权的绝对路径。')
      const root=await validateExistingDirectory(args.path)
      if(!(await stat(root)).isDirectory())throw new Error('项目父目录不存在。')
      args.path=root
    }
  }
  if (name === 'get_project') return { ok: true, data: request.projectDir ? await projectFiles(request.projectDir) : [] }
  if (!request.projectDir && !['create_project', 'search_library', 'query_library'].includes(name)) throw new Error('请先新建或打开项目。')
  if (name === 'query_symbol' && (!args.path.trim() || !args.name.trim() || (args.line !== undefined && Number(args.line) < 1))) {
    throw new Error('请提供源码路径、符号名和有效的行号。')
  }
  if (args.path && name !== 'create_project') {
    if (isAbsolute(args.path) || /[:\0]/.test(args.path) || args.path.split(/[\\/]/).includes('..')) throw new Error('仅允许项目相对路径。')
    const file = resolve(request.projectDir, args.path)
    const target = await realpath(file)
    const rel = relative(await realpath(request.projectDir), target)
    const allowed = ['get_window', 'get_property', 'add_control', 'set_property'].includes(name) ? /\.efw$/i : name === 'read_source' ? projectFile : name === 'add_event' ? /\.eyc$/i : name === 'save_file' ? /\.(eyc|ecc|egv|ecs|edt|ell|erc|efw)$/i : source
    if (isAbsolute(rel) || rel.startsWith('..') || !allowed.test(file) || !allowed.test(target)) throw new Error('不允许访问该文件。')
    const info = await stat(target)
    if (!info.isFile() || info.size > 1024 * 1024) throw new Error('文件无效或超过 1 MiB。')
    args.path = file
    if(name==='add_event'){
      const forms=(await projectFiles(request.projectDir)).filter(p=>/\.efw$/i.test(p))
      args.forms=JSON.stringify(forms.map(p=>resolve(request.projectDir,p)))
    }
  }
  return invoke(name, args)
}
