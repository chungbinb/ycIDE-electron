import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const sourceDir = resolve('bootstrap/lexer')
const projectDir = mkdtempSync(join(tmpdir(), 'ycide-lexer-'))
const read = (file: string) => readFileSync(join(sourceDir, file), 'utf8')
let outputFile: string
beforeAll(() => {
  for (const name of ['词法分析器.epp', '启动.eyc', '扫描.eyc']) {
    copyFileSync(join(sourceDir, name), join(projectDir, name))
  }
  const result = buildNativeProject({ projectDir })
  expect(result.error).toBeUndefined()
  outputFile = result.outputFile
})
afterAll(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

// 用按行分组的正则表达式独立计算位置，避免和易承程序复用同一套扫描逻辑。
function reference(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const tokens: string[] = []
  const rules = [
    ['空白', /^[ \t　]+/u],
    ['注释', /^'.*/u],
    ['文本', /^(?:“[^”]*”|"[^"]*")/u],
    ['引号未闭合', /^[“"].*/u],
    ['小数', /^\d+\.\d+/u],
    ['整数', /^\d+/u],
    ['标识符', /^[A-Za-z_㐀-䶿一-鿿][A-Za-z_0-9㐀-䶿一-鿿]*/u],
    ['标点', /^[.(),[\]{}#（），]/u],
    ['运算符', /^(?:<>|[!<=>]=|[+\-*/%\\=<>!＋－×÷％＼＝＜＞≤≥≠])/u],
    ['非法字符', /^./u],
  ] as const
  let column = 1
  for (const [i, line] of lines.entries()) {
    let rest = line
    column = 1
    while (rest) {
      const [kind, pattern] = rules.find(([, pattern]) => pattern.test(rest))!
      const word = rest.match(pattern)![0]
      if (kind !== '空白') tokens.push(['* ' + (i + 1), column, kind, word].join('  '))
      rest = rest.slice(word.length)
      column += Array.from(word).length
    }
  }
  tokens.push(['* ' + lines.length, column, '结束'].join('  '))
  return tokens
}

function scan(source: string): string[] {
  writeFileSync(join(projectDir, '输入.eyc'), source)
  const result = spawnSync(outputFile, [], { cwd: projectDir, encoding: 'utf8', windowsHide: true, timeout: 5000 })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
  return result.stdout.replace(/\r\n/g, '\n').trimEnd().split('\n')
}

describe.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('版本 2 自举词法分析实验', () => {
  it.each(['输入.eyc', '启动.eyc', '扫描.eyc'])('原生程序扫描 %s 的全部词法记号、行列和原文', file => {
    const text = read(file)
    expect(scan(text)).toEqual(reference(text))
  })
  it('长注释、长标识符和混合码点跨越多次正向扫描和反向切片', () => {
    const text = "'" + '中文😀'.repeat(20000) + '\r\n' + '甲乙a1'.repeat(5000) + ' = 42\n' + read('扫描.eyc')
    expect(scan(text)).toEqual(reference(text))
  })
  it.each([
    '', '\uFEFF.版本 2\r\n\r\n\t计数2 ＝ -1.25  \' 注释\r返回 (计数2)\n',
    '“引号里的 ()，和 \' 与 😀” ＋ "abc" <> 3.14 >= 2',
    '“未闭合\n一 ＝ 12\r"x\r\n😀 ABC123 [] >= != <= ==',
    '调试输出 (“123”, .版本, 0.7, 42) \' 备注',
  ])('混合换行、字符串、非法字符和恢复 %s', text => {
    expect(scan(text)).toEqual(reference(text))
  })
})
