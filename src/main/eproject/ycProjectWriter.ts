import { copyEditorSettings, copyCompatibilityAssets, copyOgreRuntime, sourceCompatibility } from './sourceCompatibility'
import { staticPath, readStatic } from '../compilers/native/staticCoff'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join } from 'path'
import { existsSync, mkdirSync, rmSync, readFileSync, lstatSync, writeFileSync as writeDiskFile } from 'fs'
import { inspectModule, MAX_MODULE_BYTES } from '../modules'
import type { EProjectImportConflictAction } from '../../shared/eprojectImport'
import type { NativeProjectSnapshot } from './sections'
import {
  findReferencedModuleFile,
  moduleInterface,
  readNativeModuleReferences,
  stripReferencedModuleDeclarations,
  type ModuleInterface,
} from './moduleRecord'
import {
  classToText,
  methodToText,
  createLibraryNameResolver,
  dataTypeName,
  type NativeForm,
  constantsToText,
  createNameResolver,
  dllDeclaresToText,
  globalsToText,
  parseNativeProject,
  safeFileName,
  structsToText,
} from './nativeProject'

export type ImportedProjectWriteOptions = {
  eFilePath: string
  projectDir: string
  projectName: string
  conflictAction?: EProjectImportConflictAction
  snapshot: NativeProjectSnapshot
  compatibilityEnabled?: boolean
  moduleSource?: { name:string; snapshot:NativeProjectSnapshot; additional?:{ name:string; snapshot:NativeProjectSnapshot }[] }
}

