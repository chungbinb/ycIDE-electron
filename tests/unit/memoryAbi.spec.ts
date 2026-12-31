import { expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, copyFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { blockAbi, writeLiteralHeader } from '../../src/main/compilers/memoryAbi'

it('只读字面量使用同一块头并保留旧桥接偏移', () => {
  const bytes = Buffer.alloc(48)
  writeLiteralHeader(bytes, 40, 7)
  expect(bytes.readUInt32LE(8)).toBe(0x424d4359)
  expect(bytes.readUInt16LE(12)).toBe(1)
  expect(bytes[14]).toBe(3)
  expect(bytes.readUInt32LE(16)).toBe(7)
  expect(bytes.readInt32LE(32)).toBe(-1)
  expect(bytes.readInt32LE(36)).toBe(7)
})

const zig = resolve('compiler/zig/zig.exe')
for (const arch of ['x86','x64']) {
  it.skipIf(process.platform !== 'win32' || !existsSync(zig))(arch + ' ABI 所有权、原子引用与写时复制', () => {
    const dir = mkdtempSync(join(process.env.YC_ABI_DEMO || tmpdir(), 'abi-'+arch+'-'))
    try {
      copyFileSync('tests/unit/helpers/blockAbi.cpp',join(dir,'blockAbi.cpp'))
      copyFileSync('lib/krnln/include/yc_memory.hpp',join(dir,'yc_memory.hpp'))
      const target = (arch === 'x86' ? 'x86' : 'x86_64') + '-windows-gnu'
      const result = spawnSync(zig,['c++','-target', target,'-std=c++17','-O1','-s','blockAbi.cpp','-o','probe.exe'],
        {cwd:dir,encoding:'utf8',windowsHide:true,timeout:150000})
      expect(result.status,result.stderr).toBe(0)
      const out = spawnSync(join(dir,'probe.exe'),[],{cwd:dir,encoding:'utf8',windowsHide:true,timeout:40000})
      expect(out.status,out.stdout+out.stderr).toBe(0)
      expect(out.stdout.trim()).toBe('ABI='+blockAbi.version+' ptr='+(arch==='x86'?4:8)+' header='+blockAbi.headerSize+' pairs=100000 frees=4 ok')
      if(process.env.YC_ABI_DEMO)writeFileSync(join(dir,'result.txt'),out.stdout)
    } finally {
      if (!process.env.YC_ABI_DEMO) rmSync(dir,{recursive:true,force:true,maxRetries:4})
    }
  },210000)
}
