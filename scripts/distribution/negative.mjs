import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { auditLibrary } from './metadata.mjs'
import { readLibraryFile, encodeLibrary } from '../../sdk/native/yclib.mjs'
import { selectLocalPackage } from './desktop.mjs'
import { compareFiles, inventory, save, sha256 } from './archive.mjs'
import { json } from './build.mjs'
import { auditBinary } from './runtime.mjs'

// 只构造一次性副本，损坏的内容永远不传给加载器。模拟缺少系统 DLL 时不触碰系统目录。
export function runFaults(folder, work, contract) {
  const scratch = join(work,'faults')
  mkdirSync(scratch)
  const records = []
  function copy(src, dest=src) {
    const out = join(scratch,dest)
    mkdirSync(dirname(out),{recursive:true})
    copyFileSync(join(folder,src),out)
  }
  function expect(name,code,path,check,reason) {
    const issues=[]
    check((code,path,detail)=>issues.push({code,path,detail}))
    const detected=issues.find(i=>i.code===code && i.path===path && (!reason || i.detail.includes(reason)))
    if (!detected) throw Error(name+' 未准确定位 '+path+' '+JSON.stringify(issues))
    records.push({ name,...detected })
  }
  for (const arch of ['x86','x64']) {
    const target=contract.runtime[arch]
    const other=contract.runtime[arch==='x86'?'x64':'x86']
    const dll=target.binaries.find(f=>f.path.endsWith('/yc-krnln-v1.dll'))
    const lib=target.archives.find(f=>f.path.endsWith('/yc-krnln.lib.gz'))
    const ogre=target.binaries.find(f=>f.path.endsWith('/yc-ogrelib-v1.dll'))
    const check=issue=>auditBinary(scratch,dll,issue)
    expect(arch+' 缺少核心 DLL','missing',dll.path,check)
    copy(other.prefix+basename(dll.path),dll.path)
    expect(arch+' 动态库混装','arch',dll.path,check)
    copy(other.prefix+basename(lib.path),lib.path)
    expect(arch+' 静态库混装','arch',lib.path,issue=>auditBinary(scratch,lib,issue))
    copy(target.prefix+'yc-debug-v1.dll',dll.path)
    expect(arch+' 同位数错误导出','export',dll.path,check,'yc_invoke')
    expect(arch+' 同位数摘要错误','digest',dll.path,check)
    expect(arch+' 模拟缺少 DirectX 依赖','dependency',ogre.path,
      issue=>auditBinary(folder,ogre,issue,p=>basename(p).toLowerCase()!=='d3dx9_43.dll' && existsSync(p)),'d3dx9_43')
  }

  const dir='lib/krnln/'
  const manifest=dir+'krnln.commands.ycmd.json'
  for (const name of ['plugin.json','krnln.library.json','krnln.commands.ycmd.json','krnln.constants.json','window-units.json']) copy(dir+name)
  const checkLib=issue=>auditLibrary(scratch,'krnln',issue)
  expect('缺少 Windows 实现','missing',dir+'impl/windows.cpp',checkLib)
  copy(dir+'impl/windows.cpp')
  const reference=inventory(scratch)
  const api=json(join(scratch,manifest))
  api.commands.push(api.commands[0])
  save(join(scratch,manifest),api)
  expect('重复命令 ID','metadata',manifest,checkLib,'重复命令')
  writeFileSync(join(scratch,'extra.txt'),'extra')
  const actual=inventory(scratch)
  expect('清单内容改变','digest',manifest,issue=>compareFiles(reference,actual,issue))
  expect('额外发行文件','unexpected','extra.txt',issue=>compareFiles(reference,actual,issue))
  return records
}

// 在实际安装入口提交一次性错误包。重算单个条目的登记摘要，确保架构和导出检查不会被摘要检查短路。
export async function sdkFaults({app,page},sdk,folder,work) {
  const {files}=readLibraryFile(sdk)
  const manifest='democalc.commands.ycmd.json'
  const records=[]
  for (const arch of ['x86','x64']) for (const code of ['missing','arch','export']) {
    const doc=JSON.parse(files.get(manifest).toString('utf8'))
    const win=doc.implementations.windows
    const current=arch==='x86' ? win.x86 : win
    const other=arch==='x86' ? win : win.x86
    const broken=new Map(files)
    if (code==='missing') broken.delete(current.entry)
    else {
      const bytes=code==='arch' ? files.get(other.entry) :
        readFileSync(join(folder,'resources/native',arch==='x86'?'x86':'','yc-debug-v1.dll'))
      broken.set(current.entry,bytes)
      current.sha256=sha256(bytes)
      broken.set(manifest,Buffer.from(JSON.stringify(doc)))
    }
    const file=join(work,'faults',arch+'-'+code+'.yclib')
    writeFileSync(file,encodeLibrary(broken))
    const result=await selectLocalPackage(app,page,file)
    const reason={missing:'缺少',arch:'Windows '+arch,export:'yc_abi_v1'}[code]
    if (result?.ok!==false || !result.error?.includes(current.entry) || !result.error.includes(reason)) {
      throw Error('SDK 安装诊断未定位 '+arch+' '+code+' '+current.entry+' '+JSON.stringify(result))
    }
    records.push({name:arch+' SDK 安装拒绝',code,path:'democalc.yclib/'+current.entry,detail:result.error})
  }
  const listed=await page.evaluate(()=>window.api.library.getList())
  if (listed.some(l=>l.name==='democalc')) throw Error('无效 SDK 包在安装后可见')
  return records
}