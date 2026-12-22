import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'

const canRun = process.platform === 'win32' && process.arch === 'x64'
const fixture = (name: string) => new URL('../fixtures/native-parameters/' + name, import.meta.url)
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-params-'))
  for (const name of ['标量调用.epp', '运算.eyc', '启动.eyc']) copyFileSync(fixture(name), join(projectDir, name))
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function run(source?: string) {
  const result = buildNativeProject({ projectDir }, source === undefined ? undefined : new Map([['启动.eyc', source]]))
  expect(result.error).toBeUndefined()
  const execution = spawnSync(result.outputFile, [], { timeout: 5000, encoding: 'utf8', windowsHide: true })
  expect(execution.error).toBeUndefined()
  expect(execution.status).toBe(0)
  return execution.stdout.replace(/\r\n/g, '\n')
}

describe('版本 2 标量值传递', () => {
  it.skipIf(!canRun).each([false, true])('A01 跨文件调用，交换工程文件顺序 %s', reverse => {
    if (reverse) {
      const path = join(projectDir, '标量调用.epp')
      const lines = readFileSync(path, 'utf8').split(/\r?\n/)
      const files = lines.filter(line => line.startsWith('File='))
      writeFileSync(path, [...lines.filter(line => !line.startsWith('File=')), ...files.reverse()].join('\n'))
    }
    expect(run()).toBe('* 42\n')
  })

  it.skipIf(!canRun)('通用型按实参布局分别传入文本、整数和参考参数',()=>{
    expect(run(['.子程序 _启动子程序','.局部变量 文, 文本型','.局部变量 数, 整数型',
      '赋给 (文, “示例”)','赋给 (数, 42)','调试输出 (文)','调试输出 (数)',
      '.子程序 赋给','.参数 目标, 通用型, 参考','.参数 输入, 通用型','目标 = 输入'].join('\n'))).toBe('* 示例\n* 42\n')
  })

  it.skipIf(!canRun)('子程序指针能跨调用帧转交，省略时不调用',()=>{
    expect(run(['.子程序 _启动子程序','转交 (&处理)','调用 ()',
      '.子程序 转交','.参数 回调, 子程序指针','调用 (回调)',
      '.子程序 调用','.参数 事件, 子程序指针, 可空','执行子程序 (事件)',
      '.子程序 处理','调试输出 (42)'].join('\n'))).toBe('* 42\n')
  })

  it.skipIf(!canRun)('A02 实参从左至右求值一次，递归帧相互独立', () => {
    expect(run(readFileSync(fixture('求值顺序.eyc'), 'utf8'))).toBe('* 1\n* 2\n* 3\n* 6  120\n')
  })

  it.skipIf(!canRun)('日期与双精度数跨子程序传值', () => {
    expect(run(['.子程序 _启动子程序', '调试输出 (回传 (45231.5) ＝ 45231.5)',
      '.子程序 回传, 日期时间型', '.参数 日期, 日期时间型', '返回 (日期)'].join('\n'))).toBe('* 真\n')
  })

  it.skipIf(!canRun)('A03 零至八参混合传值，嵌套调用不覆盖早先实参', () => {
    const source = [
      '.子程序 _启动子程序', '.局部变量 原值, 整数型', '原值 ＝ -7',
      '调试输出 (零 (), 反 (假), 四 (1, 2, 3, 4), 五 (1, 2, 3, 4, 5))',
      '八 (原值, 反 (假), 3, 4, 五 (5, 6, 7, 8, 9), 反 (真), -8, 五 (1, 2, 3, 4, 原值))',
      '调试输出 (原值)',
      '.子程序 零, 整数型', '返回 (0)',
      '.子程序 反, 逻辑型', '.参数 量, 逻辑型', '返回 (非 (量))',
      ...[4, 5].flatMap(count => [
        '.子程序 ' + (count === 4 ? '四' : '五') + ', 整数型',
        ...Array.from({ length: count }, (_, i) => '.参数 数' + i + ', 整数型'),
        '返回 (数0 * 1000 + 数1 * 100 + 数2 * 10 + 数3' + (count === 5 ? ' + 数4' : '') + ')',
      ]),
      '.子程序 八', ...Array.from({ length: 8 }, (_, i) => '.参数 值' + i + ', ' + ([1, 5].includes(i) ? '逻辑型' : '整数型')),
      '.局部变量 本地, 整数型', '.局部变量 标志, 逻辑型',
      '调试输出 (值0, 值1, 值2, 值3, 值4, 值5, 值6, 值7, 本地, 标志)',
      '值0 ＝ 66', '值7 ＝ 值0', '调试输出 (值7)',
    ].join('\n')
    expect(run(source)).toBe('* 0  真  1234  1239\n* -7  真  3  4  5687  假  -8  1227  0  假\n* 66\n* -7\n')
  })

  it('A01 IR 保存签名、实参类型及结果类型', () => {
    const program = lowerSources(['启动.eyc', '运算.eyc'].map(name => [name, readFileSync(fixture(name), 'utf8')]))
    expect(program.functions.find(fn => fn.name === '求和')).toMatchObject({
      resultType: 'int', parameters: [{ name: '左值', type: 'int' }, { name: '右值', type: 'int' }],
    })
    expect(program.functions[0].body[0]).toMatchObject({
      kind: 'call', name: '显示', args: [{ type: 'int', value: { kind: 'call', name: '求和', args: [{ type: 'int' }, { type: 'int' }] } }],
    })
  })

  it.each([
    ['求和 (1)', '第 2 个参数', '整数型', '缺少'],
    ['调试输出 (求和 (1, 2, 3))', '第 3 个参数', '多余', '整数型'],
    ['求和 (真, 2)', '第 1 个参数', '整数型', '逻辑型'],
    ['调试输出 (求和 (1, 假))', '第 2 个参数', '整数型', '逻辑型'],
    ['调试输出 (求和 (1, ))', '第 2 个参数', '整数型', '缺少'],
    ['求和 (, 2)', '第 1 个参数', '整数型', '缺少'],
    ['调试输出 (求和 (1, “abc”))', '第 2 个参数', '整数型', '文本型'],
    ['.子程序 示例\n.参数 左, 整数型\n.参数 左, 逻辑型', '第 2 个参数', '重复', '左'],
    ['.子程序 示例\n.参数 量, 整数型\n.局部变量 量, 逻辑型', '局部变量', '参数', '量'],
    ['.参数 入口值, 整数型', '启动子程序', '参数'],
    ['.子程序 示例\n.参数 量, 整数型, 参考 参考 可空', '暂不支持', '参考'],
    ['.子程序 示例\n.参数 量, 整数型, 传址 参考 数组', '暂不支持', '传址'],
    ['.子程序 示例\n.参数 量, 整数型, 数组\n示例 (42)', '第 1 个参数', '数组变量', '示例'],
    ['.子程序 示例\n.参数 量, 整数型, 可空 数组 数组', '暂不支持', '可空'],
    ['.子程序 示例\n.参数 量, 子程序指针, 数组', '暂不支持', '子程序指针'],
    ['.子程序 示例\n.局部变量 量, 整数型\n.参数 参数甲, 整数型', '参数', '之前'],
    ['.子程序 示例\n调试输出 (示例 ())', '没有返回值'],
  ])('A04/A05 定位并阻止错误产物 %s', (code, ...expected) => {
    const source = '.子程序 _启动子程序\n' + code
    const result = buildNativeProject({ projectDir }, new Map([['启动.eyc', source]]))
    expect(result).toMatchObject({ success: false, outputFile: '', errorCount: 1 })
    expect(result.error).toContain('启动.eyc:' + source.split('\n').length)
    for (const word of expected) expect(result.error).toContain(word)
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
  })

  it.skipIf(!canRun)('原生导入的工程内子程序可跨程序集调用', () => {
    writeFileSync(join(projectDir, '运算.eyc'), readFileSync(fixture('运算.eyc'), 'utf8').replace(', 公开', ', 工程内'))
    expect(run()).toBe('* 42\n')
  })

  it('A05 私有子程序仅在本程序集可见，报告声明和调用位置', () => {
    const privateSource = readFileSync(fixture('运算.eyc'), 'utf8').replace(', 公开', '')
    const result = buildNativeProject({ projectDir }, new Map([['运算.eyc', privateSource]]))
    expect(result.error).toContain('启动.eyc:6')
    expect(result.error).toContain('未公开')
    expect(result.error).toContain('运算.eyc:4')
  })

  it.skipIf(!canRun)('A03 大栈帧和多级嵌套中保留所有寄存器与栈参数', () => {
    const values = Array.from({ length: 40 }, (_, i) => i - 20)
    const sum = (xs: number[]) => xs.reduce((a, b, i) => (a + (i + 1) * b) | 0, 0)
    const inner = '校验 (' + values.join(', ') + ')'
    const args = values.map((n, i) => i === 0 || i === 39 ? inner : String(n))
    const source = [
      '.子程序 _启动子程序', '调试输出 (校验 (' + args.join(', ') + '))',
      '.子程序 校验, 整数型', ...values.map((_, i) => '.参数 数' + i + ', 整数型'),
      '返回 (' + values.map((_, i) => '数' + i + ' * ' + (i + 1)).join(' + ') + ')',
    ].join('\n')
    const expected = sum(values.map((n, i) => i === 0 || i === 39 ? sum(values) : n))
    expect(run(source)).toBe('* ' + expected + '\n')
  })

  it('不允许传出参数区越过栈页，check 与 build 均拒绝生成产物', () => {
    const args = Array.from({ length: 360 }, (_, i) => String(i))
    const source = [
      '.子程序 _启动子程序', '过大 (' + args.join(',') + ')',
      '.子程序 过大', ...args.map(n => '.参数 数' + n + ', 整数型'),
    ].join('\n')
    for (const checkOnly of [true, false]) {
      const result = buildNativeProject({ projectDir, checkOnly }, new Map([['启动.eyc', source]]))
      expect(result.diagnostics?.[0]).toMatchObject({ code: 'x64.stack', file: '启动.eyc', line: 1 })
      expect(existsSync(join(projectDir, 'build'))).toBe(false)
    }
  })
})
