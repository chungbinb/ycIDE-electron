import { afterAll, beforeAll, expect } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setCompilerHost } from '../../../src/main/compiler'
import { libraryManager } from '../../../src/main/libraryManager'
import { setRuntimeEnv } from '../../../src/main/runtimeEnv'

const root = resolve(__dirname, '../../..')
const canBuild = process.platform === 'win32' && existsSync(join(root, 'compiler/zig/zig.exe'))
export function nativeWindow(id: string) {
  const temp = mkdtempSync(join(tmpdir(), 'ycide-' + id + '-'))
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
  afterAll(() => { rmSync(temp, { recursive: true, force: true }) })
  return { temp, errors, root, canBuild }
}