function sanitizeFileStem(stem: string): string {
  const normalized = (stem || '').trim().replace(/^\.+/, '')
  const replaced = normalized.replace(/[<>:"/\\|?*]/g, '_')
  return replaced || '模块'
}

function buildImportSummary(options: ImportedProjectWriteOptions): string {
  const sourceName = basename(options.eFilePath)
  const lines = [
    '.版本 2',
    `.程序集 ${sanitizeFileStem(options.projectName)}_导入说明`,
    '',
    `.备注 已从 ${sourceName} 通过 ycIDE 纯 TS/JS 导入服务读取。`,
    `.备注 编译版本: ${options.snapshot.compileVersion || '未知'}`,
    `.备注 原生工程段数量: ${options.snapshot.sections.length}`,
    `.备注 程序段: ${options.snapshot.hasProgramSection ? '已检测到' : '未检测到'}`,
    `.备注 资源段: ${options.snapshot.hasResourceSection ? '已检测到' : '未检测到'}`,
    '',
    '.子程序 _导入占位入口',
    '    返回 ()',
    '',
  ]
  return `${lines.join('\n')}\n`
}

function buildSectionReport(snapshot: NativeProjectSnapshot): string {
  const lines = ['.版本 2', '.备注 原生工程段清单', '']
  snapshot.sections.forEach((section, index) => {
    lines.push(`.备注 ${index + 1}. ${section.name} Key=0x${section.key.toString(16).padStart(8, '0')} Length=${section.dataLength} Optional=${section.optional ? '是' : '否'}`)
  })
  lines.push('')
  return `${lines.join('\n')}\n`
}

/** Compile a wizard's embedded .e into virtual project files without touching disk. */
export function wizardProjectFiles(snapshot: NativeProjectSnapshot, extension: '.e' | '.ec' = '.e') {
  const files = new Map<string,string>()
  writeImportedProject({snapshot,projectName:'模板工程',projectDir:'.',eFilePath:'模板工程'+extension},files)
  return Object.fromEntries(files)
}

function inferOutputType(snapshot: NativeProjectSnapshot, hasForms: boolean): 'WindowsApp' | 'Console' | 'DynamicLibrary' {
  if (snapshot.fileType === 3) return 'DynamicLibrary'
  if (snapshot.projectType === 2) return 'DynamicLibrary'
  return hasForms ? 'WindowsApp' : 'Console'
}

function elementText(element: NativeForm['elements'][number]): string | undefined {
  const bytes = element.extension
  if (!bytes?.length || bytes.length<4) return undefined
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const version = data.getInt32(0,true)
  // Standard controls serialize optional fonts and pictures before the GBK caption.
  function afterBlocks(start:number, count:number) {
    let offset=start
    for (let i=0;i<count;i++) {
      if (offset+4>bytes!.length) return -1
      offset+=4+data.getUint32(offset,true)
    }
    return offset
  }
  const offset = element.dataType===65537 && version>=4 && version<=6 ? 68+4*version
    : [65548,65549].includes(element.dataType) && [1,2].includes(version) ? afterBlocks(36,2)
    : element.dataType===65547 && version===1 ? afterBlocks(20,1)
    : element.dataType===65546 && version===2 ? afterBlocks(68,2)
    : element.dataType===65541 && version===2 ? afterBlocks(66,1) : -1
  if (offset<0 || offset+4>bytes.length) return undefined
  const size = data.getUint32(offset,true)
  if (size>bytes.length-offset-4) return undefined
  return new TextDecoder('gbk').decode(bytes.subarray(offset+4,offset+4+size)).replace(/\0+$/,'')
}

/** 仅解析单窗体界面模板，不把带有业务代码的工程降级成界面。 */
export function readWizardForm(snapshot: NativeProjectSnapshot) {
  const project = parseNativeProject(snapshot, false)
  if (project.forms?.length !== 1 || project.methods.length || project.dllDeclares.length || project.globalVariables.length)
    throw Error('当前向导只支持不含代码的单窗口模板')
  return formDefinition(project.forms[0], '', createNameResolver(project), createLibraryNameResolver(project.supportLibraries))
}

function formDefinition(form:NativeForm, sourceFile:string, resolveName:(id:number)=>string, libraryName:ReturnType<typeof createLibraryNameResolver>) {
  const root=form.elements.find(e=>e.dataType===65537)
  type Menu = {name:string;caption:string;visible:boolean;disabled:boolean;checked:boolean;separator:boolean;children:Menu[]}
  const menu:Menu[]=[]
  const levels:Menu[][]=[menu]
  const controls=[]
  for(const e of form.elements){
    if(e===root)continue
    const name=resolveName(e.id)
    if(e.level!==undefined){
      const depth=Math.max(0,Math.min(e.level,levels.length-1))
      const item:Menu={name,caption:e.caption??'',visible:!(e.flags&1),disabled:!!(e.flags&2),checked:!!(e.flags&4),separator:e.caption==='-',children:[]}
      levels[depth].push(item)
      levels.length=depth+1
      levels.push(item.children)
      continue
    }
    const type=dataTypeName(e.dataType,resolveName)
    let text=elementText(e)??(['编辑框','图片框','画板','列表框'].includes(type)?'':name)
    const properties:Record<string,unknown>={标记:e.tag??'',可视:!!(e.flags&1),禁止:!!(e.flags&2)}
    if (e.extension && e.extension.length>=4) {
      const block=Buffer.from(e.extension)
      if (block.readInt32LE(0)===1) {
        const fields=type==='外形框' ? ['背景颜色','外形','线条效果','线型','线宽','线条颜色','填充颜色']
          :type==='颜色选择器' ? ['颜色','允许透明']
          :type==='滑块条' ? ['边框','方向','刻度类型','单位刻度值','允许选择','首选择位置','选择长度','页改变值','行改变值','最小位置','最大位置','位置']
          :type==='超级链接框' ? ['类型','文本颜色','访问后的颜色','热点颜色','背景颜色','边框'] : []
        fields.forEach((field,index)=>{
          if ((index+2)*4<=block.length) properties[field]=block.readInt32LE((index+1)*4)
        })
        if (type==='超级链接框' && block.length>=32) {
          let pos=32+block.readUInt32LE(28)
          for (const field of ['标题','电子信箱地址','Internet地址']) {
            if (pos+4>block.length) break
            const length=block.readUInt32LE(pos)
            pos+=4
            if (length>block.length-pos) break
            properties[field]=new TextDecoder('gbk').decode(block.subarray(pos,pos+length))
            pos+=length
          }
          if (typeof properties.标题==='string') text=properties.标题
        }
      }
    }
    if (['单选框','选择框'].includes(type) && e.extension && e.extension.length>=36) {
      properties.选中=!!Buffer.from(e.extension).readInt32LE(32)
      properties.标题=text
    }
    if (type==='通用对话框' && e.extension && e.extension.length>=64) {
      const data=Buffer.from(e.extension)
      if (data.readInt32LE(0)===1) {
        const fields=['类型','初始过滤器','创建时提示','文件必须存在','文件覆盖提示','目录必须存在','不改变目录',
          '字体颜色','加粗','倾斜','删除线','下划线','字体大小']
        fields.forEach((name,index)=>{
          const value=data.readInt32LE(4+index*4)
          properties[name]=[0,1,7,12].includes(index) ? value : !!value
        })
        const decoder=new TextDecoder('gbk')
        let pos=64
        for (const name of ['标题','文件名','过滤器','初始目录','默认文件后缀','字体名称','帮助文件名']) {
          if (pos+4>data.length) break
          const size=data.readUInt32LE(pos)
          pos+=4
          if (size>data.length-pos) break
          properties[name]=decoder.decode(data.subarray(pos,pos+size))
          pos+=size
        }
      }
    }
    if (type==='超级列表框' && e.extension && e.extension.length>=116) {
      const data=Buffer.from(e.extension)
      if (data.readInt32LE(0)===1) {
        let pos=100
        for(let n=0;n<3 && pos+4<=data.length;n++) pos+=4+data.readUInt32LE(pos)
        if(pos+4<=data.length) {
          const end=pos+4+data.readUInt32LE(pos)
          pos+=4
          const columns=[]
          const decoder=new TextDecoder('gbk')
          while(end<=data.length && pos+13<end) {
            const stop=data.indexOf(0,pos+13)
            if(stop<0 || stop>=end) break
            columns.push({title:decoder.decode(data.subarray(pos+13,stop)),width:data.readInt32LE(pos+9),
              align:data.readInt32LE(pos+5),image:data.readInt32LE(pos+1),right:!!data[pos]})
            pos=stop+1
          }
          if(pos===end && columns.length) properties.列=columns
        }
      }
    }
    if ((type==='组合框' || type==='列表框') && e.extension?.length) {
      const block=Buffer.from(e.extension)
      if (block.length>=44 && block.readInt32LE(0)===3) {
        const combo=type==='组合框'
        properties.现行选中项=block.readInt32LE(combo?36:32)
        let pos=combo?40:36
        // Skip the serialized font and optional image/text blocks.
        for (let n=0;n<(combo?3:2) && pos+4<=block.length;n++) pos+=4+block.readUInt32LE(pos)
        if(pos+2<=block.length) {
          const count=block.readUInt16LE(pos)
          pos+=2
          const items:string[]=[]
          const decoder=new TextDecoder('gbk')
          while(items.length<count && pos+4<=block.length) {
            const size=block.readUInt32LE(pos)
            pos+=4
            if(size>block.length-pos) break
            items.push(decoder.decode(block.subarray(pos,pos+size)))
            pos+=size
          }
          if(items.length===count) properties.列表项目=items
        }
      }
    }
    if (type==='时钟') properties.时钟周期 = e.extension && e.extension.length >= 8 ? Buffer.from(e.extension).readInt32LE(4) : 0
    if (type==='编辑框') properties.内容=text
    else if (['按钮','标签'].includes(type)) properties.标题=text
    const libraryId=libraryName((e.dataType>>>16)-1)?.toLowerCase()
    controls.push({id:String(e.id),name,type,libraryId,text,left:e.left,top:e.top,width:e.width,height:e.height,
      visible:!!(e.flags&1),enabled:!(e.flags&2),parentId:e.parent?String(e.parent):undefined,properties,
      nativeType:e.dataType,nativeEvents:e.events,nativeProperties:e.extension?.length?Buffer.from(e.extension).toString('base64'):undefined})
  }
  const title=root&&elementText(root)
  return {name:form.name,title:title??form.name,width:root?.width,height:root?.height,sourceFile,controls,menu,
    nativeEvents:root?.events,nativeProperties:root?.extension?.length?Buffer.from(root.extension).toString('base64'):undefined}
}

// 只接受调用方明确提供的源码；不根据 .ec 内部记录的外部路径读取依赖。
function publicSignatures(source:string,visibility?:string):string[]{
  const result:string[]=[]
  for(const block of source.split(/^\.子程序\s+/m).slice(1)){
    const [head,...lines]=block.split(/\r?\n/)
    const [name,ret='',scope]=head.split(',').map(x=>x.trim())
    if(visibility!==undefined&&scope!==visibility)continue
    const params=lines.filter(x=>x.startsWith('.参数 ')).map(line=>{
      const [,type='',flags='']=line.split(',').map(x=>x.trim())
      return [type||'整数型',flags.split(/\s+/).sort()]
    })
    result.push(JSON.stringify([name,ret,params]))
  }
  return result.sort()
}

export function writeImportedProject(options: ImportedProjectWriteOptions, virtual?: Map<string,string>): { projectDir: string; eppPath: string; warnings: string[] } {
  const warnings: string[] = []
  function writeFileSync(path:string, value:string|Uint8Array, encoding?:'utf8'|'utf-8'){
    if(!virtual)return writeDiskFile(path,value,encoding)
    const file=basename(path)
    if(virtual.has(file))throw Error('向导模板文件重名 '+file)
    virtual.set(file,typeof value==='string'?value:Buffer.from(value).toString('hex'))
  }
  function writeTextFile(path:string, content:string){
    writeFileSync(path,content.replace(/\n/g,'\r\n'),'utf-8')
  }
  const compatibility=options.compatibilityEnabled && !options.moduleSource ? sourceCompatibility(options.eFilePath) : undefined
  if(compatibility)options={...options,moduleSource:compatibility.moduleSource}
  if (!virtual && existsSync(options.projectDir)) {
    if (!options.conflictAction) {
      throw new Error('targetConflict')
    }
    if (options.conflictAction === 'overwrite') {
      rmSync(options.projectDir, { recursive: true, force: true })
    }
  }

  if(!virtual)for(const sub of ['','logs','output','temp'])mkdirSync(join(options.projectDir,sub),{recursive:true})

  // .e 会把被引用模块的公开声明一并存进工程段；导入时改写成 .epp 的模块引用表项，
  // 把 .ec 拷进 modules/ 并从工程源码里剥离这些声明，保持「加载 e 源码 + 引用模块」。
  const referencedModules: { name: string; ref: string; bytes: Buffer; interface: ModuleInterface }[] = []
  if (!virtual && !compatibility && !options.moduleSource) {
    for (const reference of readNativeModuleReferences(options.snapshot)) {
      const file = findReferencedModuleFile(options.eFilePath, reference)
      if (!file) {
        warnings.push(`未找到引用的模块文件「${reference.path || reference.name}」，已按工程内嵌声明导入。`)
        continue
      }
      try {
        const bytes = readFileSync(file)
        if (bytes.length > MAX_MODULE_BYTES) throw Error('模块超过 32 MB')
        const { info } = inspectModule(file, bytes)
        const ext = extname(file)
        const id = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
        const fileName = basename(file, ext).replace(/-[a-f0-9]{12}$/, '') + '-' + id + ext
        const ref = 'modules/' + fileName
        if (referencedModules.some(item => item.ref === ref)) continue
        referencedModules.push({
          name: reference.name || basename(file, ext),
          ref,
          bytes,
          interface: moduleInterface(info.symbols),
        })
      } catch (error) {
        warnings.push(`模块「${reference.name || reference.path}」无法引用：${error instanceof Error ? error.message : String(error)}，已按工程内嵌声明导入。`)
      }
    }
    if (referencedModules.length) {
      mkdirSync(join(options.projectDir, 'modules'), { recursive: true })
      for (const item of referencedModules) writeDiskFile(join(options.projectDir, item.ref), item.bytes, { flag: 'wx' })
    }
  }

  const sourceExt = extname(options.eFilePath).toLowerCase()
  const safeProjectName = sanitizeFileStem(options.projectName)
  const parsedProject = parseNativeProject(options.snapshot, sourceExt === '.ec')
  let resolveName = createNameResolver(parsedProject)
  const files: string[] = []

  for(const form of parsedProject.forms??[]){
    const klass=parsedProject.classes.find(c=>c.id===form.classId||c.formId===form.id)
    const sourceFile=klass?safeFileName(resolveName(klass.id),`程序集_${klass.id.toString(16)}`)+'.eyc':''
    const fileName=safeFileName(form.name,'窗口_'+form.id)+'.efw'
    writeTextFile(join(options.projectDir,fileName),JSON.stringify(formDefinition(form,sourceFile,resolveName,createLibraryNameResolver(parsedProject.supportLibraries)),null,2))
    files.push(`File=EFW|${fileName}|1`)
  }

  const modules=options.moduleSource?[options.moduleSource,...(options.moduleSource.additional??[])]:[]
  const dependencies=modules.map(source=>({source,project:parseNativeProject(source.snapshot,false)}))
  const signatures=new Map<string,string[]>()
  const packageName=(file:string)=>basename(file,extname(file)).toLowerCase()
  // The EPK section is indexed by method table order, not by assembly order.
  // Bind declarations only to a named source supplied explicitly by the caller.
  function bindPackages(project:typeof parsedProject,snapshot:NativeProjectSnapshot){
    const section=snapshot.sections.find(s=>s.name==='易包信息段1')
    if(!section||!dependencies.length)return
    const bytes=Buffer.from(section.data)
    const resolve=createNameResolver(project)
    const skip=new Set<number>()
    let pos=0
    for(const method of project.methods){
      if(pos+4>bytes.length)throw Error('易包方法目录不完整')
      const size=bytes.readUInt32LE(pos)
      pos+=4
      if(pos+size>bytes.length)throw Error('易包名称长度无效')
      const name=new TextDecoder('gbk').decode(bytes.subarray(pos,pos+size)).replace(/\0+$/,'').toLowerCase()
      pos+=size
      if(!name)continue
      if(!dependencies.some(m=>packageName(m.source.name)===name))continue
      const list=signatures.get(name)??[]
      list.push(...publicSignatures(methodToText(method,resolve,project.supportLibraries)))
      signatures.set(name,list)
      skip.add(method.id)
    }
    if(skip.size)for(const klass of project.classes)klass.methods=klass.methods.filter(id=>!skip.has(id))
  }
  bindPackages(parsedProject,options.snapshot)
  for(const {project,source} of dependencies)bindPackages(project,source.snapshot)
  if (referencedModules.length) {
    stripReferencedModuleDeclarations(parsedProject, referencedModules.map(item => item.interface))
    resolveName = createNameResolver(parsedProject)
    warnings.push('已引用模块 ' + referencedModules.map(item => item.name).join('、') + '（模块公开声明由模块引用表提供）')
  }
  // Preserve the originating window for an unqualified binary event call.
  // Different forms often use the same default name for a button.
  const eventOwners=new Map<number,{owner:number;name:string}>()
  for(const form of parsedProject.forms??[]){
    const owner=parsedProject.classes.find(c=>c.id===form.classId||c.formId===form.id)
    if(!owner)continue
    for(const id of owner.methods){
      const event=resolveName(id)
      if(/^_.+_.+/.test(event))eventOwners.set(id,{owner:owner.id,name:resolveName(form.id)+'.'+event})
    }
  }
  const units=parsedProject.classes.map(klass=>({
    fileName:safeFileName(resolveName(klass.id),'程序集_'+klass.id.toString(16))+'.eyc',
    text:classToText(klass,parsedProject.methods,id=>{
      const event=eventOwners.get(id)
      return event&&event.owner!==klass.id?event.name:resolveName(id)
    },parsedProject.supportLibraries)
  }))
  for(const [index,{source,project:module}] of dependencies.entries()){
    const required=signatures.get(packageName(source.name))
    const resolve=createNameResolver(module)
    const prefix=modules.length>1?'模块'+(index+1)+'_':''
    const localIds=new Set([...module.dllDeclares,...module.structs,...module.globalVariables,...module.constants,...module.classes,
      ...module.methods.filter(m=>module.classes.some(c=>c.methods.includes(m.id))&&!(m.flags&8)&&!resolve(m.id).startsWith('_'))].map(m=>m.id))
    // Verified class bundles contain inherited declarations in the consumer and
    // concrete methods in the companion source. Link only referenced classes.
    if(compatibility?.classBundle){
      const definitions=new Map(module.classes.map(c=>[resolve(c.id),classToText(c,module.methods,resolve,module.supportLibraries)]))
      const className=(text:string)=>/^\.程序集 ([^,\r\n]+)/m.exec(text)?.[1].trim()??''
      const queue=units.filter(u=>!definitions.has(className(u.text)))
      const linked=new Set<string>()
      for(const unit of queue){
        for(const match of unit.text.matchAll(/^\.(?:程序集|子程序|局部变量|程序集变量|参数) [^,\r\n]+,[ \t]*([^,\r\n]+)/gm)){
          const name=match[1].trim()
          const text=definitions.get(name)
          if(!text||linked.has(name))continue
          const stub=units.find(u=>className(u.text)===name)
          if(!stub)throw Error('缺少模块类声明 '+name)
          linked.add(name)
          queue.push({fileName:stub.fileName,text})
        }
      }
      if(!linked.size)throw Error('未找到模块类引用')
      units.splice(0,units.length,...queue)
      const dllFile='引用模块.ell'
      writeTextFile(join(options.projectDir,dllFile),dllDeclaresToText(module.dllDeclares,resolve))
      files.push('File=ELL|'+dllFile+'|1')
      warnings.push('已链接模块类 '+[...linked].join('、'))
      continue
    }
    const classStubs=units.filter(unit=>module.classes.some(c=>c.baseClass===-1&&unit.text.split(/\r?\n/).includes('.程序集 '+resolve(c.id)) &&
      parsedProject.classes.some(k=>resolveName(k.id)===resolve(c.id)&&k.methods.length>0&&k.methods.every(id=>parsedProject.methods.some(m=>m.id===id&&(m.flags&0x80)))) ))
    for(const c of module.classes)if(c.baseClass===-1&&classStubs.length)localIds.delete(c.id)
    // 嵌套模块的转交声明保留原名，供后续依赖按公开签名匹配。
    for (const klass of module.classes) {
      if (!resolve(klass.id).startsWith('_模块_')) continue
      localIds.delete(klass.id)
      for (const id of klass.methods) {
        localIds.delete(id)
      }
    }
    const names=(id:number)=>localIds.has(id)?prefix+resolve(id):resolve(id)
    const bodies=module.classes.map(c=>classToText(c,module.methods,names,module.supportLibraries))
    const exported=publicSignatures(bodies.join('\n'),'公开')
    const placeholders=units.filter(unit=>(/^\.程序集 __HIDDEN_TEMP_MOD__\s*$/m.test(unit.text) ||
      (/^\.程序集 _模块_/m.test(unit.text) && unit.text.includes('本子程序功能由系统自动转交对应模块实现'))) &&
      unit.text.split(/\r?\n/).every(line=>!line.trim()||/^(?:'|\.(?:版本|支持库|程序集|子程序|参数)\s)/.test(line.trim())) &&
      (modules.length>1
        ? publicSignatures(unit.text).every(signature=>exported.includes(signature))&&/^\.子程序 /m.test(unit.text)
        : JSON.stringify(publicSignatures(unit.text,'工程内'))===JSON.stringify(exported)))
    for(const stub of classStubs){
      const impl=bodies.find(body=>body.split(/\r?\n/).find(s=>s.startsWith('.程序集 '))===stub.text.split(/\r?\n/).find(s=>s.startsWith('.程序集 ')))
      if(!impl||!publicSignatures(stub.text,'公开').every(s=>publicSignatures(impl,'公开').includes(s)))throw Error('模块公开类签名不匹配')
      placeholders.push(stub)
    }
    if(required){
      if(!required.every(signature=>exported.includes(signature)))throw Error('易包源码与声明不匹配 '+source.name)
    }else if(!exported.length || !placeholders.length || (modules.length===1&&(placeholders.length!==1||module.forms?.length)))throw Error('模块源码与工程声明不匹配：'+source.name)
    const entry=units.find(u=>/^\.子程序 _启动子程序(?:,|$)/m.test(u.text))
    const initialize=entry && bodies.some(body=>/^\.子程序 _启动子程序(?:,|$)/m.test(body))
    const initializer='_yc模块初始化'+prefix
    if(initialize){
      if([...units.map(u=>u.text),...bodies].some(text=>text.includes(initializer)))throw Error('模块初始化过程重名')
      entry.text=entry.text.replace(/^\.子程序 _启动子程序[^\n]*\n(?:^\.(?:参数|局部变量) [^\n]*\n)*/m,head=>head+initializer+' ()\r\n')
    }
    for(const stub of placeholders)units.splice(units.indexOf(stub),1)
    const add=(file:string,value:string|Buffer,kind:string)=>{
      if(existsSync(join(options.projectDir,file)))throw Error('模块文件重名 '+file)
      if(typeof value==='string')writeTextFile(join(options.projectDir,file),value)
      else writeFileSync(join(options.projectDir,file),value)
      files.push('File='+kind+'|'+file+'|'+(kind==='RES'?0:1))
    }
    bodies.forEach((body,i)=>{
      // 模块初始化仍由窗口启动过程调用，模块测试入口不随例程执行。
      let text=body.replace(/^\.子程序 _启动子程序(?:,|$)[\s\S]*?(?=^\.子程序 |(?![\s\S]))/m,
        startup=>startup.replace(/^_临时子程序[ \t]*\([ \t]*\)[ \t]*(?:'.*)?$/gm,''))
      if(initialize)text=text.replace(/^\.子程序 _启动子程序[^\r\n]*/m,'.子程序 '+initializer+', 整数型, 工程内')
      const fileName=prefix+'引用模块_'+(i+1)+'.eyc'
      const klass=module.classes[i]
      const form=module.forms?.find(f=>f.classId===klass.id||klass.formId===f.id)
      if(form)add(safeFileName(form.name,'窗口_'+form.id)+'.efw',JSON.stringify(formDefinition(form,fileName,names,createLibraryNameResolver(module.supportLibraries)),null,2),'EFW')
      units.push({fileName,text})
    })
    for(const form of module.forms??[]){
      if(module.classes.some(c=>form.classId===c.id||c.formId===form.id))continue
      add(safeFileName(form.name,'窗口_'+form.id)+'.efw',JSON.stringify(formDefinition(form,'',names,createLibraryNameResolver(module.supportLibraries)),null,2),'EFW')
    }
    if(module.globalVariables.length)add(prefix+'引用模块.egv',globalsToText(module.globalVariables,names),'EGV')
    if(module.dllDeclares.length)add(prefix+'引用模块.ell',dllDeclaresToText(prefix?module.dllDeclares.map(d=>({...d,entryPoint:d.entryPoint||resolve(d.id)})):module.dllDeclares,names),'ELL')
    if(module.structs.length)add(prefix+'引用模块.edt',structsToText(module.structs,names),'EDT')
    const constants=module.constants.filter(c=>!c.resourceKind)
    if(constants.length)add(prefix+'引用模块.ecs',constantsToText(constants,names),'ECS')
    for(const resource of module.constants)if(resource.resourceKind&&resource.resourceBytes){
      const file='资源_'+safeFileName(names(resource.id),resource.resourceKind)+'.bin'
      if(parsedProject.constants.some(c=>c.resourceKind && resolveName(c.id)===names(resource.id)))throw Error('模块资源重名 '+file)
      add(file,Buffer.from(resource.resourceBytes),'RES')
    }
    warnings.push('已按公开签名链接模块源码 '+source.name,...module.warnings)
  }
  for(const {fileName,text} of units){
    if(options.moduleSource && existsSync(join(options.projectDir,fileName)))throw Error('程序集重名 '+fileName)
    writeTextFile(join(options.projectDir,fileName),text)
    files.push('File=EYC|'+fileName+'|1')
  }

  if (parsedProject.globalVariables.length > 0) {
    const fileName = '全局变量.egv'
    writeTextFile(join(options.projectDir, fileName), globalsToText(parsedProject.globalVariables, resolveName))
    files.push(`File=EGV|${fileName}|1`)
  }

  const constants = parsedProject.constants.filter(constant => !constant.resourceKind)
  if (constants.length > 0) {
    const fileName = '常量.ecs'
    writeTextFile(join(options.projectDir, fileName), constantsToText(constants, resolveName))
    files.push(`File=ECS|${fileName}|1`)
  }

  if (parsedProject.structs.length > 0) {
    const fileName = '自定义数据类型.edt'
    writeTextFile(join(options.projectDir, fileName), structsToText(parsedProject.structs, resolveName))
    files.push(`File=EDT|${fileName}|1`)
  }

  if (parsedProject.dllDeclares.length > 0) {
    const fileName = 'DLL命令.ell'
    const declares=dllDeclaresToText(parsedProject.dllDeclares, resolveName)
    writeTextFile(join(options.projectDir, fileName), declares)
    const importedLibraries=new Set<string>()
    if(!virtual)for(const line of declares.split(/\r?\n/)){
      if(!line.startsWith('.DLL命令 '))continue
      for(const name of line.split(',').slice(2).map(s=>s.trim())){
        if(!staticPath(name))break
        const key=name.toLowerCase().split('\\').join('/')
        if(importedLibraries.has(key))continue
        importedLibraries.add(key)
        const bytes=readStatic(dirname(options.eFilePath),name)
        if(!bytes)continue
        const target=join(options.projectDir,name)
        mkdirSync(dirname(target),{recursive:true})
        writeDiskFile(target,bytes,{flag:'wx'})
      }
    }
    files.push(`File=ELL|${fileName}|1`)
  }

  for (const resource of parsedProject.constants.filter(constant => constant.resourceKind && constant.resourceBytes)) {
    const resourceKind = resource.resourceKind || 'resource'
    const extension = resourceKind === 'image' ? '.bin' : '.bin'
    const fileName = `资源_${safeFileName(resolveName(resource.id), resourceKind)}${extension}`
    writeFileSync(join(options.projectDir, fileName), Buffer.from(resource.resourceBytes!))
    files.push(`File=RES|${fileName}|0`)
  }

  if (files.length === 0) {
    const summaryFileName = `${safeProjectName}_导入说明.eyc`
    writeTextFile(join(options.projectDir, summaryFileName), buildImportSummary(options))
    files.push(`File=EYC|${summaryFileName}|1`)
    warnings.push('未能从原生工程段解析出可写入的源码结构，已生成导入说明。')
  }

  const reportFileName = '原生工程段清单.erc'
  writeTextFile(join(options.projectDir, reportFileName), buildSectionReport(options.snapshot))
  warnings.push(...parsedProject.warnings)
  warnings.push('已完成纯 TS/JS 原生工程结构与子程序语句导入；暂未识别的支持库命令会以 _LibXCmdY 形式保留。')
  if (sourceExt === '.ec') {
    warnings.push('.ec 模块已按原生段读取导入；模块桥接为完整 .e 源码视图仍需继续移植。')
  }

  const eppPath = join(options.projectDir, `${safeProjectName}.epp`)
  const eppLines = [
    '# YiCode Project File',
    'Version=1',
    `ProjectName=${safeProjectName}`,
    `OutputType=${inferOutputType(options.snapshot, files.some(line=>line.startsWith('File=EFW|')) || parsedProject.classes.some(c => c.formId > 0))}`,
    ...(!parsedProject.forms?.length&&files.some(line=>line.startsWith('File=EFW|'))?['StartFromEntry=1']:[]),
    'Platform=x64',
    'LegacyReferenceTemps=1',
    'LegacyTextCodePage=936',
    ...referencedModules.map(item => 'Module=' + item.ref),
    ...parsedProject.supportLibraries.flatMap(item=>{
      const id=basename(item.split(/[\r\n]/,1)[0].trim()).toLowerCase()
      return /^[\w-]+\.npk$/.test(id)?['ComLibrary='+id]:[]
    }),
    '',
    ...files,
    `File=ERC|${reportFileName}|0`,
  ]
  if(!virtual)copyEditorSettings(dirname(options.eFilePath),options.projectDir,units.map(unit=>unit.text))
  if(!virtual && units.some(u=>/^\.支持库 ewizard\s*$/m.test(u.text))){
    const seen=new Set<string>()
    for(const unit of units)for(const match of unit.text.matchAll(/写出程序\s*\(\s*读入文件\s*\(\s*取运行目录\s*\(\s*\)\s*\+\s*“\\([\p{L}\d_-]+\.e)”/giu)){
      const name=match[1]
      const path=join(dirname(options.eFilePath),name)
      if(seen.has(name)||!name.toLowerCase().endsWith('模板.e')||!existsSync(path))continue
      const stat=lstatSync(path)
      if(!stat.isFile())continue
      if(stat.size>64*1024*1024)throw Error('外部工程模板过大')
      seen.add(name)
      const file='资源_'+name+'.bin'
      if(files.includes('File=RES|'+file+'|0'))continue
      const data=readFileSync(path)
      if(data.length>64*1024*1024)throw Error('外部工程模板过大')
      writeFileSync(join(options.projectDir,file),data)
      eppLines.push('File=RES|'+file+'|0')
    }
  }
  if(compatibility){
    if(compatibility.runtimeDir)copyOgreRuntime(compatibility.runtimeDir,join(options.projectDir,'.yc-ogre-x86'))
    copyCompatibilityAssets(dirname(options.eFilePath),options.projectDir,compatibility.assets)
    writeFileSync(join(options.projectDir,'.yc-source-module.json'),JSON.stringify(compatibility.marker),'utf8')
    warnings.push('已链接第三方兼容模块 '+compatibility.marker.module)
  }
  writeFileSync(eppPath, eppLines.join('\n'), 'utf-8')
  return { projectDir: options.projectDir, eppPath, warnings }
}
