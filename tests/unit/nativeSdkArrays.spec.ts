import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { encodeLibrary } from '../../sdk/native/yclib.mjs'
import { readSdkPackage, validateSdkPackage } from '../../src/main/nativeSdk'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const canBuild = process.platform === 'win32' && process.arch === 'x64' && existsSync('compiler/zig/zig.exe')
const root = mkdtempSync(join(tmpdir(), 'yc-sdk-arrays-'))
const archive = join(root, 'widearrays.yclib')
const types = ['长整数型', '双精度小数型', '日期时间型']
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const parameters = (type: string) => [
  { name: '输入', type, isArray: true },
  { name: '写回', type, isArray: true, isVariable: true, optional: true },
  { name: '增量', type, optional: true },
]
const commands = types.map((type, i) => ({
  commandId: 'widearrays.Transform' + i, displayName: type + '变换', nativeOp: i + 1,
  returnType: type + '数组', params: parameters(type),
}))
const source = (body: string) => '.版本 2\n.支持库 widearrays\n.程序集 程序\n.子程序 _启动子程序, 整数型\n' + body

beforeAll(() => {
  if (!canBuild) return
  const files = new Map<string, Buffer>()
  for (const arch of ['x64', 'x86']) {
    const name = arch === 'x64' ? 'yc-widearrays-v1.dll' : 'yc-widearrays-v1-x86.dll'
    const output = join(root, name)
    const compile = spawnSync('compiler/zig/zig.exe', ['c++', '-std=c++17', '-target',
      arch === 'x64' ? 'x86_64-windows-gnu' : 'x86-windows-gnu', '-shared', '-O1', '-s',
      '-I', resolve('sdk/native'), 'tests/fixtures/native-sdk-arrays/library.cpp', '-o', output],
    { encoding: 'utf8', windowsHide: true, timeout: 120000 })
    expect(compile.status, compile.stderr).toBe(0)
    files.set(name, readFileSync(output))
  }
  files.set('widearrays.commands.ycmd.json', Buffer.from(JSON.stringify({
    contractVersion: '1.0', nativeAbi: 1, target: 'windows-x64', library: 'widearrays',
    libraryDisplayName: '宽数值数组测试', libraryVersion: '1.0.0',
    implementations: { windows: { language: 'yc-abi-v1', entry: 'yc-widearrays-v1.dll',
      sha256: sha(files.get('yc-widearrays-v1.dll')!),
      x86: { entry: 'yc-widearrays-v1-x86.dll', sha256: sha(files.get('yc-widearrays-v1-x86.dll')!) } } },
    dataTypes: [{ name: '数组处理器', constructorOp: 4 }],
    commands: [...commands, { commandId: 'widearrays.Member', displayName: '变换', nativeOp: 5,
      ownerTypeName: '数组处理器', returnType: '长整数型数组', params: parameters('长整数型') },
    { commandId: 'widearrays.Sum', displayName: '长整数求和', nativeOp: 6, returnType: '长整数型',
      params: [{ name: '输入', type: '长整数型', isArray: true }] },
    { commandId: 'widearrays.SelfTest', displayName: 'SDK数组自检', nativeOp: 7, returnType: '整数型', params: [] }],
  })))
  writeFileSync(archive, encodeLibrary(files))
}, 240000)

afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))

function build(body: string, arch: string, checkOnly = false, complete = false) {
  const projectDir = join(root, arch)
  mkdirSync(projectDir, { recursive: true })
  writeFileSync(join(projectDir, '数组.epp'), 'OutputType=Console\nPlatform=windows\nFile=EYC|程序.eyc|1\n')
  return buildNativeProject({ projectDir, arch, checkOnly, sdkLibraries: [{ directory: archive }] },
    new Map([['程序.eyc', complete ? body : source(body)]]))
}

it.each(types)('源码 SDK 允许 %s 数组参数，仍校验参考与数组标志', type => {
  const text = Buffer.from('.版本 2\n.程序集 库\n.子程序 数组长度, 整数型, 公开\n.参数 值, ' +
    type + ', 参考 数组\n返回 (取数组成员数 (值))')
  const manifest = { contractVersion: '1.0', nativeAbi: 1, target: 'windows', library: 'widearrays',
    libraryDisplayName: '数组源码库', libraryVersion: '1.0.0',
    implementations: { windows: { language: 'yc-source-v1', entry: 'widearrays.eyc', sha256: sha(text) } },
    commands: [{ commandId: 'widearrays.Size', displayName: '数组长度', nativeOp: 1, returnType: '整数型',
      params: [{ name: '值', type, isArray: true, isVariable: true }] }] }
  const files = () => new Map([['widearrays.eyc', text],
    ['widearrays.commands.ycmd.json', Buffer.from(JSON.stringify(manifest))]])
  expect(validateSdkPackage('widearrays', files()).adapter.methods[0].params).toEqual([[type, 0, 1, 1]])
  manifest.commands[0].params[0].isArray = false
  expect(() => validateSdkPackage('widearrays', files())).toThrow('签名')
})

it.skipIf(!canBuild)('双架构 yclib 清单保留三种宽数值数组签名', () => {
  const pkg = readSdkPackage(archive)
  expect(Object.keys(pkg.targets).sort()).toEqual(['x64', 'x86'])
  expect(pkg.adapter.methods.slice(0, 3).map(m => [m.ret, m.array, m.params])).toEqual(
    types.map(type => [type, true, [[type, 0, 0, 1], [type, 1, 1, 1], [type, 1, 0, 0]]]))
})

it.skipIf(!canBuild).each(['x86', 'x64'])('%s 宽数值数组读入、写回、返回和释放', arch => {
  const body = readFileSync('tests/fixtures/native-sdk-arrays/程序.eyc', 'utf8')
  const result = build(body, arch, false, true)
  expect(result.error, arch).toBeUndefined()
  const child = spawnSync(result.outputFile, [], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
  expect(child.error, arch).toBeUndefined()
  expect(child.status, arch + ': ' + child.stdout + child.stderr).toBe(0)
})

it.skipIf(!canBuild).each([
  ['输出 ＝ 长整数型变换 (错误)', '长整数型'],
  ['输出 ＝ 长整数型变换 (输入, 定长)', '动态数组'],
  ['定长 ＝ 长整数型变换 (输入)', '动态数组'],
  ['错误 ＝ 长整数型变换 (输入)', '动态数组'],
])('拒绝宽数值数组类型或可写目标误用：%s', (statement, error) => {
  const result = build(['.局部变量 输入, 长整数型, , "0"', '.局部变量 输出, 长整数型, , "0"',
    '.局部变量 定长, 长整数型, , "2"', '.局部变量 错误, 双精度小数型, , "0"', statement].join('\n'), 'x64', true)
  expect(result.success).toBe(false)
  expect(result.error).toContain(error)
})
