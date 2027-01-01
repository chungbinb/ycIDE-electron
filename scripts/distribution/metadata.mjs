import { documented } from '../../src/shared/libraryDocumentation.mjs'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileHash, packagePath, sha256 } from './archive.mjs'
import { json, root } from './build.mjs'

export const metrics = {
  commands:'命令摘要', params:'参数说明', types:'数据类型', constants:'常量',
  units:'组件说明', properties:'属性说明', events:'事件说明'
}

const text = s => typeof s==='string' && !!s.trim()
const blank = () => Object.fromEntries(Object.keys(metrics).map(key=>[key,{covered:0,total:0}]))
const optionalFiles = id => [id+'.constants.json',id+'.window-units.json','window-units.json']

export function auditLibrary(folder,id,issue) {
  const dir = 'lib/'+id+'/'
  const path = dir+id+'.commands.ycmd.json'
  const read = name => {
    const relative = dir+name
    try {
      const value = json(join(folder,relative))
      if (fileHash(join(folder,relative))!==fileHash(join(root,relative))) issue('digest',relative,'与源码清单不一致')
      return value
    } catch(e) { issue('metadata',relative,e.message); return {} }
  }
  const api = read(id+'.commands.ycmd.json')
  const plugin = read('plugin.json')
  const meta = read(id+'.library.json')
  if (!plugin.contributes?.libraries?.some(l=>l.name===id)) issue('metadata',dir+'plugin.json','未注册支持库 '+id)
  if (api.contractVersion!=='1.0' || api.library!==id || !text(api.libraryVersion) || !text(api.libraryDisplayName) ||
      !Array.isArray(api.commands)) issue('metadata',path,'清单标识、版本或命令表无效')
  const coverage = blank()
  const gaps = {}
  function record(key,items,file,owner='') {
    if (!Array.isArray(items)) { issue('metadata',file,key+' 字段不是数组'); return }
    for (const item of items) {
      if (item?.isHidden) continue
      const label = key==='commands' ? item?.displayName : item?.name
      if (!text(label)) issue('metadata',file,'缺少名称 '+owner+' '+key)
      const summary = key==='commands' ? item?.summary : item?.description
      coverage[key].total++
      if (documented(summary,label)) coverage[key].covered++
      else (gaps[key]??=[]).push(owner+(item?.commandId || label))
      if (key==='commands') record('params',item.params,file,item.commandId+'.')
      if (key==='units') {
        record('properties',item.properties||[],file,item.name+'.')
        record('events',item.events||[],file,item.name+'.')
      }
    }
  }
  const seen = new Set(), entries = new Set()
  function entry(impl) {
    if (impl?.language!=='cpp' || !text(impl.entry)) { issue('metadata',path,'缺少 Windows 实现'); return }
    try {
      const name = packagePath(impl.entry)
      if (entries.has(name)) return
      entries.add(name)
      const actual = join(folder,dir,name)
      if (!existsSync(actual) || !statSync(actual).isFile()) issue('missing',dir+name,'Windows 实现缺失')
      else if (fileHash(actual)!==fileHash(join(root,dir,name))) issue('digest',dir+name,'与支持库实现不一致')
    } catch(e) { issue('metadata',path,e.message) }
  }
  entry(api.implementations?.windows)
  const commands = Array.isArray(api.commands) ? api.commands : []
  for (const cmd of commands) {
    if (!text(cmd.commandId) || !cmd.commandId.startsWith(id+'.') || seen.has(cmd.commandId)) issue('metadata',path,'无效或重复命令 ID '+cmd.commandId)
    seen.add(cmd.commandId)
    if (!Array.isArray(cmd.params) || cmd.params.some(p=>!text(p.type))) issue('metadata',path,'参数类型无效 '+cmd.commandId)
    if (cmd.implementations?.windows) entry(cmd.implementations.windows)
  }
  record('commands',commands,path)
  record('types',meta.dataTypes??[],dir+id+'.library.json')
  for (const name of optionalFiles(id)) {
    if (!existsSync(join(root,dir,name))) continue
    const data = read(name)
    const constants = name.endsWith('.constants.json')
    if (constants && data.library!==id) issue('metadata',dir+name,'常量表库名不匹配')
    record(constants?'constants':'units',constants?data.constants:data.windowUnits,dir+name)
  }
  return { id, name:api.libraryDisplayName, version:api.libraryVersion, coverage, gaps,
    hidden:commands.filter(c=>c.isHidden).length, interfaces:commands.filter(c=>!c.isHidden && c.interfaceOnly).length,
    hiddenInterfaces:commands.filter(c=>c.isHidden && c.interfaceOnly).length }
}

