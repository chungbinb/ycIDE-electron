// 由当前清单统计运行状态。--package 仅同步迁移包、配套示例和说明，不清空输出目录。
import AdmZip from 'adm-zip'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { excludedLibraries } from './eyuyan-scope.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const out = join(root, 'dist', '易语言支持库')
const docs = join(root, 'docs')
const packageFiles = process.argv.includes('--package')
const check = process.argv.includes('--check')
const read = file => readFileSync(file, 'utf8').replace(/^\ufeff/, '').replaceAll('\r', '')
const json = path => JSON.parse(read(path))
function sync(file, value) {
  const bytes = Buffer.from(value)
  if (existsSync(file) && readFileSync(file).equals(bytes)) return
  if (check) throw Error('需要更新 ' + relative(root, file))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}
function files(dir, start = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return files(path, start)
    return entry.isFile() ? [relative(start, path).replaceAll('\\', '/')] : []
  }).sort()
}

const checklist = join(docs, '易语言支持库导出清单.txt')
const overview = join(docs, '易语言支持库导入.md')
const progress = join(docs, '支持库运行进度.md')
const rows = [], details = [], entries = new Map()
let implemented = 0, total = 0, typeCount = 0, slotCount = 0, constants = 0, components = 0, events = 0
function register(no, name, id) {
  if (!/^\w+$/.test(id) || entries.has(id)) throw Error('重复或无效目录 ' + id)
  const folder = join(root, 'lib', id)
  const data = json(join(folder, id + '.commands.ycmd.json'))
  const visible = data.commands.filter(c => !c.isHidden)
  const missing = visible.filter(c => data.interfaceOnly || c.interfaceOnly)
  const ready = visible.length - missing.length
  const state = data.interfaceOnly ? '仅接口' : missing.length ? '部分实现' : '已实现'
  if (!data.interfaceOnly && !existsSync(join(folder, data.implementations.windows.entry))) throw Error('缺少实现 ' + id)
  if (id !== 'ycui') {
    total += visible.length
    implemented += ready
    slotCount += data.commands.length
    typeCount += json(join(folder, id + '.library.json')).dataTypes.length
    const unitPath = join(folder, id + '.window-units.json')
    if (existsSync(unitPath)) for (const c of json(unitPath).windowUnits) {
      components++
      events += c.events?.length ?? 0
    }
    const constPath = join(folder, id + '.constants.json')
    if (existsSync(constPath)) constants += json(constPath).constants.length
  }
  const example = join(root, 'examples', id === 'ycui' ? 'ycui-button' : id)
  const demos = existsSync(example) ? files(example).filter(f => f.endsWith('.epp')) : []
  const links = demos.map(f => '[' + f.slice(0,-4) + '](../' + relative(root, join(example, f)).replaceAll('\\', '/') + ')')
  rows.push([no, name, id, state, ready, visible.length, links.join('、')].join(' | '))
  if (missing.length && ready) {
    details.push('### ' + no + ' ' + name + '（' + id + '）', '')
    for (const [category, commands] of Object.entries(Object.groupBy(missing, c => c.ownerTypeName || c.category || '其他'))) {
      details.push('- ' + category + '　' + commands.map(c => c.displayName).join('、'))
    }
    details.push('')
  }
  entries.set(id, { folder, state, example, demos })
  return state
}
const list = read(checklist).split('\n').map(line => {
  const m = line.match(/^(\[x\]\s+(\d+)\s+(.+?)\s{2,}(\S+)\s+\S+\s+)(仅接口|已实现|部分实现|不迁移)(.*)$/)
  if (!m) return line
  if (excludedLibraries.has(m[4])) {
    if (existsSync(join(root, 'lib', m[4])) || (packageFiles && existsSync(join(out, m[4] + '.zip')))) {
      throw Error('不迁移的库仍在加载目录或安装包中 ' + m[4])
    }
    rows.push([m[2], m[3], m[4], '不迁移', '—', '—', ''].join(' | '))
    return m[1] + '不迁移'
  }
  return m[1] + register(m[2], m[3], m[4]) + m[6]
})
register('—', 'ycUI控件库', 'ycui')
if (entries.size + excludedLibraries.size !== 67) throw Error('预期 67 个新增库及不迁移项，实际 ' + entries.size)
const count = label => [...entries.values()].filter(e => e.state === label).length
const summary = '新增 ' + entries.size + ' 个支持库包，其中 ' + count('已实现') + ' 个已实现、' + count('部分实现') + ' 个部分实现、' + count('仅接口') + ' 个仅接口。'
const commands = (entries.size - 1) + ' 个自动转换的库包含 ' + slotCount.toLocaleString('en-US') + ' 条命令记录，其中 ' + total.toLocaleString('en-US') + ' 条可见，另有 ' + typeCount + ' 个可见类型（含 ' + components + ' 个窗口组件）、' + constants + ' 个常量和 ' + events + ' 个事件。'
sync(checklist, '\ufeff' + list.join('\r\n'))
const intro = read(overview).replace(/新增 \d+ 个支持库包，其中.*$/m, summary + '各库的接入数、示例和部分实现库的待办命令见[支持库运行进度](支持库运行进度.md)。')
  .replace(/\d+ 个自动转换的库包含.*?个事件。/, commands)
