import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync: vi.fn(fs.renameSync),
    writeFileSync: vi.fn(fs.writeFileSync),
    rmSync: vi.fn(fs.rmSync),
  }
})

let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-output-'))
  for (const file of ['最小控制台.epp', '启动.eyc', '计算.eyc']) {
    copyFileSync(new URL(`../fixtures/native-compiler/${file}`, import.meta.url), join(projectDir, file))
  }
})
afterEach(async () => {
  vi.resetAllMocks()
  await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
})

function failWith(code: string): never {
  throw Object.assign(new Error('raw system error'), { code })
}

describe('原生编译输出错误', () => {
  it.each(['EPERM', 'EACCES', 'EBUSY', 'ENOENT'])('%s 提示排查方法并保留上次的产物', code => {
    const options = { projectDir, arch: 'x64', mode: 'compile' } as const
    const directory = join(projectDir, 'build', 'native', 'windows-x64')
    const target = join(directory, '最小控制台.exe')
    mkdirSync(directory, { recursive: true })
    writeFileSync(target, 'previous')
    vi.mocked(renameSync).mockImplementationOnce(source => {
      if (code === 'ENOENT') rmSync(source)
      failWith(code)
    })

    const result = buildNativeProject(options)
    expect(result).toMatchObject({ success: false, outputFile: '', errorCount: 1 })
    expect(result.diagnostics).toEqual([{ code: 'output.failed', message: result.error }])
    expect(result.error).toContain(code)
    expect(result.error).toContain(target)
    expect(result.error).not.toMatch(/raw system error|\.tmp/)
    expect(result.error).toContain(code === 'ENOENT' ? '隔离记录' : '占用')
    if (code === 'EPERM' || code === 'EACCES') {
      expect(result.error).toContain('写入权限')
      expect(result.error).toContain('拦截记录')
    }
    expect(readFileSync(target, 'utf8')).toBe('previous')
    expect(readdirSync(directory)).toEqual(['最小控制台.exe'])
    expect(buildNativeProject(options).success).toBe(true)
  })

  it('x86 运行时写入失败不会误报为程序占用或安全软件拦截', () => {
    vi.mocked(writeFileSync).mockImplementationOnce(() => failWith('ENOSPC'))
    const result = buildNativeProject({ projectDir, arch: 'x86', mode: 'run' })
    expect(result.error).toContain('磁盘空间')
    expect(result.error).toContain('最小控制台.exe')
    expect(result.error).not.toMatch(/占用|安全软件/)
    expect(renameSync).not.toHaveBeenCalled()
  })

  it('DLL 清理临时文件失败时仍显示最初的错误', () => {
    const project = join(projectDir, '最小控制台.epp')
    writeFileSync(project, readFileSync(project, 'utf8').replace('WindowsConsole', 'DynamicLibrary'))
    vi.mocked(renameSync).mockImplementationOnce(() => failWith('EPERM'))
    vi.mocked(rmSync).mockImplementationOnce(() => failWith('EBUSY'))
    const result = buildNativeProject({ projectDir, arch: 'x86', mode: 'compile' })
    expect(result.error).toContain('最小控制台.dll')
    expect(result.error).toContain('EPERM')
    expect(result.error).not.toContain('EBUSY')
  })

  it('输出目录与已有文件重名时明确提示路径冲突', () => {
    writeFileSync(join(projectDir, 'build'), 'existing')
    const result = buildNativeProject({ projectDir, arch: 'x64' })
    expect(result.error).toContain('创建输出目录失败')
    expect(result.error).toContain('名称冲突')
    expect(readFileSync(join(projectDir, 'build'), 'utf8')).toBe('existing')
  })

  it('临时文件创建被拒绝时提示写入权限，不删除未创建的文件', () => {
    vi.mocked(writeFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('access denied'), { code: 'EACCES', syscall: 'open' })
    })
    const result = buildNativeProject({ projectDir, arch: 'x64' })
    expect(result.error).toContain('写入权限')
    expect(result.error).not.toContain('占用')
    expect(rmSync).not.toHaveBeenCalled()
  })

  it('未知错误保留系统原始消息', () => {
    vi.mocked(renameSync).mockImplementationOnce(() => failWith('EIO'))
    expect(buildNativeProject({ projectDir }).error).toBe('raw system error')
  })
})