export function auditMetadata(folder,issue) {
  const source = join(root,'lib')
  const list = readdirSync(source).filter(id=>existsSync(join(source,id,id+'.commands.ycmd.json')))
  if (!list.length) throw Error('未找到内置支持库基线')
  const libraries = list.map(id=>auditLibrary(folder,id,issue))
  const hashes = json(join(root,'src/main/coreLibraryHashes.json'))
  for (const [name,hash] of Object.entries(hashes)) {
    const path = 'lib/krnln/'+packagePath(name)
    if (!existsSync(join(folder,path))) issue('missing',path,'核心库必需文件缺失')
    else if (sha256(readFileSync(join(folder,path),'utf8').replace(/\r\n/g,'\n'))!==hash) issue('digest',path,'核心库版本不匹配')
  }
  const coverage = blank()
  for (const lib of libraries) for (const key of Object.keys(metrics)) {
    coverage[key].covered+=lib.coverage[key].covered
    coverage[key].total+=lib.coverage[key].total
  }
  return { libraries,coverage,coreFiles:Object.keys(hashes).length }
}

// 除磁盘清单外，还要经过发行版的注册表和支持库管理器，核对用户实际可浏览的数据。
export async function checkRegistration(page,folder,metadata,issue,samples) {
  const result = await page.evaluate(async ()=>{
    const scan = await window.api.ycmd.scan()
    const list = await window.api.library.getList()
    const records = []
    for (const item of list) {
      const info = await window.api.library.getInfo(item.name,true)
      records.push({ id:item.name, path:item.filePath,source:item.source,error:item.loadError,
        samples:info?.verifiedSamples, info:info && [info.fileName,info.version,info.commands.length,info.dataTypes.length,
          info.windowUnits.length,info.constants.length] })
    }
    return { root:scan.rootPath,errors:scan.errors,records,
      manifests:scan.libraries.map(r=>({id:r.name,valid:r.manifests.length>0 && r.manifests.every(m=>m.valid)})) }
  })
  if (resolve(result.root)!==resolve(folder,'lib') || result.records.length!==metadata.libraries.length ||
      result.manifests.length!==metadata.libraries.length || result.errors.length) issue('registry','lib','支持库注册表不完整 '+JSON.stringify(result.errors))
  for (const {id,version,coverage:c,hidden} of metadata.libraries) {
    const record = result.records.find(r=>r.id===id)
    const manifest = result.manifests.find(r=>r.id===id)
    if (samples && (!record?.samples || !isDeepStrictEqual(record.samples,samples.find(s=>s.id===id)?.modes))) {
      issue('evidence','lib/'+id,'查看器返回的库样例证据与验收结果不符')
    }
    const expected = [id,version,c.commands.total+hidden,c.types.total,c.units.total,c.constants.total]
    if (!manifest?.valid || record?.source!=='bundled' || resolve(record.path)!==resolve(folder,'lib',id) ||
        record.error || JSON.stringify(record.info)!==JSON.stringify(expected)) {
      issue('registry','lib/'+id,record?.error || '实际注册结果与清单不一致 '+JSON.stringify(record?.info))
    }
  }
  return result.records.length
}
