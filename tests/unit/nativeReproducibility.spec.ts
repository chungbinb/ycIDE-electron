import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { version, ycideCompilerReleasedAt } from '../../package.json'

const cases = [
  { name: '控制台 EXE', folder: 'native-compiler', files: ['最小控制台.epp', '启动.eyc', '计算.eyc'], dll: false },
  { name: '窗口 EXE', folder: 'native-window', files: ['原生窗口.epp', '_启动窗口.efw', '_启动窗口.eyc'], dll: false },
  { name: '动态库 DLL', folder: 'native-compiler', files: ['最小控制台.epp', '启动.eyc', '计算.eyc'], dll: true },
]

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

it('编译器发布时间包含时区，且日期与本版本的更新说明一致', () => {
  expect(ycideCompilerReleasedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/)
  const notes = readFileSync(new URL('../../版本更新说明.md', import.meta.url), 'utf8')
  expect(notes).toContain(`v${version}(${ycideCompilerReleasedAt.slice(0, 10)})`)
})

describe.each(['x86', 'x64'])('%s 原生编译可复现性', arch => {
  it.each(cases)('$name 在重复构建、跨日期和迁移目录后保持字节一致', async ({ folder, files, dll }) => {
    const root = mkdtempSync(join(tmpdir(), 'yc-repro-'))
    function prepare(dir: string) {
      mkdirSync(dir)
      for (const file of files) {
        const src = new URL(`../fixtures/${folder}/${file}`, import.meta.url)
        const dest = join(dir, file)
        if (dll && file.endsWith('.epp')) {
          writeFileSync(dest, readFileSync(src, 'utf8').replace('WindowsConsole', 'DynamicLibrary'))
        } else copyFileSync(src, dest)
      }
      return dir
    }
    function compile(projectDir: string) {
      const result = buildNativeProject({ projectDir, arch, mode: 'compile' })
      expect(result.success, result.error).toBe(true)
      expect(extname(result.outputFile)).toBe(dll ? '.dll' : '.exe')
      const bytes = readFileSync(result.outputFile)
      unlinkSync(result.outputFile) // 防止下一轮误读已有产物
      const pe = bytes.readUInt32LE(0x3c)
      expect(bytes.readUInt32LE(pe)).toBe(0x4550)
      expect(bytes.readUInt16LE(pe + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
      expect(bytes.readUInt32LE(pe + 8)).toBe(Date.parse(ycideCompilerReleasedAt) / 1000)
      expect(Boolean(bytes.readUInt16LE(pe + 22) & 0x2000)).toBe(dll)
      return bytes
    }
    try {
      vi.useFakeTimers({ toFake: ['Date'] })
      const dir = prepare(join(root, 'A'))
      const first = compile(dir)
      function compare(label: string, next: Buffer) {
        expect(sha256(next), label).toBe(sha256(first))
        expect(next.equals(first), label).toBe(true)
      }
      compare('立即重编', compile(dir))
      vi.setSystemTime(Date.now() + 86400000)
      compare('次日重编', compile(dir))
      compare('新目录重编', compile(prepare(join(root, '不同长度的项目 目录'))))
    } finally {
      vi.useRealTimers()
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
