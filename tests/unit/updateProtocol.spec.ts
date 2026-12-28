import { expect, test, vi } from 'vitest'
import * as fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { zstdCompressSync } from 'node:zlib'
import { changes, decodeRelease, newer, parseFiles, stageFile } from '../../src/main/updateProtocol'

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const raw = Buffer.from('新文件')
const packed = zstdCompressSync(raw)
const file = {
  path:'ycIDE.exe', size:raw.length, sha256:sha(raw), compressedSize:packed.length,
  compressedSha256:sha(packed), offset:5, objectSize:packed.length + 5, object:'objects/v1/' + sha('pack') + '.pack'
}
const temp = () => fs.mkdtempSync(join(tmpdir(),'ycide-test-'))
test('通道隔离、版本顺序和无效签名', () => {
  expect(newer('1.0.0-beta.10','1.0.0-beta.9')).toBe(true)
  expect(newer('1.0.0-beta.10','1.0.0')).toBe(false)
  expect(newer('1.0.0','1.0.1')).toBe(false)
  expect(newer('1.0.0','1.0.0')).toBe(false)
  expect(() => decodeRelease(Buffer.from('{"payload":"e30=","signature":"AAAA"}'),'stable')).toThrow(/签名/)
})
test('清单拒绝越界、保留路径及大小写重复', () => {
  const info = {schema:1,channel:'beta' as const,platform:'win-x64',version:'1.0.0-beta.1',manifest:'',notes:''}
  for (const path of ['../x','a\\b','compiler/a','YCIDE.EXE','x:stream','lib/con.txt']) {
    const data = Buffer.from(JSON.stringify({...info,compression:'zstd',files:[file,{...file,path:'resources/app.asar'},{...file,path}]}))
    expect(() => parseFiles(data,{...info,manifestSha256:sha(data)})).toThrow(/不安全/)
  }
})
test('只请求发生变化的字节范围，拒绝错误哈希和整包响应',async () => {
  const root = temp()
  try {
    fs.writeFileSync(join(root,file.path),Buffer.alloc(raw.length))
    expect(await changes(fs,root,[file])).toEqual([file])
    fs.writeFileSync(join(root,file.path),raw)
    expect(await changes(fs,root,[file])).toEqual([])
    const request = vi.fn(() => new Response(new Uint8Array(packed),{status:206,headers:{
      'Content-Range':'bytes 5-' + (file.objectSize - 1) + '/' + file.objectSize
    }}))
    vi.stubGlobal('fetch',request)
    const target = join(root,'stage')
    await stageFile(fs,file,target,()=>{})
    expect(fs.readFileSync(target)).toEqual(raw)
    expect(request).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({
      headers:expect.objectContaining({Range:'bytes=5-' + (file.objectSize - 1)})
    }))
    await expect(stageFile(fs,{...file,sha256:sha('bad')},target+'2',()=>{})).rejects.toThrow(/校验/)
    request.mockImplementationOnce(() => new Response('bad'))
    await expect(stageFile(fs,file,target+'3',()=>{})).rejects.toThrow(/HTTP 200/)
  } finally {
    vi.unstubAllGlobals()
    fs.rmSync(root,{recursive:true})
  }
})

test.skipIf(process.platform !== 'win32')('Windows 退出后安装，后续文件被占用时回滚',() => {
  for (const locked of [false,true]) {
    const root = temp()
    try {
      const dir = fs.mkdtempSync(join(root,'.ycide-update-'))
      const script = fs.readFileSync('src/main/applyUpdate.ps1','utf8').replace(/^ +\[void\]\[Windows\.Forms\.MessageBox\].+$/m,'')
      fs.writeFileSync(join(dir,'apply.ps1'),'\uFEFF'+script)
      fs.writeFileSync(join(dir,'confirmed'),'1')
      const paths = ['ycIDE.exe','新增/a.txt','app.asar']
      fs.writeFileSync(join(dir,'plan.json'),JSON.stringify(paths.map(path => ({path,sha256:sha(raw)}))))
      paths.forEach((_,i)=>fs.writeFileSync(join(dir,i+'.new'),raw))
      fs.writeFileSync(join(root,'ycIDE.exe'),'old')
      fs.writeFileSync(join(root,'app.asar'),'old')
      const lock = locked ? "$handle=[IO.File]::Open((Join-Path $pwd 'app.asar'),'Open','Read','None');" : ''
      const result = spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','RemoteSigned','-Command',
        lock + '& .\\' + dir.slice(root.length+1) + '\\apply.ps1 -ParentId 2147483647 -NoRestart; exit $LASTEXITCODE'],
      {cwd:root,encoding:'utf8'})
      const error = join(dir,'error.txt')
      expect(result.status,fs.existsSync(error) ? fs.readFileSync(error,'utf8') : result.stderr).toBe(locked ? 1 : 0)
      expect(fs.readFileSync(join(root,'ycIDE.exe'),'utf8')).toBe(locked ? 'old' : raw.toString())
      expect(fs.existsSync(join(root,paths[1]))).toBe(!locked)
      expect(fs.readFileSync(join(root,'app.asar'),'utf8')).toBe(locked ? 'old' : raw.toString())
      expect(fs.existsSync(dir)).toBe(locked)
    } finally { fs.rmSync(root,{recursive:true,force:true}) }
  }
},20000)
