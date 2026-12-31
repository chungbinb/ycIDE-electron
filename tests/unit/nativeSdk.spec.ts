import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import AdmZip from 'adm-zip'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { libraryManager } from '../../src/main/libraryManager'
import { readSdkPackage } from '../../src/main/nativeSdk'
import { buildNativeProject } from '../../src/main/compilers/native/build'

// CI can supply the trusted, prebuilt SDK example and run without a C++ toolchain.
const prebuilt = process.env.YCIDE_TEST_SDK_PACKAGE
const windows = process.platform === 'win32' && process.arch === 'x64' && (!!prebuilt || existsSync('compiler/zig/zig.exe'))
const root = mkdtempSync(join(tmpdir(), 'yc-sdk-test-'))
const installed = join(root, 'libraries')
const pkg = join(installed, 'democalc')
const manifest = join(pkg, 'democalc.commands.ycmd.json')
const dll = join(pkg, 'yc-democalc-v1.dll')
const template = () => JSON.parse(readFileSync('sdk/native/example/manifest.json', 'utf8'))
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
let binary: Buffer

beforeAll(() => {
  if (!windows) return
  if (prebuilt) {
    const demo = readSdkPackage(prebuilt)
    expect(demo.id).toBe('democalc')
    expect(demo.targets.x86).toBeDefined()
    expect(demo.targets.x64).toBeDefined()
    binary = demo.targets.x64!
    return
  }
  const path = join(root, 'demo.dll')
  const result = spawnSync('compiler/zig/zig.exe', ['c++', '-std=c++17', '-target', 'x86_64-windows-gnu',
    '-shared', '-O1', '-s', 'sdk/native/example/demo.cpp', '-luser32', '-o', path], { encoding: 'utf8', windowsHide: true })
  expect(result.status, result.stderr).toBe(0)
  binary = readFileSync(path)
}, 120000)
beforeEach(() => {
  setRuntimeEnv({ appPath: root, userDataPath: root, isPackaged: false, appVersion: 'test' })
  mkdirSync(pkg, { recursive: true })
  const doc = template()
  if (binary) {
    writeFileSync(dll, binary)
    doc.implementations.windows.sha256 = digest(binary)
  }
  writeFileSync(manifest, JSON.stringify(doc))
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(installed, { recursive: true, force: true, maxRetries: 5 })
})
afterAll(() => {
  setRuntimeEnv({ appPath: resolve('.'), userDataPath: root, isPackaged: false, appVersion: 'test' })
  libraryManager.scan()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

it('旧版、错误 ABI 和缺失清单在扫描、手动、全选和批量加载均被拒绝', async () => {
  const doc = template()
  doc.loadByDefault = true
  doc.nativeAbi = 2
  writeFileSync(manifest, JSON.stringify(doc))
  mkdirSync(join(installed, 'empty'))
  libraryManager.scanAndAutoLoad()
  expect(libraryManager.load('democalc')).toMatchObject({ success: false, error: expect.stringContaining('nativeAbi') })
  expect(libraryManager.load('empty').error).toContain('缺少')
  expect(libraryManager.loadAll()).toBe(0)
  expect(libraryManager.applySelection(['democalc']).failed).toHaveLength(1)
  expect(libraryManager.getAllCommands()).toHaveLength(0)
  expect(libraryManager.getNativeLibraries()).toHaveLength(0)
  expect(libraryManager.getLibInfo('democalc')).toBeNull()
  expect((await libraryManager.getStoreCards()).find(c => c.id === 'democalc')?.lastError).toContain('nativeAbi')
})

it('不把改名的旧 DLL 当作标准 ABI 库', () => {
  const doc = template()
  const data = readFileSync('resources/native/yc-regex-v1.dll')
  doc.implementations.windows.sha256 = digest(data)
  writeFileSync(manifest, JSON.stringify(doc))
  writeFileSync(dll, data)
  expect(() => readSdkPackage(pkg)).toThrow('yc_abi_v1')
  const wrong = Buffer.from(data)
  wrong.writeUInt16LE(0x14c, wrong.readUInt32LE(60) + 4)
  doc.implementations.windows.sha256 = digest(wrong)
  writeFileSync(manifest, JSON.stringify(doc))
  writeFileSync(dll, wrong)
  expect(() => readSdkPackage(pkg)).toThrow('x64')
})

it.skipIf(!windows)('同一份 SDK 清单按目标选择校验过的 PE32 或 PE32+ 实现', () => {
  const entry = 'yc-democalc-v1-x86.dll'
  const path = join(root,'demo32.dll')
  if (!prebuilt) {
    const result = spawnSync('compiler/zig/zig.exe',['c++','-std=c++17','-target','x86-windows-gnu',
      '-shared','-O1','-s','sdk/native/example/demo.cpp','-luser32','-o',path],{encoding:'utf8',windowsHide:true})
    expect(result.status,result.stderr).toBe(0)
  }
  const data = prebuilt ? readSdkPackage(prebuilt).targets.x86! : readFileSync(path)
  const doc = template()
  doc.implementations.windows.sha256 = digest(binary)
  doc.implementations.windows.x86 = { entry, sha256:digest(data) }
  writeFileSync(join(pkg,entry),data)
  writeFileSync(manifest,JSON.stringify(doc))
  const projectDir = join(root,'dual')
  copyTreeSync('sdk/native/example',projectDir,{recursive:true})
  for(const arch of ['x86','x64']){
    const built = buildNativeProject({projectDir,arch,sdkLibraries:[{directory:pkg}]})
    expect(built.error).toBeUndefined()
    const child=spawnSync(built.outputFile,[],{encoding:'utf8',windowsHide:true,timeout:5000})
    expect(child.status).toBe(0)
    expect(child.stdout).toContain('42  42  你好，世界')
  }
  writeFileSync(join(pkg,entry),binary)
  expect(()=>readSdkPackage(pkg)).toThrow('SHA-256')
},120000)

it.skipIf(!windows)('用户目录中全新的库直接参与原生构建，卸载后编译器不残留绑定', () => {
  libraryManager.scan()
  expect(libraryManager.load('democalc')).toMatchObject({ success: true })
  expect(libraryManager.getAllCommands('windows').map(c => c.name)).toContain('示例相加')
  expect(libraryManager.getAllDataTypes('windows').some(t => t.name === '示例计数器')).toBe(true)
  const projectDir = join(root, 'program')
  copyTreeSync('sdk/native/example', projectDir, { recursive: true })
  const sdkLibraries = libraryManager.getNativeLibraries()
  const result = buildNativeProject({ projectDir, sdkLibraries })
  expect(result.error).toBeUndefined()
  const run = spawnSync(result.outputFile, [], { cwd: projectDir, windowsHide: true, timeout: 5000, encoding: 'utf8' })
  expect(run.status).toBe(0)
  expect(run.stdout).toContain('42  42  你好，世界')
  expect(run.stdout).toContain('真  写回成功')
  libraryManager.unload('democalc')
  expect(buildNativeProject({ projectDir, sdkLibraries: libraryManager.getNativeLibraries(), checkOnly: true }).success).toBe(false)
  writeFileSync(dll, Buffer.concat([binary, Buffer.from([0])]))
  expect(buildNativeProject({ projectDir, sdkLibraries, checkOnly: true }).error).toContain('SHA-256')
  expect(libraryManager.load('democalc').success).toBe(false)
})

it.skipIf(!windows)('第三方控件注册、读取设计器属性并派发被单击事件', () => {
  libraryManager.scan()
  expect(libraryManager.load('democalc').success).toBe(true)
  expect(libraryManager.getAllWindowUnits('windows').some(u => u.name === '示例按钮')).toBe(true)
  const projectDir = join(root, 'window')
  copyTreeSync('sdk/native/window', projectDir, { recursive: true })
  for (const arch of prebuilt ? ['x86','x64'] : ['x64']) {
    const sdkLibraries = prebuilt ? [{ directory: prebuilt }] : libraryManager.getNativeLibraries()
    const result = buildNativeProject({ projectDir, arch, sdkLibraries })
    expect(result.error).toBeUndefined()
    const child = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File',
      resolve('scripts/native/check-window.ps1'), result.outputFile, '1', 'native-sdk'],
      { cwd: projectDir, encoding: 'utf8', windowsHide: true, timeout: 15000 })
    expect(child.status, child.stderr).toBe(0)
  }
}, 40000)

