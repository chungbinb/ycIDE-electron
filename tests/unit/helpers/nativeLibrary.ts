import { afterAll, beforeAll, expect } from 'vitest'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { compileProject, setCompilerHost } from '../../../src/main/compiler'
import { libraryManager } from '../../../src/main/libraryManager'
import { setRuntimeEnv } from '../../../src/main/runtimeEnv'

const root = resolve(__dirname, '../../..')
export const canBuild = process.platform === 'win32' && existsSync(join(root, 'compiler/zig/zig.exe'))

// 在临时工程中实际走 IDE 的编译、链接及控制台执行路径，示例目录保持只读。
export function nativeLibrary(id: string, exampleName: string) {
  const temp = mkdtempSync(join(tmpdir(), 'ycide-' + id + '-'))
  const example = join(root, 'examples', id, exampleName)
  const source = readFileSync(example + '.eyc', 'utf8')
  const errors: string[] = []
  beforeAll(() => {
    setRuntimeEnv({ appPath: root, isPackaged: false, userDataPath: temp, appVersion: 'test' })
    setCompilerHost({
      emitOutput: m => { if (m.type === 'error') errors.push(m.text) },
      requestFocusIdeWindow: () => {}, notifyProcessExit: () => {}, openPathExternally: async () => '',
    })
    libraryManager.scan()
    expect(libraryManager.load(id).success).toBe(true)
  })
  afterAll(() => rmSync(temp, { recursive: true, force: true }))

  async function compileDirectory(projectDir: string) {
    errors.length = 0
    const result = await compileProject({ projectDir, mode: 'build' })
    return { result, projectDir, errors: errors.join('\n') }
  }

  async function build(program: string) {
    const projectDir = mkdtempSync(join(temp, 'program-'))
    copyFileSync(example + '.epp', join(projectDir, exampleName + '.epp'))
    writeFileSync(join(projectDir, exampleName + '.eyc'), program, 'utf8')
    return compileDirectory(projectDir)
  }

  async function run(program = source) {
    const { result, projectDir, errors } = await build(program)
    expect(result.success, errors).toBe(true)
    const { stdout: output } = await promisify(execFile)(result.outputFile!, [], { cwd: projectDir, windowsHide: true, timeout: 15000, encoding: 'utf8' })
    return output.split(/\r?\n/).filter(line => line.startsWith('* ')).map(line => line.slice(2).trimEnd())
  }

  function probe(flags: string[]) {
    const output = join(temp, id + '-probe.exe')
    const built = spawnSync(join(root, 'compiler/zig/zig.exe'), [
      'c++', '-std=c++17', '-target', 'x86_64-windows-gnu', 'tests/fixtures/' + id + '-runtime.cpp',
      'lib/' + id + '/impl/windows.cpp', ...flags, '-o', output,
    ], { cwd: root, windowsHide: true, timeout: 110000, encoding: 'utf8' })
    expect(built.status, built.error?.message || built.stderr).toBe(0)
    const run = spawnSync(output, [], { cwd: temp, windowsHide: true, timeout: 20000, encoding: 'utf8' })
    expect(run.status, run.error?.message || run.stderr).toBe(0)
  }

  return { temp, source, run, build, compileDirectory, probe, info: () => libraryManager.getLibInfo(id)! }
}
