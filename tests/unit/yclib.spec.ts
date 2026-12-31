import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { decodeLibrary, encodeLibrary, readLibraryFile } from '../../sdk/native/yclib.mjs'
import { libraryManager } from '../../src/main/libraryManager'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { readSdkPackage } from '../../src/main/nativeSdk'
import { buildNativeProject } from '../../src/main/compilers/native/build'

let root: string
let archive: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(),'yc-library-'))
  setRuntimeEnv({appPath:root,userDataPath:root,isPackaged:false,appVersion:'test'})
  const pack = spawnSync(process.execPath, ['sdk/native/pack.mjs','sdk/native/source/manifest.json','sdk/native/source/srcmath.eyc',root], {encoding:'utf8',windowsHide:true})
  expect(pack.status,pack.stderr).toBe(0)
  archive = join(root,'srcmath.yclib')
  libraryManager.scan()
})
afterEach(() => {
  vi.unstubAllGlobals()
  setRuntimeEnv({appPath:resolve('.'),userDataPath:root,isPackaged:false,appVersion:'test'})
  rmSync(root,{recursive:true,force:true,maxRetries:5})
  libraryManager.scan()
})

it('本地源码包参与补全，直接引用和安装后引用均能双架构普通编译', async () => {
  expect(await libraryManager.installLocal(archive)).toMatchObject({ok:true,library:{id:'srcmath'}})
  expect(libraryManager.load('srcmath')).toMatchObject({success:true})
  expect(libraryManager.getAllCommands('windows').some(c=>c.name==='源码相加')).toBe(true)
  const installed = libraryManager.getNativeLibraries()
  expect(installed).toHaveLength(1)
  for (const file of ['示例.eyc','示例.epp']) copyFileSync(join('sdk/native/source',file),join(root,file))
  const pasted = readFileSync(join(root,'示例.eyc'),'utf8').replace(/^\.支持库\s+srcmath\s*$/m,'')
  expect(pasted).not.toContain('.支持库 srcmath')
  const buildPasted = () => buildNativeProject({projectDir:root,checkOnly:true,...libraryManager.getNativeBuildLibraries()},
    new Map([['示例.eyc',pasted]]))
  expect(buildPasted().error).toBeUndefined()
  for (const sdkLibraries of [installed, [{directory:archive}]]) for (const arch of ['x86','x64']) {
    const built = buildNativeProject({projectDir:root,mode:'compile',arch,sdkLibraries})
    expect(built.error).toBeUndefined()
    const pe = readFileSync(built.outputFile)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    expect(readdirSync(join(built.outputFile,'..'))).not.toContain('yc-srcmath-v1.dll')
    if (process.platform==='win32' && process.arch==='x64') {
      const run=spawnSync(built.outputFile,[],{encoding:'utf8',timeout:5000,windowsHide:true})
      expect(run.status).toBe(0)
      expect(run.stdout).toBe('42')
    }
  }
  libraryManager.unload('srcmath')
  expect(buildPasted().success).toBe(false)
  expect(libraryManager.getNativeLibraries()).toHaveLength(0)
  expect(libraryManager.getAllCommands('windows').some(c=>c.name==='源码相加')).toBe(false)
})

it('在线包与本地包共同校验，拒绝损坏或接口不匹配的更新并保留原库',async()=>{
  const data=readFileSync(archive)
  const sha=createHash('sha256').update(data).digest('hex')
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(new Uint8Array(data))))
  const remote=libraryManager as unknown as { installPackage(entry:object):Promise<{ok:boolean}> }
  expect(await remote.installPackage({id:'srcmath',packageFileName:'srcmath.yclib',packageSha256:sha,packageUrl:'https://example.invalid/srcmath.yclib'})).toMatchObject({ok:true})
  const installed=join(root,'libraries','srcmath')
  const original=readSdkPackage(installed)
  const {files}=readLibraryFile(archive)
  data[data.length-1]^=1
  writeFileSync(archive,data)
  expect(await libraryManager.installLocal(archive)).toMatchObject({ok:false,error:expect.stringContaining('校验失败')})
  const name='srcmath.commands.ycmd.json'
  const manifest=JSON.parse(files.get(name)!.toString())
  manifest.commands[0].params[0].type='文本型'
  files.set(name,Buffer.from(JSON.stringify(manifest)))
  writeFileSync(archive,encodeLibrary(files))
  expect(await libraryManager.installLocal(archive)).toMatchObject({ok:false,error:expect.stringContaining('签名')})
  expect(readSdkPackage(installed).fingerprint).toBe(original.fingerprint)
})

it('归档拒绝目录、大小写冲突、额外载荷、截断和未声明文件',()=>{
  const {files}=readLibraryFile(archive)
  const data=readFileSync(archive)
  for (const name of ['../bad.dll','bad:stream.dll','nul.dll','SRCMATH.eyc']) {
    expect(()=>encodeLibrary(new Map([...files,[name,Buffer.from('x')]]))).toThrow()
  }
  expect(()=>decodeLibrary(data.subarray(0,-1))).toThrow()
  expect(()=>decodeLibrary(Buffer.concat([data,Buffer.from([0])]))).toThrow()
  files.set('extra.dll',Buffer.from('x'))
  writeFileSync(archive,encodeLibrary(files))
  expect(()=>readSdkPackage(archive)).toThrow('只允许')
})
