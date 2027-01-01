import { describe, expect, it } from 'vitest'
import AdmZip from 'adm-zip'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { nativeLibrary, canBuild } from './helpers/nativeLibrary'

const lib = nativeLibrary('ecompress', '字节集往返')
const example = resolve(__dirname, '../../examples/ecompress/窗口示例')
const execute = (file: string, cwd: string) => execFileSync(file, [], {
  cwd, windowsHide: true, timeout: 20000, encoding: 'utf8',
})
const raw = Buffer.from([65, 0, 66, 255, 0, 13, 10])

async function runWindow(name: string, change: (program: string) => string) {
  const projectDir = join(lib.temp, name)
  mkdirSync(projectDir)
  const form = JSON.parse(readFileSync(join(example, '_启动窗口.efw'), 'utf8'))
  form.properties = { 可视: false }
  writeFileSync(join(projectDir, '_启动窗口.efw'), JSON.stringify(form))
  // 本测试只复制表单与程序集，不沿用演示工程本地添加的独立模块。
  writeFileSync(join(projectDir, '压缩进度.epp'), [
    'Version=1','ProjectName=压缩进度','OutputType=WindowsApp','Platform=windows',
    'UiProvider=ycide.krnln.win32','Compiler=ycide.zig','File=EFW|_启动窗口.efw|1','File=EYC|_启动窗口.eyc|0',
  ].join('\n'))
  const src = readFileSync(join(example, '_启动窗口.eyc'), 'utf8').replaceAll('\r', '')
  writeFileSync(join(projectDir, '_启动窗口.eyc'), change(src))
  const { result, errors } = await lib.compileDirectory(projectDir)
  expect(result.success, errors).toBe(true)
  execute(result.outputFile!, projectDir)
  return { output: dirname(result.outputFile!), read: (file: string) => readFileSync(join(projectDir, file), 'utf8') }
}

