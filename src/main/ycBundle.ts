import { codeOnly } from '../shared/languageV3'
import { createHash } from 'node:crypto'
import type { ModuleInfo, ModuleSymbol } from '../shared/modules'
import { parseSourceVersion } from '../shared/languageVersion'
import { compileYec, readYec } from './yec'

const binary = Buffer.from([89,69,67,0,2])
const plain = Buffer.from('.模块版本 3\n')
const hash = (b:Buffer) => createHash('sha256').update(b).digest()
type Part = {file:string; size:number; dependency:boolean; binary?:boolean}
const max = 32*1024*1024

// Module indexing is by symbol, while private names are scoped per assembly.
// Qualify only declarations and direct calls, never member names or strings.
function scopedRoutines(text:string, unit:number) {
  const privateNames = new Map<string,string>()
  for (const match of text.matchAll(/^\.子程序\s+([^\n]+)/gm)) {
    const [name,,visibility] = match[1].split(/[,，]/).map(x=>x.trim())
    if(!visibility)privateNames.set(name,'_ycPrivate'+unit+'_'+privateNames.size)
  }
  if(!privateNames.size)return text
  return text.split('\n').map(line=>codeOnly(line,code=>code.replace(
    /(^\.子程序\s+|&)([\p{L}_][\p{L}\d_]*)|(?<![.\p{L}\d_。．])([\p{L}_][\p{L}\d_]*)(?=\s*[(（])/gu,
    (original,prefix,name,call)=>privateNames.has(name??call)?(prefix??'')+privateNames.get(name??call):original
  ))).join('\n')
}

export function writeBundle(sources:Map<string,string>, resources:Map<string,Buffer>, own:Set<string>,
  format:'ycm'|'yec', metadata:ModuleInfo['metadata'], dependencies:string[]) {
  const compiled = format==='yec'
  const parts:Part[]=[]
  const data:Buffer[]=[]
  function add(file:string, bytes:Buffer, key:string, binary=false) {
    parts.push({file,size:bytes.length,dependency:!own.has(key),binary})
    data.push(bytes)
  }
  for(const [file,source] of sources) {
    const text=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
    const ext=file.endsWith('.ecc.eyc')?'ecc':file.slice(file.lastIndexOf('.')+1)
    const name='单元'+parts.length+'.'+ext
    // Keep imported compiled code binary even in a source distribution.
    const embedded=!compiled&&!own.has(file)&&dependencies.some(d=>/\.yec$/i.test(d))
    if(compiled||embedded){
      const code=ext==='eyc'?scopedRoutines(text,parts.length):text
      const ir=compileYec('',code.split(/^(?=\.子程序\s)/m))
      add(name,compiled?ir:Buffer.from(ir.toString('base64')+'\n'),file,embedded)
    } else add(name,Buffer.from(text+'\n'),file)
  }
  for(const [name,bytes] of resources) {
    add('资源_'+name+'.bin',compiled?bytes:Buffer.from(bytes.toString('base64')+'\n'),'资源_'+name+'.bin')
  }
  const payload=Buffer.concat([Buffer.from(JSON.stringify({parts,metadata,dependencies})+'\n'),...data])
  const image=compiled?Buffer.concat([binary,hash(payload),payload]):Buffer.concat([plain,payload])
  if(image.length>max)throw Error('模块不能超过 32 MB')
  return image
}

function describe(info:ModuleInfo, file:string, text:string, showSource:boolean) {
  const parsed=parseSourceVersion(text)
  if(parsed.diagnostics.length) throw Error(parsed.diagnostics[0].message)
  if(!info.language || file.endsWith('.eyc'))info.language=parsed.version
  const cls=file.endsWith('.ecc')
  let owner='', current:ModuleSymbol|undefined
  const lines = text.split('\n')
  for(const [i,line] of lines.entries()){
    const match=/^\s*\.(\S+)\s+(.+)$/.exec(line)
    if(!match)continue
    const [,kind,tail]=match
    const [name,type='',flags='',doc='',comment='']=tail.split(/[,，]/).map(x=>x.trim())
    if(kind==='参数' || kind==='成员'){
      if(kind==='成员')current?.members?.push({name,type,description:comment})
      else current?.params.push({name,type:type||'整数型',optional:flags.includes('可空'),isVariable:/参考|传址/.test(flags),isArray:flags.includes('数组'),description:comment})
      continue
    }
    current=undefined
    let category=kind
    if(kind==='程序集' && cls){owner=name;category='类'}
    else if(kind==='子程序'){
      if(flags!=='公开'||name==='_启动子程序')continue
      if(cls)category='类方法'
    }else if(kind==='数据类型'){if(type!=='公开')continue}
    else if(['常量','长文本常量','全局变量'].includes(kind)){if(flags!=='公开')continue; if(kind==='长文本常量')category='常量'}
    else if(kind==='DLL命令'){if(comment!=='公开')continue}
    else continue
    current={name,category,description:kind==='DLL命令'?'':doc,ownerTypeName:category==='类方法'?owner:'',
      returnType:['子程序','DLL命令','全局变量'].includes(kind)?type:'',params:[],
      callable:kind==='子程序'||kind==='DLL命令',sourceAvailable:true}
    if(kind==='数据类型')current.members=[]
    if (showSource) {
      let end = i + 1
      if (kind === '子程序') {
        while (end < lines.length && !/^\s*\.(子程序|程序集|程序集变量|数据类型|DLL命令|常量|长文本常量|全局变量)\s/.test(lines[end])) end++
      } else if (kind === '数据类型' || kind === 'DLL命令') {
        while (end < lines.length && /^\s*\.(成员|参数)\s/.test(lines[end])) end++
      }
      current.publicSource = lines.slice(i,end).join('\n').trim()
    }
    info.symbols.push(current)
  }
}

export function readBundle(info:ModuleInfo,bytes:Buffer,compiled:boolean, preview=false) {
  const magic=compiled?binary:plain
  if(!bytes.subarray(0,magic.length).equals(magic))return
  const payload=bytes.subarray(magic.length+(compiled?32:0))
  if(compiled&&!hash(payload).equals(bytes.subarray(magic.length,magic.length+32)))throw Error('编译模块损坏')
  let offset=payload.indexOf(10)+1
  if(!offset || offset>2*1024*1024)throw Error('模块清单无效')
  const {metadata,dependencies,parts}=JSON.parse(payload.subarray(0,offset).toString())
  if(!Array.isArray(parts)||parts.length>4096 || !Array.isArray(dependencies)||dependencies.some(x=>typeof x!=='string')||
    !metadata||![metadata.name,metadata.author,metadata.version,metadata.description].every(x=>typeof x==='string'))throw Error('模块清单字段无效')
  info.metadata=metadata
  info.dependencies=dependencies
  const files:Record<string,string>=Object.create(null)
  const classes=new Set<string>()
  let size=0
  for(const {file,size:length,dependency,binary:embedded} of parts as Part[]){
    if(typeof file!=='string'||!/^(?:单元\d+\.(?:eyc|ecc|ecs|edt|ell|egv)|资源_[\p{L}\d_]+\.bin)$/u.test(file)||
       !Number.isSafeInteger(length)||length<0||offset+length>payload.length||file in files)throw Error('模块分段无效')
    const chunk=payload.subarray(offset,offset+length)
    offset+=length
    if(file.endsWith('.bin')){
      const data=compiled?chunk:Buffer.from(chunk.toString().trim(),'base64')
      files[file]=data.toString('hex')
      if(!dependency)info.symbols.push({name:file.slice(3,-4),category:'资源',resourceSize:data.length,description:'',params:[],ownerTypeName:'',returnType:'',callable:false})
      continue
    }
    const text=compiled||embedded?readYec(compiled?chunk:Buffer.from(chunk.toString(),'base64')).trimStart():new TextDecoder('utf8',{fatal:true}).decode(chunk)
    if((size+=text.length)>max)throw Error('模块展开过大')
    if(!dependency)describe(info,file,text,preview && !compiled && !embedded)
    if(file.endsWith('.ecc')){
      const name=/^\.程序集\s+([^,\n]+)/m.exec(text)?.[1].trim()
      if(!name)throw Error('类模块缺少类名')
      classes.add(name)
    }
    files[file.endsWith('.ecc')?file+'.eyc':file]=!compiled&&!embedded&&file.endsWith('.eyc')?scopedRoutines(text,offset):text
  }
  if(offset!==payload.length||!info.symbols.length)throw Error('模块缺少公开接口或存在多余数据')
  return {files,classes}
}
