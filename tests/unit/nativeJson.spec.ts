import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const dir = mkdtempSync(join(tmpdir(), 'ycide-json-'))
const example = resolve('examples/native-json')
let outputFile: string
beforeAll(() => {
  for (const name of ['JSON解析器.epp', '启动.eyc', '解析.eyc']) {
    copyFileSync(join(example, name), join(dir, name))
  }
  const result = buildNativeProject({ projectDir: dir })
  expect(result.error).toBeUndefined()
  outputFile = result.outputFile
})
afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function parse(text: string): string[][] {
  writeFileSync(join(dir, '输入.json'), text)
  const child = spawnSync(outputFile, [], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 5000 })
  expect(child.error).toBeUndefined()
  expect(child.status, child.stderr).toBe(0)
  return child.stdout.trimEnd().split(/\r?\n/).map(line => line.slice(2).split('  '))
}

describe.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('原生 JSON 样例', () => {
  it.each([
    readFileSync(join(example, '输入.json'), 'utf8'),
    ' { "x": [ {}, [], "\\u4e2d\\u6587", -0.02E-3, true, false, null ], "嵌套": [ [ [ 123 ] ] ] } ',
    '["\\t\\/\\\\\\"","😀",0,1234,-1e+42,0.2,{"中文":3}]', '0', 'null', 'true', '""', '[]', '{}',
  ])('对照 JSON.parse 验证每个节点及其源码范围 %s', text => {
    const [head, ...nodes] = parse(text)
    expect(head).toEqual(['成功', String(nodes.length)])
    const characters = Array.from(text)
    const values: unknown[] = []
    const children = new Map<number, number>()
    for (const [id, parent, type, key, start, end] of nodes) {
      const value = JSON.parse(characters.slice(Number(start) - 1, Number(end)).join(''))
      expect(Number(id)).toBe(values.length + 1)
      expect(type).toBe(value === null ? '空值' : Array.isArray(value) ? '数组'
        : { object: '对象', string: '字符串', number: '数值', boolean: '逻辑值' }[typeof value])
      if (id === '1') {
        expect(parent).toBe('0')
        expect(value).toEqual(JSON.parse(text))
      } else {
        const container = values[Number(parent) - 1] as Record<string, unknown>
        const index = children.get(Number(parent)) ?? 0
        expect(value).toEqual(container[Array.isArray(container) ? String(index) : key])
        children.set(Number(parent), index + 1)
      }
      values.push(value)
    }
    values.forEach((value, i) => {
      if (value && typeof value === 'object') expect(children.get(i + 1) ?? 0).toBe(Object.keys(value).length)
    })
  })

  it.each([
    ['', 1], ['[1,]', 4], ['{"a":}', 6], ['{"a" 1}', 6], ['{"x":1,}', 8], ['true false', 6],
    ['"abc', 5], ['"a\nb"', 3], ['"\\q"', 3], ['"\\u0Z00"', 5], ['[false', 7],
    ['01', 2], ['-01', 3], ['1.', 3], ['1E+', 4], ['nullx', 5], ['[1 2]', 4],
    ['{"😀":truX}', 9], ['[[]}', 4], ['[', 2],
  ])('拒绝非法输入并指出第一个错误码点 %s', (text, position) => {
    expect(() => JSON.parse(text)).toThrow()
    const [diagnostic] = parse(text)
    expect(diagnostic).toEqual(['错误', String(position), expect.any(String)])
  })

  it('在样例约定的深度边界内成功，超出时报告原因', () => {
    const nested = (n: number) => '['.repeat(n) + '0' + ']'.repeat(n)
    expect(parse(nested(127))[0]).toEqual(['成功', '128'])
    expect(parse(nested(128))[0][2]).toContain('128')
  })

  it('动态数组多次扩容，节点数超过原先的 1024 个仍保留内容和位置', () => {
    const list = (n: number) => '[' + Array(n).fill('0').join(',') + ']'
    expect(parse(list(1023))[0]).toEqual(['成功', '1024'])
    const [header, ...rows] = parse(list(4096))
    expect(header).toEqual(['成功', '4097'])
    expect(rows).toHaveLength(4097)
    expect(rows[0]).toEqual(['1', '0', '数组', '', '1', '8193'])
    expect(rows.at(-1)).toEqual(['4097', '1', '数值', '', '8192', '8192'])
  })
})
