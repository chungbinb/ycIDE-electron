import { basename, extname, join } from 'path'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import type { EProjectImportConflictAction } from '../../shared/eprojectImport'
import type { NativeProjectSnapshot } from './sections'
import {
  classToText,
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

function writeTextFile(filePath: string, content: string): void {
  writeFileSync(filePath, content.replace(/\n/g, '\r\n'), 'utf-8')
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
    if (type==='时钟') properties.时钟周期 = e.extension && e.extension.length >= 8 ? Buffer.from(e.extension).readInt32LE(4) : 1000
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

export function writeImportedProject(options: ImportedProjectWriteOptions): { projectDir: string; eppPath: string; warnings: string[] } {
  const warnings: string[] = []
  if (existsSync(options.projectDir)) {
    if (!options.conflictAction) {
      throw new Error('targetConflict')
    }
    if (options.conflictAction === 'overwrite') {
      rmSync(options.projectDir, { recursive: true, force: true })
    }
  }

  mkdirSync(options.projectDir, { recursive: true })
  mkdirSync(join(options.projectDir, 'logs'), { recursive: true })
  mkdirSync(join(options.projectDir, 'output'), { recursive: true })
  mkdirSync(join(options.projectDir, 'temp'), { recursive: true })

  const sourceExt = extname(options.eFilePath).toLowerCase()
  const safeProjectName = sanitizeFileStem(options.projectName)
  const parsedProject = parseNativeProject(options.snapshot, sourceExt === '.ec')
  const resolveName = createNameResolver(parsedProject)
  const files: string[] = []

  for(const form of parsedProject.forms??[]){
    const klass=parsedProject.classes.find(c=>c.id===form.classId||c.formId===form.id)
    const sourceFile=klass?safeFileName(resolveName(klass.id),`程序集_${klass.id.toString(16)}`)+'.eyc':''
    const fileName=safeFileName(form.name,'窗口_'+form.id)+'.efw'
    writeTextFile(join(options.projectDir,fileName),JSON.stringify(formDefinition(form,sourceFile,resolveName,createLibraryNameResolver(parsedProject.supportLibraries)),null,2))
    files.push(`File=EFW|${fileName}|1`)
  }

  for (const klass of parsedProject.classes) {
    const fileName = `${safeFileName(resolveName(klass.id), `程序集_${klass.id.toString(16)}`)}.eyc`
    writeTextFile(join(options.projectDir, fileName), classToText(klass, parsedProject.methods, resolveName, parsedProject.supportLibraries))
    files.push(`File=EYC|${fileName}|1`)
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
    writeTextFile(join(options.projectDir, fileName), dllDeclaresToText(parsedProject.dllDeclares, resolveName))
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
    `OutputType=${inferOutputType(options.snapshot, !!parsedProject.forms?.length || parsedProject.classes.some(c => c.formId > 0))}`,
    'Platform=x64',
    '',
    ...files,
    `File=ERC|${reportFileName}|0`,
  ]
  writeFileSync(eppPath, eppLines.join('\n'), 'utf-8')
  return { projectDir: options.projectDir, eppPath, warnings }
}
