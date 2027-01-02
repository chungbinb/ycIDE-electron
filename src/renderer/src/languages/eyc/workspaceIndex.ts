import { codeNames, indexDocument, type SourceDocument, type Occurrence } from './symbolIndex'
import { sourcePathKey, collectProjectCallables } from './projectCallables'
import type { ModuleInfo } from '../../../../shared/modules'
import type { LibWindowUnit } from '../../components/Editor/VisualDesigner'
import { findWindowControlUnit } from '../../../../shared/plugin/windowControls'

type Range = Pick<Occurrence,'line'|'start'|'end'> & {filePath:string}
export interface SymbolRecord {
  id:string
  name:string
  source:'工程'|'窗口'|'模块'|'支持库'
  kind:string
  filePath:string
  ownerType?:string
  scope:string
  type:string
  declaration?:Range
  editable:boolean
  exported:boolean
}
type WindowInfo = {name:string;path:string;source:string;controls:{name:string;type:string}[]}
type Token = Range & {owner?:string; call:boolean; constant:boolean; local?:string}
function identity(path:string,scope:string,kind:string,name:string) {
  return JSON.stringify([sourcePathKey(path),scope,kind,name])
}
export function memberOwner(prefix:string) {
  if (!/[.。．]\s*$/.test(prefix)) return
  return /([\p{L}_][\p{L}\p{N}_]*(?:\s*[.。．]\s*[\p{L}_][\p{L}\p{N}_]*)*)\s*[.。．]\s*$/u.exec(prefix.replace(/\[[^\[\]]*\]|【[^【】]*】/g,''))?.[1]
}
function scan(doc:SourceDocument) {
  const {filePath,text}=doc
  const lines=text.split('\n')
  const index=indexDocument(lines)
  const scopes=new Map<number,string>()
  const counts=new Map<string,number>()
  const isClass=/\.ecc$/i.test(filePath)
  let className=''
  const records:SymbolRecord[]=index.declarations.map(d=>{
    const {name,line,start,end,kind}=d
    const fields=lines[line].slice(end).split(/[,，]/).map(x=>x.trim())
    const scope=scopes.get(d.scope) || filePath
    const base=identity(filePath,scope,kind,name)
    const ordinal=counts.get(base) || 0
    counts.set(base,ordinal+1)
    const id=base+':'+ordinal
    if (['程序集','子程序','DLL命令'].includes(kind)) scopes.set(line,id)
    if (isClass && kind==='程序集') className=name
    const ownerType=className && kind==='子程序' ? className : undefined
    const exported = (isClass && kind==='程序集') || ['全局变量','DLL命令','常量','数据类型'].includes(kind) ||
      (kind==='子程序' && (isClass ? fields[2]==='公开' : ['公开','工程内'].includes(fields[2])))
    return {id,name,kind,filePath,scope,ownerType,source:'工程' as const,editable:true,exported,
      type:kind==='常量' || kind==='程序集' ? '' : fields[1] || '',declaration:{filePath,line,start,end}}
  })
  const ids=new Map(index.declarations.map((d,i)=>[d,records[i].id]))
  const tokens=new Map<string,Token[]>()
  let dataType=''
  lines.forEach((text,line)=>{
    const header=/^\s*\.数据类型\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(text)
    if (header) dataType=header[1]
    else if (/^\s*\.(程序集|子程序|DLL命令)\s/.test(text)) dataType=''
    const member=dataType && /^\s*\.成员\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(text)
    if (member) {
      const name=member[1],end=member[0].length
      const type=text.slice(end).split(/[,，]/)[1]?.trim() || ''
      records.push({id:identity(filePath,dataType,'成员',name)+':'+line,name,kind:'成员',type,
        filePath,scope:dataType,ownerType:dataType,source:'工程',editable:true,exported:true,
        declaration:{filePath,line,start:end-name.length,end}})
    }
    if (/^\s*\.(版本|程序集|子程序|局部变量|参数|程序集变量|全局变量|DLL命令|常量|数据类型|成员|支持库)\s/.test(text)) return
    for (const t of codeNames(text,line,true)) {
      const prefix=text.slice(0,t.start)
      const owner=memberOwner(prefix)
      const constant=/#\s*$/.test(prefix)
      if (!owner && /[.。．]\s*$/.test(prefix)) continue
      const defs=owner ? [] : index.resolve(t.name,line).filter(d=>!constant || d.kind==='常量')
      const hits=tokens.get(t.name) || []
      hits.push({filePath,line,start:t.start,end:t.end,owner,constant,
        call:/^\s*[(（]/.test(text.slice(t.end)) || /[&＆]\s*$/.test(prefix),
        local:defs.length===1 ? ids.get(defs[0]) : defs.length ? 'ambiguous' : undefined})
      tokens.set(t.name,hits)
    }
  })
  return {doc,lines,index,records,tokens,callables:collectProjectCallables(/\.(eyc|ecc)$/i.test(filePath) ? [doc] : [])}
}
type Indexed = ReturnType<typeof scan>
export function publicSymbols(info: ModuleInfo,source:'模块'|'支持库'):SymbolRecord[] {
  return info.symbols.map(s=>({
    name:s.name,id:identity(info.path,s.ownerTypeName,s.category,s.name),type:s.returnType,kind:s.category,
    filePath:info.path,scope:s.ownerTypeName||info.name,source,editable:false,exported:true,
  }))
}

export function commandSymbols(commands: Array<{name:string;libraryName?:string;libraryFileName?:string;ownerTypeName?:string;returnType?:string;category?:string}>):SymbolRecord[] {
  return commands.map(c=>{
    const filePath=c.libraryFileName||c.libraryName||''
    const name=c.name.replace(/^#/,'')
    const kind=c.category==='数据类型' ? '数据类型' : c.name.startsWith('#') || c.category?.includes('常量') ? '常量' : c.ownerTypeName ? '类方法' : '命令'
    const scope=c.ownerTypeName||filePath
    return {id:identity(filePath,scope,kind,name),filePath,scope,name,kind,type:c.returnType||'',editable:false,source:'支持库',exported:true}
  })
}

// 一次更新构造一个新视图，未变化的文件复用解析结果。旧工程及已删除文件不进入新视图。
export function workspaceIndex(sources:SourceDocument[], previous?:ReturnTypeOfIndex) {
  const documents=new Map<string,Indexed>()
  let parsed=0
  for (const doc of sources) {
    const key=sourcePathKey(doc.filePath)
    const prior=previous?.documents.get(key)
    if (prior && prior.doc.text===doc.text && prior.doc.filePath===doc.filePath) documents.set(key,prior)
    else { documents.set(key,scan(doc)); parsed++ }
  }
  const entries=[...documents.values()]
  const callables={subprograms:entries.flatMap(e=>e.callables.subprograms),classes:entries.flatMap(e=>e.callables.classes)}
  const symbols:SymbolRecord[]=entries.flatMap(e=>e.records)
  return {documents,parsed,callables,symbols}
}
type ReturnTypeOfIndex={documents:Map<string,Indexed>}
export type WorkspaceIndex=ReturnType<typeof workspaceIndex>

export function catalog(workspace:WorkspaceIndex,windows:WindowInfo[],units:LibWindowUnit[],external:SymbolRecord[]) {
  const events=new Map<string,Set<string>>()
  const components:SymbolRecord[]=[]
  for (const w of windows) {
    const names=new Set<string>()
    for (const c of [{name:w.name,type:'窗口'},...w.controls]) {
      components.push({id:identity(w.path,w.name,c.type,c.name),name:c.name,source:'窗口',kind:'窗口组件',
        filePath:w.path,scope:w.name,type:c.type,editable:true,exported:true})
      for(const e of findWindowControlUnit(units,c)?.events || []) names.add('_'+c.name.replace(/^_+/,'')+'_'+e.name)
    }
    events.set(w.source.toLowerCase(),names)
  }
  const records=new Map<string,SymbolRecord[]>()
  for (const entry of [...workspace.symbols,...components,...external]) {
    const key=entry.filePath.split(/[\\/]/).pop()!.toLowerCase()
    const event=entry.kind==='子程序' && events.get(key)?.has(entry.name)
    const list=records.get(entry.name)||[]
    list.push(event ? {...entry,kind:'事件'} : entry)
    records.set(entry.name,list)
  }
  function resolve(name:string,path:string,line:number,owner?:string,typeOnly=false) {
    const list=records.get(name)||[]
    const doc=workspace.documents.get(sourcePathKey(path))
    if (typeOnly) return list.filter(r=>r.kind==='数据类型' || (r.kind==='程序集' && r.exported))
    if (owner) {
      const [root,...parts]=owner.split(/\s*[.。．]\s*/)
      const bindings=doc?.index.resolve(root,line)||[]
      const variables=bindings.length ? doc?.records.filter(r=>bindings.some(d=>d.line===r.declaration?.line)) || []
        : (records.get(root)||[]).filter(r=>r.kind==='全局变量')
      if (variables.length>1) return []
      let type=variables[0]?.type || root
      const members=(key:string)=>(records.get(key)||[]).filter(r=>r.source==='工程'
        ? r.ownerType===type && (r.exported || sourcePathKey(r.filePath)===sourcePathKey(path))
        : r.scope===type)
      for (const part of parts) {
        const next=members(part)
        if (next.length!==1 || !next[0].type) return []
        type=next[0].type
      }
      return members(name)
    }
    const defs=doc?.index.resolve(name,line) || []
    if (defs.length) return list.filter(r=>r.filePath===doc?.doc.filePath && defs.some(d=>d.line===r.declaration?.line))
    const found=list.filter(r=>r.exported && !r.ownerType && r.source==='工程')
    if (found.length) return found
    const forms=list.filter(r=>r.source==='窗口')
    if (forms.length) {
      const current=forms.filter(r=>windows.some(w=>w.path===r.filePath && w.source.toLowerCase()===path.split(/[\\/]/).pop()?.toLowerCase()))
      return current.length ? current : forms
    }
    const globals=list.filter(r=>r.kind!=='类方法')
    const modules=globals.filter(r=>r.source==='模块')
    return modules.length ? modules : globals.filter(r=>r.source==='支持库')
  }
  function references(record:SymbolRecord) {
    const hits:Range[]=[]
    for (const doc of workspace.documents.values()) {
      for (const t of doc.tokens.get(record.name)||[]) {
        if (t.constant!==(record.kind==='常量')) continue
        if (['子程序','事件','命令','DLL命令','类方法'].includes(record.kind) && !t.call) continue
        if (t.local===record.id) hits.push(t)
        else if (!t.local) {
          const options=resolve(record.name,t.filePath,t.line,t.owner)
          if (options.length===1 && options[0].id===record.id) hits.push(t)
        }
      }
    }
    return hits
  }
  return {records,resolve,references}
}
