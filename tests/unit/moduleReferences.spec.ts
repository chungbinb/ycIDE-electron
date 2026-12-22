import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { manageModules } from '../../src/main/moduleManager'
import { inspectModule, modulePath } from '../../src/main/modules'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { linkModules } from '../../src/main/moduleLinker'

let root: string, project: string, file: string
const parse = async (path: string, bytes: Buffer) => inspectModule(path, bytes).info
const run = (enabled: boolean) => buildNativeProject({ projectDir: root, modulesEnabled: enabled, mode: 'compile' })
const manage = (action: 'list' | 'add' | 'remove' | 'replace', path = '', enabled = true) =>
  manageModules(root, action, path, () => enabled, async () => file, parse)
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yc-mod-'))
  project = join(root, '工程.epp')
  file = join(root, '示例.ycm')
  writeFileSync(project, 'Platform=windows\r\nOutputType=Console\r\nFile=EYC|启动.eyc|1\r\n')
  writeFileSync(join(root, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n调试输出 (42)')
  writeFileSync(file, '.模块版本 1\n.子程序 两倍, 整数型, 公开\n.参数 数, 整数型\n返回 (加法 (数, 数))\n.子程序 加法, 整数型, 公开\n.参数 甲, 整数型\n.参数 乙, 整数型\n返回 (甲 + 乙)\n.子程序 未调用, 整数型, 公开\n返回 (不存在 ())')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('模块引用表', () => {
  it('停用后不触碰模块和工程，启用可恢复，移除不删除文件', async () => {
    expect(run(false).success).toBe(true)
    const { modules: [item] } = await manage('add')
    const before = readFileSync(project)
    expect(await manage('remove', item.path, false)).toEqual({ enabled: false, modules: [] })
    expect(run(false).error).toContain('启用模块引用表')
    expect(readFileSync(project)).toEqual(before)
    expect((await manage('list')).modules[0].symbols).toHaveLength(3)
    expect(run(true).success).toBe(true)
    await manage('remove', item.path)
    expect(existsSync(join(root, item.path))).toBe(true)
    expect(run(false).success).toBe(true)
  })
  it('仅加入调用到的子程序及其依赖', async () => {
    const { modules: [item] } = await manage('add')
    const src = new Map([['启动.eyc', '两倍 (21) ' + "' 未调用 ()"]])
    linkModules(root, [item.path], src)
    const text = [...src.values()][1]
    expect(text).toContain('_加法')
    expect(text).not.toContain('未调用')
    writeFileSync(join(root, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n调试输出 (两倍 (21))')
    const result = run(true)
    expect(result.error).toBeUndefined()
    if (process.platform === 'win32') expect(spawnSync(result.outputFile, [], {encoding:'utf8'}).stdout).toContain('42')
  })
  it('同名命令通过模块名消歧，保留字符串和注释', async () => {
    const first = (await manage('add')).modules[0]
    file = join(root, '其他.ycm')
    writeFileSync(file, '.模块版本 1\n.子程序 两倍, 整数型, 公开\n.参数 数, 整数型\n返回 (数 * 2)')
    const second = (await manage('add')).modules[1]
    const refs = [first.path, second.path]
    expect(() => linkModules(root, refs, new Map([['a.eyc','两倍 (1)']]))).toThrow('重名')
    const code = '调试输出 (示例.两倍 (21), 其他.两倍 (4), “其他.两倍 ()”)'
    writeFileSync(join(root, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n' + code)
    const result = run(true)
    expect(result.error).toBeUndefined()
    if (process.platform === 'win32') expect(spawnSync(result.outputFile, [], {encoding:'utf8'}).stdout).toMatch(/42\s+8\s+其他.两倍/)
  })
  it('损坏或缺失时保留原引用，拒绝越界路径', async () => {
    const { modules: [item] } = await manage('add')
    const before = readFileSync(project)
    writeFileSync(file, '错误内容')
    await expect(manage('replace', item.path)).rejects.toThrow()
    expect(readFileSync(project)).toEqual(before)
    expect(() => modulePath(root, 'modules/../示例.ycm')).toThrow()
    rmSync(join(root, item.path))
    expect((await manage('list')).modules[0].error).toBeTruthy()
    expect(run(true).error).toContain('加载失败')
    await manage('remove', item.path)
    expect(run(false).success).toBe(true)
  })
  it('选择文件期间停用，取消尚未写入的变更', async () => {
    let enabled = true
    const before = readFileSync(project)
    const result = await manageModules(root, 'add', '', () => enabled, async () => { enabled = false; return file }, parse)
    expect(result.enabled).toBe(false)
    expect(readFileSync(project)).toEqual(before)
  })
})

const samples = '易语言模块和源码'
const files = existsSync(samples) ? readdirSync(samples, { recursive: true, encoding: 'utf8' }).filter(f => /精易模块.*10\.3\.5.*\.ec?$/.test(f)) : []
for (const f of files.filter(name => name.endsWith('.e'))) it('逐项核对精易源码的子程序及 DLL 引用 ' + f, async () => {
  const { parseNativeProjectSnapshot } = await import('../../src/main/eproject/sections')
  const { parseNativeProject, createNameResolver, methodToText } = await import('../../src/main/eproject/nativeProject')
  const project = parseNativeProject(parseNativeProjectSnapshot(readFileSync(join(samples, f))), false)
  const resolve = createNameResolver(project)
  const targets = new Map([...project.methods, ...project.dllDeclares].map(m => [m.id, m.name]))
  const missing: string[] = []
  let checked = 0
  for (const method of project.methods) {
    const text = methodToText(method, resolve, project.supportLibraries)
    const body = Buffer.from(method.codeData.expressionData)
    const refs = Buffer.from(method.codeData.methodReference)
    for (let i = 0; i < refs.length; i += 4) {
      const pos = refs.readUInt32LE(i)
      const id = body.readInt32LE(pos + 1)
      const name = targets.get(id)
      if (!name || !text.includes(name)) missing.push(method.name + ' -> ' + (name || id))
      checked++
    }
    if (/_Lib\d+|未识别表达式|反编译失败/.test(text)) missing.push(method.name)
    if (method.name === '系统_创建桌面快捷方式W') expect(text).toContain('#IShellLinkW_SetPath')
    if (method.name === '系统_取桌面快捷方式W') expect(text).toContain('#IShellLinkW_GetPath')
  }
  expect(checked).toBe(9665)
  expect(missing).toEqual([])
  const internal = project.methods.filter(m => m.projectInternal)
  expect(internal).toHaveLength(67)
  expect(internal.every(m => !(m.flags & 8))).toBe(true)
  expect(internal.map(m => m.name)).toEqual(expect.arrayContaining(['__make_list', '取变量地址_短整数']))
})

for (const f of files) it('精易 10.3.5 引用及原生运行 ' + f, async () => {
  file = join(samples, f)
  const { modules: [item] } = await manage('add')
  expect(item.metadata).toMatchObject({ name: '精易模块', author: '广大易友', version: '10.3' })
  expect(item.symbols.filter(s => ['子程序','类方法'].includes(s.category))).toHaveLength(2781)
  const classes = item.symbols.filter(s => s.category === '类').map(s => s.name)
  expect(classes).toHaveLength(68)
  const images = item.symbols.filter(s => s.category === '资源' && s.resourceType === '图片')
  expect(images).toHaveLength(19)
  expect(images).toContainEqual(expect.objectContaining({ name: 'FMTID_AudioSummaryInformation', resourceSize: 16 }))
  expect(item.symbols.filter(s => s.category === '常量')).toHaveLength(1325)
  expect(classes).toContain('字节流')
  expect(item.symbols.some(s => [s.name, s.ownerTypeName].some(name => name === '类_数据报' || name.startsWith('_Cls_')))).toBe(false)
  const source = '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n调试输出 (精易模块.文本_取行数 (“你好” + 字符 (10) + “世界”), 文本_取行数 (“台” + 字符 (10)), 文本_取行数 (“”))'
  writeFileSync(join(root, '启动.eyc'), source)
  const result = run(true)
  expect(result.error).toBeUndefined()
  if (process.platform === 'win32') expect(spawnSync(result.outputFile, [], {encoding:'utf8'}).stdout).toMatch(/2\s+1\s+0/)
  writeFileSync(join(root, '启动.eyc'), source + '\n调试输出 (运算_象素到厘米 (100), 运算_厘米到象素 (2.0), 运算_求阶乘 (6), 取文本长度 (文本_取空白文本 (5)), 文本_颠倒 (“中文ABC”, 真))')
  const more = run(true)
  expect(more.error).toBeUndefined()
  if (process.platform === 'win32') expect(spawnSync(more.outputFile, [], {encoding:'utf8'}).stdout).toMatch(/3\.52783.*56\.692\s+720\s+5\s+CBA文中/)
  writeFileSync(join(root, '启动.eyc'), source + '\n文本_取随机字母 ()')
  expect(run(true).error).toContain('仅可浏览')
})