describe('第 10 项 压缩解压支持库', () => {
  it.skipIf(!canBuild)('验证 ZIP 往返、GBK、UTF-8、空目录、取消、损坏数据和替换回滚', () => {
    lib.probe([])
  }, 140000)
  it.skipIf(!canBuild)('读取其他工具生成的 ZIP，保留已有内容并拒绝越界路径', async () => {
    const program = `.版本 2
.程序集 测试
.程序集变量 中止, 逻辑型
.子程序 _启动子程序
.局部变量 读包, ZIP压缩
置压缩解压UTF8字符集 (真)
调试输出 (读包.解压 (“外部.zip”, “原有目录”))
调试输出 (读包.解压 (“异常.zip”, “原有目录”))
中止 ＝ 真
调试输出 (读包.解压 (“取消.zip”, “取消输出”))
调试输出 (读包.取进度提示 ())

.子程序 _读包_解压缩进度, 逻辑型
.参数 百分比, 整数型
.如果真 (中止 且 百分比 ＞ 0)
    返回 (假)
.如果真结束
返回 (真)
`
    const { result, errors, projectDir } = await lib.build(program)
    expect(result.success, errors).toBe(true)
    const dir = join(projectDir, '原有目录')
    mkdirSync(dir)
    writeFileSync(join(dir, '原样保留.txt'), '已有内容')
    const external = new AdmZip()
    external.addFile('目录/中文.bin', raw)
    external.addFile('空目录/', Buffer.alloc(0))
    external.addFile('文本.txt', Buffer.from('文本'.repeat(2048)))
    external.writeZip(join(projectDir, '外部.zip'))
    const odd = new AdmZip()
    odd.addFile('0.txt', Buffer.from('此文件不应提前写出'))
    odd.addFile('aa/b.bin', raw)
    const bad = odd.toBuffer()
    for (let i = bad.indexOf('aa/b.bin'); i >= 0; i = bad.indexOf('aa/b.bin', i + 1)) bad.write('../b.bin', i)
    writeFileSync(join(projectDir, '异常.zip'), bad)
    const cancel = new AdmZip()
    cancel.addFile('中止文件.bin', Buffer.alloc(200000, 32))
    cancel.writeZip(join(projectDir, '取消.zip'))
    const stdout = execute(result.outputFile!, projectDir)
    expect(stdout.split(/\r?\n/).filter(l => l.startsWith('* '))).toEqual(['* 1', '* 0', '* 0', '* “解压已取消”'])
    expect(readFileSync(join(dir, '目录/中文.bin'))).toEqual(raw)
    expect(readFileSync(join(dir, '文本.txt'), 'utf8')).toBe('文本'.repeat(2048))
    expect(readFileSync(join(dir, '原样保留.txt'), 'utf8')).toBe('已有内容')
    expect(readdirSync(join(dir, '空目录'))).toEqual([])
    expect(existsSync(join(projectDir, 'b.bin'))).toBe(false)
    expect(existsSync(join(dir, '0.txt'))).toBe(false)
    expect(existsSync(join(projectDir, '取消输出'))).toBe(false)
  }, 140000)
  it('对照导出 TXT 保留全部命令、进度事件、参数与返回类型', () => {
    const info = lib.info()
    expect(info.commands.map(c => c.name)).toEqual(['压缩', '字节集压缩', '解压', '取进度提示', '置压缩解压UTF8字符集'])
    expect(info.commands.some(c => c.interfaceOnly)).toBe(false)
    expect(info.windowUnits[0]).toMatchObject({ name: 'ZIP压缩', toolboxCategory: '功能组件', nonVisual: true })
    for (const [i, ev] of info.windowUnits[0].events.entries()) {
      expect(ev).toMatchObject({ name: ['压缩进度', '解压缩进度'][i], returnType: '逻辑型',
        args: [{ name: '已完成百分比', dataType: '整数型' }] })
    }
    expect(info.windowUnits[0].events).toHaveLength(2)
  })
  it.skipIf(!canBuild)('实际编译控制台示例，用独立 ZIP 读取器复核中文路径和逐字节内容', async () => {
    const { result, errors, projectDir } = await lib.build(lib.source)
    expect(result.success, errors).toBe(true)
    const stdout = execute(result.outputFile!, projectDir)
    expect(stdout).toContain('7  0  255')
    expect(stdout).toContain('压缩完成')
    const dir = dirname(result.outputFile!)
    const pack = join(dir, readdirSync(dir).find(n => n.startsWith('ZIP示例_'))!)
    expect(readFileSync(join(pack, '还原/资料/原始数据.bin'))).toEqual(raw)
    for (const name of ['数据.zip', '目录.zip']) {
      expect(new AdmZip(join(pack, name)).readFile('资料/原始数据.bin')).toEqual(raw)
    }
  }, 140000)
  it.skipIf(!canBuild)('运行窗口，分别触发进度取消和正常完成，检查文件和提示文字', async () => {
    const { read, output } = await runWindow('进度窗口', src => src
      .replace('.子程序 _执行_被单击', [
        '_中止演示_被单击 ()',
        '写到文件 (“取消.txt”, 到字节集 (状态.标题))',
        '写到文件 (“取消目录.txt”, 到字节集 (输出路径.内容))',
        '延时 (30)',
        '_执行_被单击 ()',
        '写到文件 (“完成.txt”, 到字节集 (状态.标题 ＋ “/” ＋ 到文本 (进度.位置)))',
        '_启动窗口.投递信息 (16, 0, 0)', '', '.子程序 _执行_被单击',
      ].join('\n'))
      .replace('返回 (真)\n\n.子程序 _退出', '写到文件 (“事件.txt”, 到字节集 (压缩器.取进度提示 ()))\n\n.子程序 _退出'))
    expect(read('取消.txt')).toContain('已取消')
    expect(existsSync(join(read('取消目录.txt'), '中文示例.zip'))).toBe(false)
    expect(read('完成.txt')).toBe('解压完成，7 个字节与原始内容一致。/100')
    expect(read('事件.txt')).toContain('解压 100%')
    expect(readdirSync(output).some(n => n.startsWith('进度示例_'))).toBe(true)
  }, 140000)
})