it.skipIf(!windows)('重复操作号和错误参数类型不得进入注册表', () => {
  const doc = JSON.parse(readFileSync(manifest, 'utf8'))
  doc.commands[1].nativeOp = 1
  writeFileSync(manifest, JSON.stringify(doc))
  expect(() => readSdkPackage(pkg)).toThrow('重复')
  doc.commands[1].nativeOp = 2
  doc.commands[0].params[0].type = '不存在的类型'
  writeFileSync(manifest, JSON.stringify(doc))
  expect(() => readSdkPackage(pkg)).toThrow('参数')
})

it.skipIf(!windows)('合规 ZIP 可覆盖安装，自动加载再次核验 DLL', async () => {
  const doc = JSON.parse(readFileSync(manifest, 'utf8'))
  doc.loadByDefault = true
  const zip = new AdmZip()
  zip.addFile('democalc.commands.ycmd.json', Buffer.from(JSON.stringify(doc)))
  zip.addFile('yc-democalc-v1.dll', binary)
  const data = zip.toBuffer()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(data))))
  const install = libraryManager as unknown as { installPackage(entry: object): Promise<{ok: boolean; error?: string}> }
  const result = await install.installPackage({ id: 'democalc', packageUrl: 'https://example.invalid/test.zip', packageSha256: digest(data) })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
  expect(libraryManager.load('democalc').success).toBe(true)
  writeFileSync(dll, Buffer.from('invalid'))
  libraryManager.scanAndAutoLoad()
  expect(libraryManager.getNativeLibraries()).toEqual([])
  expect(libraryManager.getLoadErrors().join()).toContain('SHA-256')
})

it.skipIf(!windows)('不合规的 ZIP 更新在替换旧库之前失败', async () => {
  const zip = new AdmZip()
  zip.addFile('democalc.commands.ycmd.json', Buffer.from('{}'))
  const data = zip.toBuffer()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(data))))
  const install = libraryManager as unknown as { installPackage(entry: object): Promise<{ok: boolean; error?: string}> }
  const result = await install.installPackage({ id: 'democalc', packageUrl: 'https://example.invalid/test.zip', packageSha256: digest(data) })
  expect(result.ok).toBe(false)
  expect(result.error).toContain('nativeAbi')
  expect(readSdkPackage(pkg).id).toBe('democalc')
})
