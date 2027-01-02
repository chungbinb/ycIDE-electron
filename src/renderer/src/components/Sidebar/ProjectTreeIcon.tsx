import { useIconImage } from '../../workbench/skins/WorkbenchIcon'
import { FileIcon, fileIconKey } from '../Icon/FileIcon'
import { inferResourceTypeByFileName } from '../Editor/eycBlocks'
import type { TreeNode } from './Sidebar'

// 16px 原生尺寸。分类采用集合、表格等轮廓，单项采用对应的实体符号。
const page = 'M2.5 1.5h7l4 4v9h-11zM9.5 2v4h3.5'
const symbols = {
  references: ['模块引用表', 'module', page + 'M3 8h6M7 6l2 2-2 2'],
  reference: ['引用模块', 'module', page + 'M5 9h.5M8 9h.5M11 9h.5'],
  method: ['类方法', 'class', 'M5 3H2v10h3M11 3h3v10h-3M6 6l4 2-4 2z'],
  longConstant: ['长文本常量', 'folder', 'M2 3h12v2M2 3v2M8 3v10M5 13h6'],
  image: ['图片资源', 'sub', 'M1.5 2.5h13v11h-13zM2 12l4-5 3 3 2-2 3 4M10 5.5h.5'],
  javascript: ['JavaScript 文件', 'folder', 'M6 4v6a2 2 0 0 1-4 0M14 5q-1-1-2.5-1C8 4 8 8 11.5 8s3.5 4 0 4q-1.5 0-2.5-1'],
  typescript: ['TypeScript 文件', 'module', 'M1 4h6M4 4v8M14 5q-1-1-2.5-1C8 4 8 8 11.5 8s3.5 4 0 4q-1.5 0-2.5-1'],
  cpp: ['C++ 文件', 'module', 'M10 4a5 5 0 1 0 0 8M8 8h3M9.5 6.5v3M12.5 8h3M14 6.5v3'],
  c: ['C 文件', 'module', 'M12 4a5.5 5.5 0 1 0 0 8'],

  workspace: ['工作区', 'folder', 'M1 13V3h5l2 2h7v8zM4 8l2 2-2 1.5M8 11.5h3'],
  folder: ['文件夹', 'folder', 'M1.5 13V3h5l2 2h6v8zM2 7h12'],
  openFolder: ['文件夹', 'folder', 'M1.5 13V3h5l2 2h5M1.5 13l2-6H15l-2 6z'],
  file: ['文件', 'func', page],
  globalFile: ['全局变量文件', 'window', page + 'M5 8l2.5 4L10 8'],
  constantFile: ['常量表文件', 'folder', page + 'M6.5 7.5l-1 5M10 7.5l-1 5M5 9h6M4.5 11h6'],
  datatypeFile: ['数据类型文件', 'class', page + 'M5 8h6v4H5zM7.5 8v4'],
  dllFile: ['DLL 命令文件', 'resource', page + 'M6 8l-1.5 2L6 12M10 8l1.5 2-1.5 2'],
  resourceFile: ['资源表文件', 'sub', page + 'M4.5 12l2.5-4 2 3 1-1 1.5 2'],
  windowAssembly: ['窗口程序集', 'module', 'M1.5 11V2.5h13V11M2 5.5h12M6 8l-3 3 3 3M10 8l3 3-3 3'],
  pointer: ['指针命令', 'resource', 'M2 1.5l12 6-5.5 1L7 14zM9 9l5 5'],
  func: ['函数', 'func', 'M10 2H9Q7 2 7 5v6q0 3-2 3H4M4 7h7'],
  code: ['代码文件', 'module', 'M5 4 1 8l4 4M11 4l4 4-4 4M9 2 7 14'],
  header: ['头文件', 'class', page + 'M5.5 8v4M10.5 8v4M6 10h4'],
  config: ['配置文件', 'folder', 'M2 4h3m3 0h6M2 8h7m3 0h2M2 12h2m3 0h7M5 2.5h3v3H5zM9 6.5h3v3H9zM4 10.5h3v3H4z'],
  text: ['文本文件', 'func', page + 'M5 8h6M5 10h6M5 12h4'],
  markdown: ['Markdown 文件', 'module', 'M1 3h14v10H1zM3 10V6l2 2 2-2v4M11 6v4M9.5 8.5 11 10l1.5-1.5'],
  audio: ['音频资源', 'class', 'M5 12V4l9-2v8M5 12a2 2 0 1 1-2-2h2M14 10a2 2 0 1 1-2-2h2'],
  video: ['视频资源', 'resource', 'M1.5 3h13v10h-13zM6.5 5.5v5l4-2.5z'],

  project: ['项目', 'module', 'M1.5 2.5h5v5h-5zM1.5 10h5v4.5h-5zM9 10h5v4.5H9zM11.5 1l3.5 3.5L11.5 8 8 4.5z'],
  windows: ['窗口分类', 'window', 'M1.5 10V1.5h10v2M4.5 5.5h10v8h-10zM5 8h9'],
  sources: ['程序集分类', 'module', 'M1 4.5 8 1l7 3.5L8 8zM1.5 8 8 11.5 14.5 8M1.5 11.5 8 15l6.5-3.5'],
  globals: ['全局变量分类', 'window', 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M1.5 8h13M8 1.5q-6 6.5 0 13 6-6.5 0-13'],
  constants: ['常量分类', 'folder', 'M1.5 2.5h13v11h-13zM2 6h12M2 10h12M6 6v7'],
  datatypes: ['数据类型分类', 'class', 'M5.5 1.5h5v4h-5zM8 5.5v2.5M3.5 10v-2h9v2M1.5 10.5h4v4h-4zM10.5 10.5h4v4h-4z'],
  dllcmds: ['DLL 命令分类', 'resource', 'M5.5 1.5V5m5-3.5V5M3 5h10M4 5v3a4 4 0 0 0 8 0V5M8 12v2.5'],
  resources: ['资源分类', 'sub', 'M2 1.5h12v10H2zM2 10l4-4 3 3 2-2 3 3M10.5 4.5h.5M4 14.5h8'],
  window: ['窗口', 'window', 'M1.5 2.5h13v11h-13zM2 6h12M4 4.25h.2M6.5 4.25h.2M4 9h4'],
  assembly: ['程序集', 'module', 'M1.5 2.5h13v11h-13zM6 5.5 3.5 8 6 10.5M10 5.5l2.5 2.5-2.5 2.5'],
  class: ['类模块', 'class', 'M8 1 14 4.5v7L8 15l-6-3.5v-7zM2 4.5 8 8l6-3.5M8 8v7'],
  sub: ['子程序', 'sub', 'M10 3c-2-1-3.5 0-4 2.5L5 11c-.4 2-1.5 3-3.5 2M3.5 7h5M9 9l5 5M14 9l-5 5'],
  field: ['全局变量', 'window', 'M5 2C1 2 5 8 1.5 8 5 8 1 14 5 14M11 2c4 0 0 6 3.5 6C11 8 15 14 11 14M6.5 8h3'],
  constant: ['常量', 'folder', 'M6.5 2l-2 12M11.5 2l-2 12M2.5 6h11M2 10h11'],
  datatype: ['自定义数据类型', 'class', 'M2 2h12v12H2zM2 6h12M6 6v8M9 9h2M9 11.5h2'],
  dll: ['DLL 命令', 'resource', 'M5.5 10.5l5-5M5 6 2.5 8.5a3.5 3.5 0 0 0 5 5L10 11M6 5l2.5-2.5a3.5 3.5 0 0 1 5 5L11 10'],
  resource: ['资源', 'sub', 'M2 5l6-3 6 3v7l-6 3-6-3zM2 5l6 3 6-3M8 8v7M5 3.5l6 3'],
} as const

export const symbolNames = Object.keys(symbols) as SymbolName[]
export type SymbolName = keyof typeof symbols
const categories: Record<string, SymbolName> = {
  _cat_windows: 'windows', _cat_sources: 'sources', _cat_globals: 'globals',
  _cat_constants: 'constants', _cat_datatypes: 'datatypes', _cat_dllcmds: 'dllcmds', _cat_resources: 'resources',
}
const files: Record<string, SymbolName> = {
  epp: 'project', ecc: 'class', eyc: 'assembly', efw: 'window', egv: 'globalFile',
  ecs: 'constantFile', edt: 'datatypeFile', ell: 'dllFile', erc: 'resourceFile',
  c: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', h: 'header', hh: 'header', hpp: 'header', hxx: 'header',
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', py: 'code', html: 'code', css: 'code',
  json: 'config', xml: 'config', yml: 'config', yaml: 'config', ini: 'config', md: 'markdown', txt: 'text',
}

export function mediaSymbol(fileName: string, type?: string): SymbolName | undefined {
  switch (type || inferResourceTypeByFileName(fileName)) {
    case '图片': return 'image'
    case '声音': return 'audio'
    case '视频': return 'video'
  }
}

export function projectSymbol(node: TreeNode, expanded: boolean): SymbolName {
  if (node.symbol) return node.symbol
  if (node.type === 'folder') {
    if (node.projectDir) return 'project'
    if (Object.prototype.hasOwnProperty.call(categories, node.id)) return categories[node.id]
    return expanded ? 'openFolder' : 'folder'
  }
  if (node.type === 'resource') return mediaSymbol(node.id) ?? 'resource'
  if (node.type === 'sub' && node.fileId?.toLowerCase().endsWith('.ecc')) return 'method'
  if (node.type === 'module') {
    const ext = /\.([a-z0-9]+)$/i.exec(node.fileName || node.id)?.[1].toLowerCase()
    if (ext && Object.prototype.hasOwnProperty.call(files, ext)) return files[ext]
    return node.id.startsWith('ws:file:') ? mediaSymbol(node.fileName || node.id) ?? 'file' : 'assembly'
  }
  if (node.type === 'class' && node.id.includes('::dtype::')) return 'datatype'
  return node.type
}

export function projectSymbolLabel(name: SymbolName): string {
  return symbols[name][0]
}

const documentIcons: Partial<Record<SymbolName, string>> = {
  project: 'epp', assembly: 'eyc', windowAssembly: 'eyc', class: 'ecc', window: 'efw',
  globalFile: 'egv', constantFile: 'ecs', datatypeFile: 'edt', dllFile: 'ell', resourceFile: 'erc',
}

export function ProjectTreeIcon({ name, node }: { name: SymbolName; node: TreeNode }): React.JSX.Element {
  const src = useIconImage('tree:' + name)
  if (src) return <img alt="" className="project-tree-icon" data-symbol={name} src={src}/>
  return <DefaultTreeIcon name={name} node={node}/>
}
export function DefaultTreeIcon({name,node}:{name:SymbolName;node?:TreeNode}){
  const file = node?.id.startsWith('ws:file:') ? fileIconKey(node.fileName || node.label) : documentIcons[name]
  if (file) return <FileIcon icon={file} symbol={name} />
  return <TreeSymbol name={name} />
}

export function TreeSymbol({ name }: { name: SymbolName }): React.JSX.Element {
  const [, color, path] = symbols[name]
  return (
    <svg className="project-tree-icon" data-symbol={name} width="16" height="16" viewBox="0 0 16 16"
      aria-hidden="true" fill="none" stroke={`color-mix(in srgb, var(--tree-${color}-border) 67%, var(--text-primary))`} strokeWidth="1.35"
      strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}
