import { expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importedLibrary } from '../../src/main/eproject/methodCode'
import { lowerComChains } from '../../src/main/compilers/native/comChains'
import { installedComPackage } from '../../src/main/compilers/native/comPackage'
import type { Library } from '../../src/main/compilers/native/bridge'

it('resolves legacy Grid++Report command and property slots independently', () => {
  const index = importedLibrary('gregn45.npk')!
  expect(index.commands[1557]).toBe('DetailGrid')
  expect(index.commands[1601]).toBe('LoadFromFile')
  expect(index.types[159].members[40]).toBe('Title')
})

it('reevaluates COM references inside loops and preserves quoted text and comments', () => {
  const code = [
    '.程序集 测试', '.子程序 运行', '.局部变量 表, 报表',
    '.判断循环首 (表.记录 ().继续 ())', '.判断循环尾 ()',
    '输出 (“表.记录 ().继续 ()”)', "' 表.记录 ().继续 ()"
  ]
  const files = new Map([['a.eyc', code.join('\n')]])
  lowerComChains(files, [{
    constructors: { 报表: 1, 记录集: 2 },
    methods: [{ owner: '报表', name: '记录', ret: '记录集' }]
  } as unknown as Library])
  const result = files.get('a.eyc')!
  expect(result).toContain('.判断循环首 (真)\n__ycCOM1 = 表.记录 ()')
  expect(result).toContain(code.slice(-2).join('\n'))
})

it('ignores unrelated projects and rejects modified COM executables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'com-check-'))
  const previous = process.env.YCIDE_COM_DIR
  try {
    process.env.YCIDE_COM_DIR = dir
    writeFileSync(join(dir, 'a.epp'), 'Name=Example')
    expect(installedComPackage(dir)).toBeUndefined()
    writeFileSync(join(dir, 'a.epp'), 'ComLibrary=demo.npk')
    writeFileSync(join(dir, 'com-package.json'), JSON.stringify({
      version: 1, hashes: { 'yc-com-host.exe': 'invalid', 'yc-com-v1.dll': 'invalid' },
      libraries: { 'demo.npk': { dll: 'yc-com-v1.dll', surfaces: {}, constructors: {}, methods: [] } }
    }))
    writeFileSync(join(dir, 'yc-com-host.exe'), 'modified')
    expect(() => installedComPackage(dir)).toThrow('校验失败')
  } finally {
    if (previous === undefined) delete process.env.YCIDE_COM_DIR
    else process.env.YCIDE_COM_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})