if (!intro.includes(summary) || !intro.includes(commands)) throw Error('导入说明的统计段已更改')
sync(overview, intro)
const coverage = '按清单统计，' + total + ' 条可见命令中已接入 ' + implemented + ' 条，剩余 ' + (total - implemented) + ' 条。'
sync(progress, [
  '# 支持库运行进度', '', summary, '', coverage,
  '第 08 项易向导、第 09 项易 LOGO 标记为「不迁移」，不计入安装包、命令总数或后续待办。', '',
  '统计按公开命令和成员方法计数，隐藏项与旧名别名不重复计算。组件属性、事件及原有核心库、特殊功能库、脚本组件不计入命令总数。', '',
  '已实现表示公开命令已提供 Windows 执行路径。各库的格式、宿主、平台及测试范围见[导入说明](易语言支持库导入.md)。仅接口库的命令均待实现。', '',
  '| 序号 | 易语言名称 | 目录 | 状态 | 接入 | 可见 | 示例 |',
  '| --- | --- | --- | --- | ---: | ---: | --- |',
  ...rows.map(line => '| ' + line + ' |'), '',
  '## 部分实现库尚未接入的命令', '', ...details,
].join('\n'))
console.log(summary, coverage)

if (packageFiles) {
  let verified = 0
  for (const [id, { folder, example, demos }] of entries) {
    const contents = files(folder).map(name => [name, readFileSync(join(folder, name))])
    const target = join(out, id + '.zip')
    const matches = () => {
      if (!existsSync(target)) return false
      const archive = new AdmZip(target)
      return archive.getEntries().filter(e => !e.isDirectory).length === contents.length
        && contents.every(([name, bytes]) => archive.readFile(name)?.equals(bytes))
    }
    if (!matches()) {
      if (check) throw Error('安装包需要更新 ' + id)
      const archive = new AdmZip()
      for (const [name, bytes] of contents) archive.addFile(name, bytes)
      sync(target, archive.toBuffer())
      if (!matches()) throw Error('打包核对失败 ' + id)
    }
    verified += contents.length
    if (demos.length) for (const f of files(example)) {
      if (/(^|\/)(output|temp|node_modules|\.git)\//.test(f) || /\.(exe|obj|log|pdb)$/i.test(f)) continue
      if (/(^|\/)\.ycide-(session|ai-chat)\.json$/i.test(f)) continue
      sync(join(out, relative(root, example), f), readFileSync(join(example, f)))
    }
  }
  for (const path of [progress, overview, checklist, join(docs, '易语言帮助文档核对.md'), join(docs, '支持库备份核对.md')]) {
    const file = relative(docs, path)
    if (path === checklist) sync(join(out, file), readFileSync(path))
    else {
      const doc = read(path).replaceAll('../examples/', 'examples/').replaceAll('../lib/ycui)', 'ycui.zip)')
      for (const [, href] of doc.matchAll(/\]\(([^)]+)\)/g)) {
        if (/^https?:\/\//.test(href)) continue
        const link = join(out, href)
        if (!existsSync(link) && !(dirname(link) === out && existsSync(join(docs, href)))) throw Error('无效链接 ' + href)
      }
      sync(join(out, file), doc)
    }
  }
  console.log('已逐文件核对 ' + entries.size + ' 份 ZIP，共 ' + verified + ' 个文件。')
}
