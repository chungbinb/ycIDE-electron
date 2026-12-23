import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Library } from './bridge'

export interface ComPackage {
  libraries: Record<string,Library>
  files: Map<string,Buffer>
  assets: Map<string,string>
}

export function comRoot():string{
  if(process.env.YCIDE_COM_HOME)return process.env.YCIDE_COM_HOME
  const roots=[resolve(__dirname,'../../.ycide-com'),resolve(__dirname,'../../../../.ycide-com')]
  return roots.find(r=>existsSync(join(r,'installed.json')))??roots[0]
}

// A project names its COM libraries but can never choose the executable provider.
export function installedComPackage(dir:string,projectFile?:string,arch?:string):ComPackage|undefined{
  const file=projectFile??readdirSync(dir).find(n=>n.toLowerCase().endsWith('.epp'))
  if(!file||!existsSync(join(dir,file)))return
  const project=readFileSync(join(dir,file),'utf8')
  const ids=Array.from(project.matchAll(/^ComLibrary=([\w-]+\.npk)\s*$/gmi),m=>m[1].toLowerCase())
  let externalDatabase=false
  if(!ids.length && /File=EFW\|/i.test(project)){
    for(const form of project.matchAll(/^File=EFW\|([^|/\\]+\.efw)\|/gmi)){
      try{
        const parsed=JSON.parse(readFileSync(join(dir,form[1]),'utf8'))
        for(const c of parsed.controls??[]){
          if(c.type==='外部数据库')externalDatabase=true
          if(/^[\w-]+\.npk$/i.test(c.libraryId))ids.push(c.libraryId.toLowerCase())
        }
      }catch{ /* readNativeWindow reports malformed forms */ }
    }
  }
  const platform=arch??project.match(/^Platform=(.+)$/mi)?.[1].trim()??'x64'
  if(!ids.length && externalDatabase && !/(?:^|-)x86$/i.test(platform))ids.push('ycjet.npk')
  if(!ids.length)return
  const root=comRoot()
  const config=process.env.YCIDE_COM_DIR
  const installed:Record<string,string>=existsSync(join(root,'installed.json'))&&!config?JSON.parse(readFileSync(join(root,'installed.json'),'utf8')):{}
  const key=installed[ids[0]]??(ids[0]==='ycjet.npk'&&existsSync(join(root,'ycjet','com-package.json'))?'ycjet':undefined)
  const path=config || (root && key && /^[\w-]+$/.test(key) ? join(root,key):undefined)
  if(!path)return
  const pkg=JSON.parse(readFileSync(join(path,'com-package.json'),'utf8'))
  if(pkg.version!==1 || !pkg.hashes?.['yc-com-host.exe'] || !pkg.hashes['yc-com-v1.dll'] || !pkg.libraries)
    throw Error('COM 支持库清单无效')
  const libraries:Record<string,Library>={}
  for(const [id,lib] of Object.entries(pkg.libraries as Record<string,Library>)){
    if(!/^[\w-]+\.npk$/i.test(id)||lib.dll!=='yc-com-v1.dll'||!lib.surfaces||!lib.constructors||!Array.isArray(lib.methods)||
      lib.methods.some(m=>!Number.isSafeInteger(m.op)||m.op<1||!Array.isArray(m.params)||m.params.length>30))
      throw Error('COM 支持库协议无效 '+id)
    libraries[id]={...lib,sha256:pkg.hashes[lib.dll]}
  }
  for(const id of ids)if(!libraries[id])throw Error('COM 组件未转换或版本不匹配 '+id)
  const files=new Map<string,Buffer>()
  for(const [name,hash] of Object.entries(pkg.hashes)){
    if(!/^[\w.\u4e00-\u9fff -]+\.(dll|ocx)$/i.test(name)&&name!=='yc-com-host.exe')
      throw Error('COM 运行库文件名无效')
    const bytes=readFileSync(join(path,name))
    if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('COM 运行库校验失败 '+name)
    files.set(name,bytes)
  }
  const assets=new Map<string,string>()
  if(pkg.examples?.includes(basename(file,'.epp'))){
    const data=join(path,'examples')
    for(const item of readdirSync(data,{recursive:true,withFileTypes:true})){
      if(!item.isFile()||!/\.(txt|mdb|bmp|jpg|ico|grf|doc)$/i.test(item.name))continue
      const full=join(item.parentPath,item.name)
      assets.set(full.slice(data.length+1),full)
    }
  }
  return {libraries,files,assets}
}
