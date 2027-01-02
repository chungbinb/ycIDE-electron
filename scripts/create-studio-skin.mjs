// 从用户本机的 Visual Studio 2022 Image Library 生成个人皮肤，不随发行版打包图标。
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import AdmZip from 'adm-zip'

const [library, output, preview] = process.argv.slice(2)
if (!library || !output) throw Error('请指定图标库根目录和新建的 .ycskin 文件路径')
if (!output.endsWith('.ycskin')) throw Error('输出文件须使用 .ycskin 扩展名')
const zip = new AdmZip()
function json(name, data) {
  zip.addFile(name + '.json', Buffer.from(JSON.stringify(data, null, 2)))
}
const read = (name) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../src/shared/skins/ycide.classic/' + name + '.json', import.meta.url)),
      'utf8'
    )
  )
const icons = {}
const rows = [
  [
    'nav:back',
    '|',
    'file:newProject',
    'file:openProject',
    'file:save',
    'file:saveAll',
    '|',
    'edit:undo',
    'edit:redo',
    '|',
    'targets',
    'debug:run',
    'debug:stop',
    'pause',
    'debug:stepInto',
    'debug:stepOver',
    'debug:stepOut',
    'debug:toggleBreakpoint',
    '|',
    'build:compile',
    'edit:find',
    'tools:settings',
  ],
]
const names = {
  'nav:back': 'Backwards',
  'file:newProject': 'New',
  'file:openProject': 'OpenProjectFolder',
  'file:save': 'Save',
  'file:saveAll': 'SaveAll',
  'edit:undo': 'Undo',
  'edit:redo': 'Redo',
  'debug:run': 'Run',
  'debug:stop': 'Stop',
  'debug:stepInto': 'StepInto',
  'debug:stepOver': 'StepOver',
  'debug:stepOut': 'StepOut',
  'debug:toggleBreakpoint': 'BreakpointEnabled',
  'build:compile': 'BuildSolution',
  'edit:find': 'Search',
  'tools:settings': 'Settings',
}
for (const [id, name] of Object.entries(names)) {
  const file = 'icons/' + name + '.png'
  const svg = readFileSync(join(library, 'images', name + '.svg'))
  zip.addFile(file, await sharp(svg, { density: 144 }).resize(32, 32).png().toBuffer())
  icons[id] = file
}
const layout = read('layout')
const side = layout.tree.first.first
side.size = 264
side.unit = 'start'
side.first.items = ['property', 'project', 'library']
const bottom = layout.tree.second
layout.tree = {
  ...side,
  second: { ...layout.tree, size: 0.77, first: { ...layout.tree.first, first: side.second }, second: bottom },
}
Object.assign(layout, {
  documents: 'tabs',
  aiOpen: true,
  aiWidth: 410,
  editorEdge: 'top',
  outputEdge: 'bottom',
  outputTab: 'compile',
  outputOrder: ['problems', 'compile', 'debug', 'terminal', 'hint'],
})
const theme = read('theme')
Object.assign(theme.colors, {
  '--bg-primary': '#f6f8fc',
  '--bg-tertiary': '#e8edf8',
  '--titlebar-bg': '#cbd5ef',
  '--statusbar-bg': '#40548c',
  '--statusbar-text': '#ffffff',
  '--border-color': '#aab6ce',
  '--bg-selection': '#c6dcff',
  '--bg-active': '#dce5f6',
  '--table-header-bg': '#edf2fc',
  '--table-border': '#cdd6e5',
  '--accent': '#375893',
  '--dialog-bg': '#f6f8fc',
  '--toolbar-icon-color': '#1c355b',
})
json('manifest', {
  format: 1,
  id: 'local.studio.blue',
  name: 'VS 2022 蓝色',
  author: '本地制作',
  license: '图标适用 Microsoft Visual Studio 2022 Image Library EULA',
  version: '1.0.0',
  minHost: '0.1.10',
  entry: 'layout.json',
  description: '浅蓝工具栏、暖色文档标签、左侧工程与右侧 AI 助手。使用个人图标库制作。',
})
json('layout', layout)
json('style', {
  finish: 'studio',
  font: 'yahei',
  fontSize: 12,
  radius: 0,
  density: 'compact',
  iconSize: 16,
  icons,
})
json('theme', theme)
json('menus', {
  order: ['file', 'edit', 'view', 'insert', 'database', 'build', 'debug', 'tools', 'window', 'help'],
})
json('toolbars', { rows })
json('editor', { grid: 'fine', minimap: false, summary: false })
json('windows', { title: 'merged', buttons: 'right', detached: 'accent', showTabs: true })
if (preview)
  zip.addFile(
    'preview.png',
    await sharp(preview).resize({ width: 960, withoutEnlargement: true }).png().toBuffer()
  )
mkdirSync(dirname(resolve(output)), { recursive: true })
writeFileSync(output, zip.toBuffer(), { flag: 'wx' })
console.log(resolve(output))
