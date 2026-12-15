// 直接读易语言生成的帮助文件。文件名可以修改，以正文的支持库名和安装文件为准。
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { excludedLibraries } from './eyuyan-scope.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const folder = join(root, '易语言的支持库源码', '帮助说明TXT')
const check = process.argv.includes('--check')
const list = join(root, 'docs', '易语言支持库导出清单.txt')
const records = new Map()
function decode(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes) }
}
function add(id, name, version, file, content) {
  if (records.has(id)) throw Error('重复导出 ' + file + ' 和 ' + records.get(id).file)
  const calls = [...content.matchAll(/^[ \t]*调用格式：\s*〈(.+?)〉\s*(对象．)?(.+?)\s*（(.*?)）\s*-\s*(.+?)->(.*)$/gm)]
  if (calls.length !== (content.match(/^[ \t]*调用格式：/gm) || []).length) throw Error('无法解析调用格式 ' + file)
  const keys = calls.map(m => (m[2] ? m[6].trim() + '.' : '') + m[3].trim())
  records.set(id, { name, version, file, keys })
}
const corePath = join(root, 'lib', 'krnln', '系统核心支持库帮助说明文件.txt')
const core = decode(readFileSync(corePath)).replaceAll('\r', '')
if (!core.includes('系统核心支持库->')) throw Error('缺少核心库帮助')
for (const file of readdirSync(folder).sort()) {
  if (!file.toLowerCase().endsWith('.txt')) continue
  const content = decode(readFileSync(join(folder, file))).replaceAll('\r', '')
  const header = content.match(/支持库名称及版本：(.+?)\s+（(.+?)版）/)
  const source = content.match(/支持库文件名：\s*(.+)/)
  if (!header || !source) throw Error('缺少库名或安装文件 ' + file)
  const filename = win32.parse(source[1].trim())
  const id = header[1] === 'Windows媒体播放器' && filename.base.toLowerCase() === 'com.run' ? 'wmp9' : filename.name.toLowerCase()
  add(id, header[1], header[2].replace('#', '.'), file, content)
}

const rows = []
const checklist = decode(readFileSync(list)).replaceAll('\r', '').split('\n')
const seen = new Set()
let total = 0
for (const line of checklist) {
  const match = line.match(/^\[[ x]\]\s+(\d+)\s+(.+?)\s{2,}(\S+)\s+(\S+)\s+/)
  if (!match) continue
  const [, no, name, folderName, install] = match
  const id = win32.parse(install).name.toLowerCase()
  if (id === 'krnln') continue
  const doc = records.get(id)
  if (!doc || doc.name !== name || seen.has(id)) throw Error('请核对 ' + no + ' ' + name)
  seen.add(id)
  total += doc.keys.length
  if (excludedLibraries.has(id)) {
    if (!line.includes('不迁移')) throw Error('需要在清单中标记不迁移 ' + name)
    rows.push([no, name, folderName, doc.version, '—', doc.keys.length, '—', '—', '不迁移'].join(' | '))
    continue
  }
  const path = join(root, 'lib', id, id + '.commands.ycmd.json')
  const manifest = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
  const visible = (manifest?.commands || []).filter(c => c.commandId && !c.isHidden)
  const keys = new Set(visible.flatMap(c => [c.displayName, ...(c.aliases || [])]
    .map(name => (c.ownerTypeName ? c.ownerTypeName + '.' : '') + name)))
  const hits = doc.keys.filter(k => keys.has(k)).length
  const notes = []
  const aliasCount = visible.reduce((n, c) => n + (c.aliases?.length || 0), 0)
  if (aliasCount) notes.push('含 ' + aliasCount + ' 个旧版别名')
  if (doc.file !== name + '.txt') notes.push('文件名为 ' + doc.file)
  if (id === 'wmp9') notes.push('帮助标注 com.run，安装包为 wmp9.npk，缺少源码')
  if (id === 'ethread') notes.push('备份为多线程支持库Ex')
  if (id === 'script' || id === 'spec') notes.push('沿用项目实现')
  const version = manifest?.libraryVersion || '—'
  if (manifest && version.split('.').concat('0').slice(0, 3).join('.') !== doc.version) notes.push('版本不同')
  rows.push([no, name, folderName, doc.version, version, doc.keys.length, visible.length, hits, notes.join('，')].join(' | '))
}
if (seen.size !== 69 || seen.size !== records.size) throw Error('帮助目录与清单的库数量不符')
const report = [
  '# 易语言帮助文档核对', '',
  '共收到 ' + seen.size + ' 份导出文件，含 ' + total.toLocaleString('en-US') + ' 条公开调用格式。另有系统核心支持库的已有帮助，合计 70 项。', '',
  '按支持库正文和安装文件名匹配，保留原始文件名。命中数按中文命令名、已登记别名及所属类型计算，未检查参数兼容性或运行效果。清单数不含隐藏命令和别名。', '',
  '| 序号 | 易语言名称 | 文件夹 | TXT 版本 | 项目版本 | TXT 调用格式 | 清单数 | 命中 | 备注 |',
  '| --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |',
  ...rows.map(line => '| ' + line + ' |'), '',
].join('\n')
const target = join(root, 'docs', '易语言帮助文档核对.md')
if (check) {
  if (readFileSync(target, 'utf8').replaceAll('\r', '') !== report) throw Error('帮助核对表需要更新')
} else writeFileSync(target, report)
console.log(report.split('\n')[2])
