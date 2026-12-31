import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const windows = process.platform === 'win32' && process.arch === 'x64'
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'yc-wndproc-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

function writeProject(arch: string, withWindow: boolean, api: 'A' | 'W' = 'W') {
  const wide = arch === 'x64'
  const word = wide ? '长整数型' : '整数型'
  const int = '整数型'
  const write = (name: string, source: string) => writeFileSync(join(dir, name), source)
  write('p.epp', ['Version=1', 'Platform=windows', 'OutputType=' + (withWindow ? 'WindowsApp' : 'WindowsConsole'),
    ...(withWindow ? ['File=EFW|主窗.efw|1'] : []), 'File=EYC|main.eyc|0', 'File=EDT|types.edt|0', 'File=ELL|api.ell|0'].join('\n'))
  if (withWindow) write('主窗.efw', JSON.stringify({ name:'主窗', sourceFile:'main.eyc', width:160, height:120, controls:[] }))
  const dll = (name: string, result: string, types: string[], module = 'user32') =>
    ['.DLL命令 ' + name + ', ' + result + ', "' + module + '.dll", "' + name.replace(/W$/, api) + '"',
      ...types.map((type, i) => '.参数 参数' + i + ', ' + type)].join('\n')
  write('api.ell', [
    dll('GetModuleHandleW', word, [word], 'kernel32'), dll('ExitProcess', '', [int], 'kernel32'),
    dll('RegisterClassExW', int, ['窗口类']), dll('CreateWindowExW', word, [int,'文本型','文本型',int,int,int,int,int,word,word,word,word]),
    dll('PostMessageW', int, [word,int,word,word]), dll('GetMessageW', int, ['消息结构, 传址',word,int,int]),
    dll('DispatchMessageW', word, ['消息结构']), dll('DefWindowProcW', word, [word,int,word,word]),
    dll('CallWindowProcW', word, [word,word,int,word,word]),
  ].join('\n'))
  const declaration = (name: string, fields: Record<string, string>) =>
    ['.数据类型 ' + name, ...Object.entries(fields).map(([k,t]) => '.成员 ' + k + ', ' + t)].join('\n')
  const types = declaration('窗口类', {
    大小:int, 样式:int, 入口:word, 类附加:int, 窗口附加:int, 实例:word, 图标:word,
    光标:word, 背景:word, 菜单:'文本型', 类名:'文本型', 小图标:word,
  }) + '\n' + declaration('消息结构', { 窗口:word, 编号:int, 甲:word, 乙:word, 时间:int, 横:int, 纵:int })
  write('types.edt', types)
  const payload = wide ? '到长整数 (“4294967296”)' : '16384'
  const expected = wide ? '到长整数 (“4294967313”)' : '16401'
  const source = `.版本 2
.程序集 ${withWindow ? '窗口程序集_主窗' : '主程序'}
.程序集变量 收到, ${word}
.子程序 ${withWindow ? '_主窗_创建完毕' : '_启动子程序, 整数型'}
.局部变量 类, 窗口类
.局部变量 句柄, ${word}
.局部变量 信息, 消息结构
类.入口 ＝ 取入口 ()
.如果真 (类.入口 ≠ 取子程序地址 (&处理消息))
    ExitProcess (10)
.如果真结束
.如果真 (CallWindowProcW (类.入口, 0, 32769, ${payload}, 17) ≠ ${expected})
    ExitProcess (11)
.如果真结束
收到 = 0
类.大小 = ${wide ? 80 : 48}
类.实例 = GetModuleHandleW (0)
类.菜单 = “”
类.类名 = “${api === 'A' ? 'YcWndProcTest' : '回调验证'}”
.如果真 (RegisterClassExW (类) ＝ 0)
    ExitProcess (12)
.如果真结束
句柄 = CreateWindowExW (0, 类.类名, “隐藏窗口”, 0, 0, 0, 100, 80, 0, 0, 类.实例, 0)
.如果真 (句柄 ＝ 0)
    ExitProcess (13)
.如果真结束
PostMessageW (句柄, 32769, ${payload}, 17)
.如果真 (GetMessageW (信息, 句柄, 32769, 32769) ≤ 0)
    ExitProcess (14)
.如果真结束
.如果真 (DispatchMessageW (信息) ≠ ${expected})
    ExitProcess (15)
.如果真结束
.如果真 (收到 ≠ 句柄)
    ExitProcess (16)
.如果真结束
ExitProcess (73)
${withWindow ? '返回 ()' : '返回 (1)'}
.子程序 取入口, ${word}
返回 (取子程序地址 (&处理消息))
.子程序 处理消息, ${word}
.参数 窗口, ${word}
.参数 编号, 整数型
.参数 甲, ${word}
.参数 乙, ${word}
.如果真 (编号 ＝ 32769)
    收到 = 窗口
    返回 (甲 + 乙)
.如果真结束
返回 (DefWindowProcW (窗口, 编号, 甲, 乙))`
  write('main.eyc', source)
  return { source, types }
}

it.skipIf(!windows).each([
  ['x86', 'W'], ['x64', 'W'], ['x86', 'A'], ['x64', 'A'],
] as const)('%s 取址跨栈帧稳定，Windows 可直接调用并通过 RegisterClassEx%s 给真实窗口派遣消息', (arch, api) => {
  for (const withWindow of [false, true]) {
    writeProject(arch, withWindow, api)
    const built = buildNativeProject({ projectDir:dir, arch, loadedLibraries:['spec'], mode:'compile',
      target: withWindow ? { outputType:'Project', staticLink:true } : undefined })
    expect(built.error).toBeUndefined()
    const run = spawnSync(built.outputFile, [], { cwd:dir, windowsHide:true, timeout:6000, encoding:'utf8' })
    expect(run.status, run.error?.message ?? run.stderr).toBe(73)
  }
}, 30000)

it.each(['x86', 'x64'])('%s 拦截过短的 MSG 和无效的回调地址表达式', arch => {
  const { source, types } = writeProject(arch, false)
  const check = (file: string, text: string) => buildNativeProject(
    { projectDir:dir, arch, loadedLibraries:['spec'], checkOnly:true }, new Map([[file, text]]))
  expect(check('types.edt', types.split('.成员 横')[0]).error).toContain('MSG 结构')
  expect(check('main.eyc', source.replace('取子程序地址 (&处理消息)', '取子程序地址 (123)')).error).toContain('&子程序名')
  if (arch === 'x64') {
    expect(check('main.eyc', source.replace('.子程序 取入口, 长整数型', '.子程序 取入口, 整数型')).error).toContain('避免截断')
  }
})
