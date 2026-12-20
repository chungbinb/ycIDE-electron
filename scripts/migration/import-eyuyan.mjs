import { configureNext, nextIds } from './next-libraries.mjs'
import { configurePartial, partialIds } from './partial-libraries.mjs'
// Offline importer for the LIB_INFO / *_DEF(_MAKE) source layout.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configureFigures } from './figures.mjs'
import { configureDeelx } from './deelxregex.mjs'
import { configureRegex } from './regex.mjs'
import { configureRpc } from './exmlrpc.mjs'
import { configurePop3 } from './pop3.mjs'
import { configureEapi } from './eapi.mjs'
import { excludedLibraries } from './eyuyan-scope.mjs'
import { configureZip } from './ecompress.mjs'
import { configureCharts } from './echartbar.mjs'
import { configureSocket } from './sock.mjs'
import { configurePackets } from './erawsock.mjs'
import { configureBitmap } from './bmpoperate.mjs'
import { configureSpeech } from './espeechengine.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = join(root, '易语言的支持库源码')
const check = process.argv.includes('--check')
// 手工维护的 Windows 实现有独立绑定，不能用原始接口模板覆盖。
const existing = new Set(['script', 'spec', 'cnvpe', 'console', 'dp1', 'edroptarget', 'eimgconverter',
  'ethread', 'extmenu', 'iconv', 'internet', 'portio', 'shell', 'shellex', 'wnet', 'xplib'])
const native = new Set(['cncnv', 'figures', 'deelxregex', 'regex', 'echartbar', 'exmlrpc', 'pop3', 'eapi', 'ecompress', 'espeechengine', 'bmpoperate', 'erawsock', 'sock', ...partialIds, ...nextIds])
const types = {
  _SDT_ALL: '通用型', _SDT_NULL: '无返回值', SDT_INT: '整数型', SDT_INT64: '长整数型',
  SDT_BYTE: '字节型', SDT_SHORT: '短整数型', SDT_DATE_TIME: '日期时间型', SDT_TEXT: '文本型',
  SDT_BOOL: '逻辑型', SDT_BIN: '字节集', SDT_FLOAT: '小数型', SDT_DOUBLE: '双精度小数型',
  SDT_SUB_PTR: '子程序指针', 'MAKELONG(0x10030, 0)': '对象',
  DTP_LABEL: '标签', DTP_FONT: '字体', DTP_MENU: '菜单', DTP_PRINTER: '打印机',
}
const propertyTypes = {
  UD_PICK_SPEC_INT: '整数型', UD_PICK_INT: '整数型', UD_INT: '整数型', UD_DOUBLE: '双精度小数型',
  UD_BOOL: '逻辑型', UD_DATE_TIME: '日期时间型', UD_TEXT: '文本型', UD_FILE_NAME: '文本型',
  UD_PICK_TEXT: '文本型', UD_EDIT_PICK_TEXT: '文本型', UD_PIC: '图片', UD_ICON: '图标',
  UD_CURSOR: '鼠标指针', UD_MUSIC: '声音', UD_FONT: '字体', UD_COLOR: '颜色',
  UD_COLOR_BACK: '颜色', UD_COLOR_TRANS: '颜色', UD_IMAGE_LIST: '图片组', UD_CUSTOMIZE: '自定义',
}

function read(path) {
  const bytes = readFileSync(path)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes)
  }
}

// Keep quoted commas, escaped quotes, URLs and nested MAKELONG expressions intact.
const quoted = /"(?:[^"\\]|\\.)*"/g
function string(value) {
  if (value === 'NULL' || value === '0') return ''
  const parts = value.match(quoted)
  if (!parts || value.replace(quoted, '').trim()) throw Error('无效字符串 ' + value)
  return parts.map(part => JSON.parse(part.replace(/\\0/g, '\\u0000'))).join('')
}

function fields(line, count) {
  const result = []
  let start = 0
  for (const m of line.matchAll(/"(?:[^"\\]|\\.)*"|\([^()]*\)|,/g)) {
    if (m[0] !== ',') continue
    result.push(line.slice(start, m.index).trim())
    start = m.index + 1
  }
  if (line.slice(start).trim()) result.push(line.slice(start).trim())
  if (count && result.length !== count) throw Error('字段数有误 ' + line)
  return result
}

