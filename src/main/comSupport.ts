import { app, BrowserWindow, dialog } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { clearComIndexes } from './eproject/methodCode'
import { comRoot } from './compilers/native/comPackage'
import type { Library } from './compilers/native/bridge'
import type { LibraryCommand, LibraryDataType, LibraryWindowUnit } from './libraryManager'

let busy=false
let cache:ReturnType<typeof metadata>|undefined
export function comMetadata(){
  return cache??=metadata()
}
function metadata(){
  const commands:LibraryCommand[]=[],types:LibraryDataType[]=[],units:LibraryWindowUnit[]=[]
  const root=comRoot()
  try{
    if(!existsSync(join(root,'installed.json')))return {commands,types,units}
    const ids:Record<string,string>=JSON.parse(readFileSync(join(root,'installed.json'),'utf8'))
    for(const key of new Set(Object.values(ids))){
      if(!/^[\w-]+$/.test(key))continue
      const manifestPath=join(root,key,'com-package.json')
      const pkg=JSON.parse(readFileSync(manifestPath,'utf8'))
      if(pkg.version!==1)continue
      for(const [id,lib] of Object.entries(pkg.libraries as Record<string,Library>)){
        if(ids[id]!==key || lib.dll!=='yc-com-v1.dll')continue
        for(const m of lib.methods)commands.push({
          name:m.name,englishName:m.name,description:id,returnType:m.ret,category:'COM',
          params:m.params.map(([type,optional,ref,array],i)=>({name:m.paramNames?.[i]||'参数'+(i+1),type,description:'',optional:!!optional,isVariable:!!ref,isArray:!!array})),
          isHidden:false,isMember:true,ownerTypeName:m.owner,commandIndex:m.op,libraryName:id,libraryFileName:id,source:'ycmd',manifestPath,
        })
        for(const name of Object.keys(lib.constructors)){
          const unit=lib.units?.find(u=>u.name===name)
          const fields=lib.properties?.filter(p=>p.owner===name)??[]
          types.push({name,englishName:name,description:id,isWindowUnit:!!unit,members:fields.map(p=>({name:p.name,type:p.type,description:''}))})
          if(!unit)continue
          const owner=name.endsWith('事件')?name.slice(0,-2):name
          const events=lib.notifications?.[owner]??[]
          units.push({name,englishName:name,description:id,className:unit.className,style:String(unit.style),
            libraryName:id,isCore:false,toolboxCategory:'ActiveX',supportedTargets:['windows'],controlAdapters:['win32'],nonVisual:!unit.className,
            properties:fields.map(p=>({name:p.name,englishName:p.name,description:'',type:0,typeName:p.type,isReadOnly:!p.write,pickOptions:[]})),
            events:events.map(e=>({
              name:e.alias??e.name,description:e.name,returnType:'',
              args:(e.params??[]).map(({name,type})=>({name,description:'',dataType:type,isByRef:e.mode===1})),
            }))
          })
        }
      }
    }
  }catch(e){console.warn('COM 支持库元数据读取失败',e)}
  return {commands,types,units}
}

export async function convertCom(win:BrowserWindow){
  if(busy)return false
  busy=true
  try{
    if(process.platform!=='win32')throw Error('OCX 组件转换需要 Windows')
    const choice=await dialog.showMessageBox(win,{type:'question',title:'OCX 组件转支持库',
      message:'选择要转换的 Windows 组件',detail:'只选择可信来源的组件。转换后，自研编译器会随程序输出组件副本。发布前请核对再分发许可。',
      buttons:['选择 OCX 或 DLL','安装易语言自带的滴答表格和 Grid++Report','安装易语言自带的短信猫控件','取消'],cancelId:3})
    if(choice.response===3)return false
    const samples=choice.response===1||choice.response===2
    const picked=await dialog.showOpenDialog(win,samples?
      {title:'选择易语言安装目录',properties:['openDirectory']}:
      {title:'选择组件文件，可同时选择配套 NPK',properties:['openFile','multiSelections'],filters:[{name:'组件与接口描述',extensions:['ocx','dll','npk']}]})
    if(picked.canceled||!picked.filePaths.length)return false
    const base=app.isPackaged?dirname(process.execPath):app.getAppPath()
    const root=comRoot(),key='com-'+randomUUID(),target=join(root,key)
    const files=picked.filePaths.filter(p=>/\.(ocx|dll)$/i.test(p))
    if(!samples&&!files.length)throw Error('请选择 OCX 或 DLL 组件文件')
    const args=samples?[picked.filePaths[0],...(choice.response===2?['--communications']:[])]:[target,...files.flatMap(file=>{
      const name=basename(file,extname(file))+'.npk'
      const npk=picked.filePaths.find(p=>basename(p).toLowerCase()===name.toLowerCase())??join(dirname(file),name)
      return [file,existsSync(npk)?npk:'-']
    })]
    const script=join(base,'scripts/native',samples?'install-com-samples.mjs':'convert-com.mjs')
    await promisify(execFile)(process.execPath,[script,...args],{cwd:base,env:{...process.env,ELECTRON_RUN_AS_NODE:'1',YCIDE_COM_HOME:root},windowsHide:true,timeout:180000})
    if(!samples){
      const file=join(root,'installed.json')
      const ids=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
      const index=JSON.parse(readFileSync(join(target,'com-index.json'),'utf8'))
      for(const id of Object.keys(index))ids[id]=key
      const stage=file+'.'+randomUUID()
      writeFileSync(stage,JSON.stringify(ids))
      renameSync(stage,file)
    }
    clearComIndexes()
    cache=undefined
    await dialog.showMessageBox(win,{message:'组件转换完成',detail:'请使用 Windows 自研编译器。已导入的旧工程如有命令占位符，请重新导入原始 .e 文件。'})
    return true
  }catch(e){
    await dialog.showMessageBox(win,{type:'error',message:'组件转换失败',detail:String(e).slice(-1600)})
    return false
  }finally{busy=false}
}
