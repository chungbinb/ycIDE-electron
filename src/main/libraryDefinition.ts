import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, relative, isAbsolute } from 'node:path'
import type { LibraryInfo } from './libraryManager'
import evidence from '../shared/libraryEvidence.json'

const digest=(b:Buffer)=>createHash('sha256').update(b.toString('utf8').replace(/\r\n/g,'\n')).digest('hex')

async function inside(path:string,base:string) {
  const actual=await realpath(path)
  const rel=relative(base,actual)
  if (isAbsolute(rel) || rel.startsWith('..')) throw Error('源码路径超出支持库范围')
  return actual
}

// 仅查看器请求时检查本库，常规补全与编译路径不读这些文件。库样例不改变单条命令的状态。
export async function librarySamples(folder:string,info:Pick<LibraryInfo,'fileName'|'version'>,ideVersion:string) {
  if (ideVersion!==evidence.ide) return
  const sample=evidence.samples.find(s=>s.id===info.fileName && s.version===info.version)
  if (!sample?.inputs.length || !sample.modes.x86.length || !sample.modes.x64.length) return
  const root=await realpath(folder)
  for (const input of sample.inputs) {
    const file=await inside(resolve(root,input.path),root)
    if (digest(await readFile(file))!==input.sha256) return
  }
  return sample.modes
}

// 只接受已扫描的库及命令标识。路径来自清单，并限定在该支持库的源码目录。
export async function libraryDefinition(folder:string, info:LibraryInfo, commandId:string, platform:string, ideVersion:string) {
  const cmd=info.commands.find(c=>c.englishName===commandId)
  if (!cmd || cmd.interfaceOnly || !cmd.manifestPath || !/^[a-zA-Z_]\w*$/.test(cmd.nativeSymbol || '')) return null
  const root=await realpath(folder)
  const manifest=await inside(cmd.manifestPath,root)
  const bytes=await readFile(manifest)
  const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
  const item=data.commands?.find((c:{commandId:string})=>c.commandId===commandId)
  const entry=item?.implementations?.[platform]?.entry || data.implementations?.[platform]?.entry
  if (!item || typeof entry!=='string' || !/\.(cpp|cc|c|mm|m|zig|rs)$/i.test(entry)) return null
  const impl=await inside(resolve(root,'impl'),root)
  const actual=await inside(resolve(root,entry),impl)
  const code=await readFile(actual)
  const group=platform===evidence.platform && ideVersion===evidence.ide &&
    info.fileName==='krnln' && info.version===evidence.library &&
    evidence.groups.find(g=>g.commands.some(c=>c.commandId===commandId && c.name===cmd.name &&
      c.owner===(cmd.ownerTypeName || '')))
  const fixture=group && digest(bytes)===evidence.manifest && digest(code)===evidence.implementation
    ? group.id : undefined
  const verified=!!fixture
  const lines=code.toString('utf8').split(/\r?\n/)
  const fn=new RegExp('^(?!\\s*(?://|/\\*|#|return\\b))[^;{}=]*\\b'+cmd.nativeSymbol+'\\s*\\([^;]*$')
  const first=lines.findIndex(line=>fn.test(line) || (line.includes(cmd.nativeSymbol+'(') && line.startsWith('extern "C"') && line.includes('{')))
  if (first<0) return {verified,fixture}
  let end=first+1
  while(end<lines.length && end-first<120 && !/^\}/.test(lines[end-1]) && !/\}\s*$/.test(lines[first])) end++
  return {verified,fixture,source:{file:relative(root,actual).replace(/\\/g,'/'),line:first+1,text:lines.slice(first,end).join('\n')}}
}