function tables(text) {
  const clean = text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, token => token.startsWith('"') ? token : '')
  const result = new Map()
  const columns = { ARG_INFO: 7, LIB_CONST_INFO: 7, LIB_DATA_TYPE_INFO: 14, LIB_DATA_TYPE_ELEMENT: 7,
    UNIT_PROPERTY: 6, EVENT_INFO2: 6, EVENT_ARG_INFO2: 4 }
  for (const [, kind, name, body] of clean.matchAll(/\b(\w+)\s+(\w+)\[\]\s*=\s*\{([\s\S]*?)^\s*\};/gm)) {
    if (kind === 'INT') {
      result.set(name, fields(body).map(Number))
    } else if (columns[kind]) {
      const rows = []
      const leftover = body.replace(/\{((?:"(?:[^"\\]|\\.)*"|[^"{}])*)\}/g, (_, row) => {
        if (row.trim() || kind !== 'EVENT_ARG_INFO2') rows.push(fields(row, columns[kind]))
        return ''
      })
      if (leftover.replace(/[,\s]/g, '')) throw Error('无法解析 ' + name + ' ' + leftover.slice(0, 120))
      result.set(name, rows)
    }
  }
  return (ref, count) => {
    if (count === '0' || ref === 'NULL' || ref === '0') return []
    const [name, offset] = ref.split(/\s*\+\s*/)
    const rows = result.get(name)
    if (!rows) throw Error('缺少表 ' + ref)
    if (count === undefined) return rows
    const start = Number(offset || 0)
    const slice = rows.slice(start, start + Number(count))
    if (slice.length !== Number(count)) throw Error('参数越界 ' + ref)
    return slice
  }
}

