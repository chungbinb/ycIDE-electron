import type { LibWindowUnit } from '../components/Editor/VisualDesigner'
import type { LibraryCommand, LibraryDataType } from '../../../main/libraryManager'

export async function queryLibrary(args: Record<string,string>, platform: string, dir: string, libraryApi:Pick<typeof window.api.library,'getAllCommands'|'getWindowUnits'|'getAllDataTypes'>=window.api.library) {
  const { kind, library, owner }=args
  if(!['controls','commands','methods','types'].includes(kind))throw new Error('kind 应为 controls、commands、methods 或 types。')
  const detail=args.detail==='true'
  const keyword=(args.keyword||'').toLowerCase()
  const offset=Number(args.offset??0), limit=Number(args.limit??(detail?5:30))
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>(detail?10:100))throw new Error('分页参数无效，详情每页最多 10 项，摘要最多 100 项。')
  const matches=(v:{name:string;englishName?:string})=>!keyword||[v.name,v.englishName].some(s=>s?.toLowerCase().includes(keyword))
  const commands:LibraryCommand[]=kind==='types'||(kind==='controls'&&!detail)?[]:await libraryApi.getAllCommands(platform)
  const commandInfo=({name,englishName,libraryFileName,libraryName,description,returnType,params,supportedPlatforms,ownerTypeName,interfaceOnly,category}:LibraryCommand)=>
    ({name,englishName,libraryFileName,libraryName,description,returnType,params,supportedPlatforms,ownerTypeName,interfaceOnly,category})
  let items:unknown[]
  if(kind==='controls'){
    const units:LibWindowUnit[]=await libraryApi.getWindowUnits(platform,dir||undefined)
    items=units.filter(u=>(!library||u.libraryName===library)&&matches(u)).map(u=>{
      const {name,englishName,libraryName,description,topLevel,targetSupported,supportedTargets,targetSupportReason,properties,events}=u
      return {name,englishName,libraryName,description,topLevel,targetSupported,supportedTargets,targetSupportReason,
        ...(detail?{properties,events,methods:commands.filter(c=>c.isMember&&c.ownerTypeName===name&&
          (c.libraryFileName===libraryName||c.libraryName===libraryName)).map(commandInfo)}:{})}
    })
  }else if(kind==='types'){
    if(library)throw new Error('类型查询请使用 keyword 过滤。')
    const types:LibraryDataType[]=await libraryApi.getAllDataTypes(platform)
    items=types.filter(matches).map(({name,englishName,description,members,isEnum,isWindowUnit})=>
      ({name,englishName,description,isEnum,isWindowUnit,...(detail?{members}:{})}))
  }else{
    items=commands.filter(c=>!!c.isMember===(kind==='methods')&&matches(c)&&(!owner||c.ownerTypeName===owner)&&
      (!library||[c.libraryName,c.libraryFileName].includes(library))).map(commandInfo)
  }
  return {platform,kind,total:items.length,offset,nextOffset:offset+limit<items.length?offset+limit:null,items:items.slice(offset,offset+limit)}
}
