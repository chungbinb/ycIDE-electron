import { test,expect } from 'vitest'
import { writeFile,mkdtemp,mkdir,rm,copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { libraryDefinition,librarySamples } from '../../src/main/libraryDefinition'
import evidence from '../../src/shared/libraryEvidence.json'

const digest=(path:string)=>createHash('sha256').update(readFileSync(path,'utf8').replace(/\r\n/g,'\n')).digest('hex')

test('每组证据均绑定实际样例、预期输出和双架构六个运行结果',()=>{
  expect(evidence.ide).toBe(JSON.parse(readFileSync('package.json','utf8')).version)
  const seen=new Set<string>()
  for (const group of evidence.groups) {
    const input=group.sources.find(s=>s.path.endsWith('测试.eyc'))!.path
    for (const source of group.sources) expect(digest(source.path)).toBe(source.sha256)
    const code=readFileSync(input,'utf8')
    for(const {commandId,name,owner} of group.commands) {
      expect(seen.has(commandId)).toBe(false)
      seen.add(commandId)
      expect(code).toContain((owner?'.':'')+name+' (')
      if (owner) expect(code).toContain(', '+owner)
    }
    expect(readFileSync(join(input,'..','expected.txt'),'utf8').trim().split(/\r?\n/)).toEqual(group.expected)
    expect(group.report).toHaveLength(6)
    for (const arch of ['x86','x64']) for (const backend of ['native','llvm','zig']) {
      expect(group.report.find(r=>r.arch===arch&&r.backend===backend)).toMatchObject({status:'通过',diff:[],actual:group.expected})
    }
  }
  expect(seen.size).toBe(12)
})

test('同名命令、不同所有者、不同支持库或 IDE 版本不能沿用实测',async()=>{
  const folder='lib/krnln'
  const manifestPath=join(folder,'krnln.commands.ycmd.json')
  const cmd={name:'填充矩形',ownerTypeName:'画板',englishName:'krnln.Core291_FillRect',nativeSymbol:'krnln_Core291_FillRect',manifestPath}
  const info={commands:[cmd],fileName:'krnln',version:evidence.library} as any
  const lookup=(version:string=evidence.ide)=>libraryDefinition(folder,info,cmd.englishName,'windows',version)
  expect(await lookup()).toMatchObject({verified:true,fixture:'canvas'})
  expect(await lookup('0.0.0')).toMatchObject({verified:false})
  info.version='旧版本'
  expect(await lookup()).toMatchObject({verified:false})
  info.version=evidence.library
  cmd.ownerTypeName='打印机'
  expect(await lookup()).toMatchObject({verified:false})
  cmd.ownerTypeName=''
  cmd.englishName='krnln.FillRect'
  expect(await lookup()).toMatchObject({verified:false})
})

test('闭源接口不读实现，修改版本不能沿用实测，拒绝越界文件',async()=>{
  const root=await mkdtemp(join(tmpdir(),'查看源码-'))
  try {
    const manifestPath=join(root,'manifest.json')
    const cmd={name:'取文本中间',englishName:'mid',nativeSymbol:'krnln_mid',manifestPath,interfaceOnly:true}
    const info={commands:[cmd],fileName:'krnln'} as any
    const lookup=()=>libraryDefinition(root,info,'mid','windows',evidence.ide)
    expect(await lookup()).toBeNull()
    cmd.interfaceOnly=false
    const manifest=(entry:string)=>writeFile(manifestPath,JSON.stringify({commands:[{commandId:'mid'}],implementations:{windows:{entry}}}))
    await mkdir(join(root,'impl'))
    await writeFile(join(root,'impl','windows.cpp'),'\nextern "C" int krnln_mid() { return 1; }')
    await manifest('impl/windows.cpp')
    expect(await lookup()).toMatchObject({verified:false,source:{line:2,file:'impl/windows.cpp'}})
    await writeFile(join(root,'other.cpp'),'')
    await manifest('impl/../other.cpp')
    await expect(lookup()).rejects.toThrow('超出支持库范围')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('库样例与命令证据分开，变更版本或实现后不再显示样例通过',async()=>{
  const id='exmlparser'
  const sample=evidence.samples.find(s=>s.id===id)!
  const info={fileName:id,version:sample.version}
  const folder=await mkdtemp(join(tmpdir(),'库样例-'))
  try {
    for (const {path} of sample.inputs) {
      await mkdir(dirname(join(folder,path)),{recursive:true})
      await copyFile(join('lib',id,path),join(folder,path))
    }
    const modes=['ordinary','static','zig']
    expect(await librarySamples(folder,info,evidence.ide)).toEqual({x86:modes,x64:modes})
    expect(await librarySamples(folder,info,'0.0.0')).toBeUndefined()
    expect(await librarySamples(folder,{...info,version:'changed'},evidence.ide)).toBeUndefined()
    expect(evidence.groups.flatMap(g=>g.commands).some(c=>c.commandId.startsWith(id+'.'))).toBe(false)
    await writeFile(join(folder,'impl/windows.cpp'),'// edited')
    expect(await librarySamples(folder,info,evidence.ide)).toBeUndefined()
  } finally { await rm(folder,{recursive:true,force:true,maxRetries:4}) }
})