function convert(folder, id) {
  const input = suffix => read(join(folder, id + '_' + suffix))
  const dll = input('dllMain.cpp')
  const meta = key => {
    const line = dll.split('/*m_' + key + '*/')[1]?.split('\n')[0]
    if (!line) throw Error('缺少库字段 ' + key)
    return fields(line)[0]
  }
  const name = string(meta('szName'))
  const version = ['nMajorVersion', 'nMinorVersion', 'nBuildNumber'].map(meta).join('.')
  const categories = string(meta('szzCategory')).split('\0').filter(Boolean).map(c => c.slice(4))
  const dtText = input('dtType.cpp')
  const constText = input('const.cpp')
  const table = tables([input('cmdInfo.cpp'), dtText, constText].join('\n'))
  const dt = table('g_DataType_' + id + '_global_var', /g_DataType_\w+_count\s*=\s*0;/.test(dtText) ? '0' : undefined)
  const typeName = token => {
    const index = token.match(/^MAKELONG\((0x[\dA-Fa-f]+), 0\)$/)?.[1]
    if (types[token]) return types[token]
    if (index && dt[Number(index) - 1]) return string(dt[Number(index) - 1][0])
    throw Error('未知类型 ' + token)
  }
  const owners = new Map()
  const dataTypes = []
  const windowUnits = []
  const propCodes = new Map([...read(join(folder, 'elib', 'lib2.h')).matchAll(/#define\s+(UD_\w+)\s+(\d+)/g)].map(m => [m[1], Number(m[2])]))
  for (const row of dt) {
    const base = { name: string(row[0]), englishName: string(row[1]), description: string(row[2]) }
    const flags = row[5]
    const isWindowUnit = flags.includes('LDT_WIN_UNIT')
    for (const index of table(row[4])) owners.set(index, base.name)
    const members = table(row[13]).filter(m => !m[5].includes('LES_HIDED') && string(m[2])).map(m => ({
      name: string(m[2]), englishName: string(m[3]), description: string(m[4]), type: typeName(m[0]),
      ...(flags.includes('LDT_ENUM') && /^(?:\(INT\))?(?:0x[\da-f]+|-?\d+)$/i.test(m[6]) ? { value: m[6].replace(/^\(INT\)/, '') } : {}),
    }))
    if (!base.name || flags.includes('LDT_IS_HIDED')) continue
    dataTypes.push({ ...base, isWindowUnit,
      ...(flags.includes('LDT_ENUM') ? { isEnum: true } : {}), ...(members.length ? { members } : {}) })
    if (!isWindowUnit) continue
    const properties = table(row[10]).filter(p => !p[4].includes('UW_IS_HIDED')).map(p => ({
      name: string(p[0]), englishName: string(p[1]), description: string(p[2]),
      type: propCodes.get(p[3]), typeName: propertyTypes[p[3]], isReadOnly: p[4].includes('UW_ONLY_READ'),
      pickOptions: p[3].includes('PICK') ? string(p[5]).split('\0').filter(Boolean) : [],
    }))
    const events = table(row[8]).map(e => ({
      name: string(e[0]), description: string(e[1]),
      returnType: e[2].includes('EV_RETURN_INT') ? '整数型' : e[5] === '_SDT_NULL' ? '' : typeName(e[5]),
      args: table(e[4], e[3]).map(a => ({
        name: string(a[0]), description: string(a[1]), isByRef: a[2].includes('EAS_BY_REF'), dataType: typeName(a[3]),
      })),
    }))
    windowUnits.push({ ...base, properties, events })
  }
  const commands = []
  const ids = new Set()
  for (const [, line] of input('cmd_typedef.h').matchAll(/^\s*_MAKE\((.*)\)\\?\s*$/gm)) {
    const row = fields(line, 13)
    const index = Number(row[0])
    if (index !== commands.length) throw Error('命令索引不连续 ' + index)
    const flags = row[5]
    // ethread 的三个后增 ThreadPool_* 方法未写入原类型索引表。
    const ownerTypeName = owners.get(index) || (row[4] === '-1' &&
      dataTypes.find(t => t.englishName && row[2].startsWith(t.englishName + '_'))?.name)
    const hidden = flags.includes('CT_IS_HIDED') || row[2] === '_bunengshibie_'
    if (!hidden && row[4] === '-1' && !ownerTypeName) throw Error('缺少所属类型 ' + index)
    let commandId = id + '.' + (row[2] === '_bunengshibie_' ? 'command_' + index : row[2])
    if (ids.has(commandId)) commandId += '_' + index
    ids.add(commandId)
    const params = table(row[12], row[11]).map((p, i) => ({
      name: string(p[0]), type: typeName(p[4]), description: string(p[1]),
      optional: /AS_DEFAULT_VALUE_IS_EMPTY|AS_HAS_DEFAULT_VALUE/.test(p[6]),
      // 文本、通用型的“默认值”可能是旧进程中的地址，不能作为实际值导入。
      ...(p[6].includes('AS_HAS_DEFAULT_VALUE') && !['SDT_TEXT', '_SDT_ALL'].includes(p[4]) ? { defaultValue: p[5] } : {}),
      ...(/\bAS_RECEIVE_VAR(?:_ARRAY|_OR_ARRAY)?\b/.test(p[6]) ? { isVariable: true } : {}),
      ...(/AS_RECEIVE_VAR_ARRAY|AS_RECEIVE_ARRAY_DATA/.test(p[6]) ? { isArray: true } : {}),
      ...(i === Number(row[11]) - 1 && flags.includes('CT_ALLOW_APPEND_NEW_ARG') ? { repeatable: true } : {}),
    }))
    commands.push({
      commandId, commandIndex: index, displayName: string(row[1]), summary: string(row[3]),
      category: ownerTypeName || categories[Number(row[4]) - 1] || (categories.length === 1 ? categories[0] : '其他'),
      ...(ownerTypeName ? { ownerTypeName } : {}), ...(hidden ? { isHidden: true } : {}),
      params, returnType: typeName(row[6]) + (flags.includes('CT_RETRUN_ARY_TYPE_DATA') ? '数组' : ''),
    })
  }
  if (!commands.length) throw Error('缺少命令表')
  const constants = table('g_ConstInfo_' + id + '_global_var', /g_ConstInfo_\w+_count\s*=\s*0;/.test(constText) ? '0' : undefined)
    .map(c => ({
      name: string(c[0]), englishName: string(c[1]), description: string(c[2]),
      type: { CT_NUM: 'number', CT_TEXT: 'text', CT_BOOL: 'bool', CT_NULL: 'null' }[c[4]],
      value: c[4] === 'CT_TEXT' ? string(c[5]) : c[6],
    }))
  const interfaceOnly = !native.has(id)
  const displayName = name + (interfaceOnly ? '（仅接口）' : '')
  const description = (interfaceOnly ? '已导入接口，供查阅和代码补全，尚无运行时实现。' : '') + string(meta('szExplain'))
  const files = {
    'plugin.json': {
      id: 'ycide.' + id, displayName, version, publisher: 'ycide', description, builtin: true,
      engines: { ycide: '>=0.0.5' }, runtime: { type: 'none' }, targets: ['windows'],
      contributes: { libraries: [{ name: id }] },
    },
    [id + '.library.json']: {
      guid: string(meta('szGuid')), description, author: string(meta('szAuthor')),
      email: string(meta('szEmail')), homePage: string(meta('szHomePage')), otherInfo: string(meta('szOther')),
      dataTypes,
    },
    [id + '.commands.ycmd.json']: {
      contractVersion: '1.0', library: id, libraryDisplayName: displayName, libraryVersion: version,
      interfaceOnly, loadByDefault: false, supportedPlatforms: ['windows'],
      implementations: interfaceOnly ? {} : { windows: { entry: 'impl/windows.cpp', language: 'cpp' } },
      commands,
    },
  }
  if (constants.length) files[id + '.constants.json'] = { version: '1.0', library: id, constants }
  if (windowUnits.length) files[id + '.window-units.json'] = { version: '1.0', windowUnits }
  if (id === 'figures') configureFigures(files)
  if (id === 'deelxregex') configureDeelx(files)
  if (id === 'regex') configureRegex(files)
  if (id === 'exmlrpc') configureRpc(files)
  if (id === 'pop3') configurePop3(files)
  if (id === 'eapi') configureEapi(files)
  if (id === 'ecompress') configureZip(files)
  if (id === 'echartbar') configureCharts(files)
  if (id === 'sock') configureSocket(files)
  if (id === 'erawsock') configurePackets(files)
  if (id === 'bmpoperate') configureBitmap(files)
  if (id === 'espeechengine') configureSpeech(files)
  configurePartial(id, files)
  configureNext(id, files)
  return files
}

// 只对备份的两种命令模板分类。若模板不再匹配，报告数量差异，不把漏读的命令当作空实现。
function auditBackup() {
  const backup = join(source, '支持库源码')
  const rows = []
  const review = []
  let empty = 0
  let params = 0
  for (const id of readdirSync(backup).sort()) {
    const folder = join(backup, id)
    const header = join(folder, id + '_cmd_typedef.h')
    if (!existsSync(header)) continue
    const count = [...read(header).matchAll(/^\s*_MAKE\(/gm)].length
    const dir = join(folder, 'cppCode')
    const files = existsSync(dir)
      ? readdirSync(dir).filter(file => file.endsWith('.cpp')).sort().map(file => join(dir, file))
      : [join(folder, id + '_cmdDef.cpp')]
    let blank = 0
    let argsOnly = 0
    const other = []
    for (const file of files) {
      const contents = read(file).replace(/\/\/[^\n]*/g, '')
      const pattern = /\bvoid\s+([\p{L}\d_]+)\(PMDATA_INF\s+pRetData, INT nArgCount, PMDATA_INF pArgInf\)\s*\{([\s\S]*?)\n\}/gu
      for (const [, symbol, body] of contents.matchAll(pattern)) {
        if (!body.trim()) blank++
        else if (/^(?:\s*\w+\**\s+arg\d+\s*=\s*pArgInf\[\d+\]\.m_\w+;\s*)+$/.test(body)) argsOnly++
        else other.push(symbol + ' （' + relative(backup, file).replaceAll('\\', '/') + '）')
      }
    }
    if (blank + argsOnly + other.length !== count) throw Error(id + ' 的命令声明与函数体数量不一致，请核查模板')
    empty += blank
    params += argsOnly
    review.push(...other)
    let status = excludedLibraries.has(id) ? '不迁移' : existing.has(id) ? '沿用 IDE 实现' : '仅接口'
    if (native.has(id)) {
      const visible = convert(folder, id)[id + '.commands.ycmd.json'].commands.filter(c => !c.isHidden)
      const implemented = visible.filter(c => !c.interfaceOnly).length
      status = implemented === visible.length ? 'IDE 单独实现' : '部分实现 ' + implemented + '/' + visible.length
    }
    rows.push([id, count, blank, argsOnly, other.length, status])
  }
  if (!rows.length) throw Error('备份中未找到命令表')
  const report = [
    '# 支持库备份核对', '',
    '统计目录为 `易语言的支持库源码/支持库源码`。运行 `npm run libraries:import -- --audit` 可重新生成本表。', '',
    '逐库核对命令声明与函数体数量。空函数和仅读取参数的函数都未执行命令操作。其余函数列在表后，需人工确认具体行为。', '',
    '本表只统计命令入口。单独的 `ycui` 没有命令，控件逻辑在 `ycui/ycButton.cpp` 中，已迁移至 [lib/ycui](../lib/ycui)。', '',
    '| 库 | 声明 | 空函数 | 仅读参数 | 其他 | IDE 状态 |',
    '| --- | ---: | ---: | ---: | ---: | --- |',
    ...rows.map(row => '| ' + row.join(' | ') + ' |'),
    '| 共 ' + rows.length + ' 个库 | ' + (empty + params + review.length) + ' | ' + empty + ' | ' + params + ' | ' + review.length + ' | |',
    '', '## 含其他语句的命令', '', ...review.map(name => '- ' + name), '',
  ].join('\n')
  const path = join(root, 'docs', '支持库备份核对.md')
  if (check) {
    if (read(path).replaceAll('\r\n', '\n') !== report) throw Error('备份核对表需要更新')
  } else writeFileSync(path, report)
  console.log(report.split('\n').find(line => line.startsWith('| 共 ')))
}

if (process.argv.includes('--audit')) {
  auditBackup()
  process.exit(0)
}

const selected = process.argv.find(arg => arg.startsWith('--only='))?.slice(7).split(',')
const outputs = new Map()
let count = 0
// 下载的备份为平铺目录，优先使用其中的同名库。ycui 的源码和清单独立维护。
const folders = new Map()
for (const group of ['易语言的功能库', '易语言的界面库', '支持库源码']) {
  const directory = join(source, group)
  if (!existsSync(directory)) continue
  for (const id of readdirSync(directory)) {
    const folder = join(directory, id)
    if (excludedLibraries.has(id) || existing.has(id) || !existsSync(join(folder, id + '_cmd_typedef.h'))) continue
    if (!selected || selected.includes(id)) folders.set(id, folder)
  }
}
if (selected?.some(id => !folders.has(id))) throw Error('未找到指定支持库 ' + selected.filter(id => !folders.has(id)))
if (!folders.size) throw Error('未找到支持库命令源码 ' + source)
for (const [id, folder] of folders) {
  try {
    const files = convert(folder, id)
    outputs.set(join(root, 'lib', id), files)
    count += files[id + '.commands.ycmd.json'].commands.length
  } catch (error) {
    console.error(id, error.message)
    process.exitCode = 1
  }
}
if (!process.exitCode) {
  for (const [folder, files] of outputs) {
    if (!check) mkdirSync(folder, { recursive: true })
    for (const [name, data] of Object.entries(files)) {
      const path = join(folder, name)
      const json = JSON.stringify(data, null, 2) + '\n'
      if (existsSync(path) && readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === json) continue
      if (check) throw Error('生成内容与仓库不一致 ' + relative(root, path))
      writeFileSync(path, json)
    }
  }
  console.log('支持库 ' + outputs.size + '，命令 ' + count + '，保留已有 ' + [...existing].join('、'))
}
