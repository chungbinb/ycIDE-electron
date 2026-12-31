import { adaptAudio } from './compilers/native/ecAudio'
import { adaptDatabase, databaseMode } from './compilers/native/ecDatabase'
import { adaptDialog } from './compilers/native/ecDialogs'
import { adaptListView, listViewUnavailable } from './ecListView'
import { adaptEdit } from './ecEdit'
import { adaptAccessible } from './ecAccessible'
import { adaptEnumerate } from './ecEnumerate'
import { adaptLocalInfo } from './ecLocalInfo'
import { adaptLocalHtml } from './ecLocalHtml'
import { adaptRegistry } from './ecRegistry'
import { adaptRar } from './ecRar'
import { adaptTree, treeUnavailable } from './ecTree'
import { adaptShell } from './ecShell'
import { adaptComRefs, localInterface } from './ecComRefs'
import { adaptBuffer, adaptBufferMethod, needsBufferContract } from './ecBuffers'
import { declaredDllCalls, declaredDllBody } from './ecDeclaredDll'
import { adaptJob, adaptJobClass } from './ecJobs'
import { adaptSystem } from './ecSystem'
import { desktopImports, systemInfoCall } from './ecDesktop'
import { adaptText } from './ecText'
import { adaptBitmap, adaptImage } from './ecBitmap'
import { adapters } from './compilers/native/bridge'
import { lowerComChains } from './compilers/native/comChains'
import { createHash } from 'node:crypto'
import { wizardProjectFiles } from './eproject/ycProjectWriter'
import type { parseNativeProjectSnapshot } from './eproject/sections'

type Chunk={file:string,text:string,owner?:string,unavailable?:string,database?:{name:string,original:string}}
const namePattern=/[\p{L}_][\p{L}\d_]*/gu
const references=/“[^”\n]*”|"[^"\n]*"|'[^\n]*|(?<![\p{L}\d_.。．])(?:&([\p{L}_][\p{L}\d_]*)|([\p{L}_][\p{L}\d_]*)(?=\s*[(（]))/gu

// 源码支持库一旦加入就会声明它的全部子程序。只按实际的自由调用和 &子程序引用加载，
// 避免把注释、字符串、成员方法或工程自己的同名子程序当成库依赖。
export function referencedCommands(sources: ReadonlyMap<string, string>): Set<string> {
  const used = new Set<string>(), declared = new Set<string>()
  for (const [file, source] of sources) {
    if (!/\.(eyc|ell)$/i.test(file)) continue
    for (const line of source.split(/\r?\n/)) {
      const declaration = /^\s*\.(子程序|DLL命令)\s+([^,，\s]+)/i.exec(line)
      if (declaration) declared.add(declaration[2])
      if (declaration || /\.ell$/i.test(file) || /^\s*\.(?:程序集|参数|局部变量|全局变量|程序集变量)\s/.test(line)) continue
      for (const [, address, name] of line.matchAll(references)) if (address || name) used.add(address || name)
    }
  }
  for (const name of declared) used.delete(name)
  return used
}

// Translate recognized legacy x86 idioms into typed operations. Never execute
// embedded machine code or treat an unknown instruction as a no-op.
function portableBody(part:string){
  const lines=part.split('\n')
  const machine=part.match(/^置入代码\s*\(\{([\d,\s]+)\}\)/m)
  if(machine){
    const key=createHash('sha256').update(machine[1].replace(/\s/g,'')).digest('hex')
    const args=lines.filter(s=>s.startsWith('.参数 ')).map(s=>s.slice(4).split(',')[0].trim())
    const sequence=machine[1].replace(/\s/g,'')
    if(args.length===1&&sequence==='199,0,1,0,0,0,255,117,8,143,64,4,139,229,93,194,4,0'&&
        lines[2]==='HeapAlloc (GetProcessHeap (), #HEAP_ZERO_MEMORY, '+args[0]+' + 8)')
      return lines.slice(0,2).join('\n')+'\n返回 (取空白字节集 ('+args[0]+'))'
    if(args.length===2){
      if(sequence==='139,69,8,139,85,12,201,194,8,0'&&lines[0].split(',')[1]?.trim()==='长整数型'&&
        lines.slice(1,3).every(s=>s.endsWith(', 整数型')))
        return lines.slice(0,3).join('\n')+'\n返回 (取字节集数据 (到字节集 ('+args[0]+') + 到字节集 ('+args[1]+'), #长整数型, ))'
      if(sequence==='139,69,8,139,77,12,139,16,135,17,137,16'&&lines.slice(1,3).every(s=>s.endsWith(', 文本型')))
        return [lines[0],lines[1]+', 参考',lines[2]+', 参考','交换变量 ('+args.join(', ')+')'].join('\n')
      const [a,b]=args
      const intrinsic=key==='f944b08f1b12c547c6166d091d55daaaaf77f3057b09100e64efb191478e7e97'?'取随机数':
        key==='02ef6d47fb52e2691ba374ec197ebe9bfcc516453e06031fa108c865e6b05e48'?'右移':
        key==='0cae3628a14435b2ad35ca468e44e0107c9a7b2042b86a8c183e9f39a713b48c'?'左移':''
      if(intrinsic){
        const count=intrinsic==='取随机数'?b:'位与 ('+b+', 31)'
        return part.slice(0,machine.index)+'返回 ('+intrinsic+' ('+a+', '+count+'))'
      }
    }
  }
  const input=/^\.参数\s+([\p{L}_][\p{L}\d_]*),\s*字节集\s*$/u.exec(lines[1]??'')
  const output=/^\.局部变量\s+([\p{L}_][\p{L}\d_]*),\s*整数型\s*$/u.exec(lines[2]??'')
  if(!input||!output)return part
  return lines.map(line=>line.split("'")[0].replace(/\s/g,'')==='置入代码({139,93,8,139,27,139,91,4,137,93,252})'
    ?output[1]+' = 取字节集长度 ('+input[1]+')':line).join('\n')
}

// Keep a buffer in the managed ABI when every use of a single-assignment
// local is a bounded operation. Never materialize a truncated native address.
// Only the known module's helpers have these verified pointer semantics.
function managedBuffers(body:string){
  const lines=body.split('\n')
  const urlEncoder=lines[0].startsWith('.子程序 编码_URL编码,')
  const id='[\\p{L}_][\\p{L}\\d_]*'
  const local=new Set(lines.map(s=>/^\.局部变量\s+([^,]+),\s*整数型/.exec(s)?.[1]))
  // A byte pointer followed exclusively by slice reads is an offset into
  // the original buffer. Retain the offset calculation at its original line.
  for(let i=0;i<lines.length;i++){
    const m=/^(\s*)([\p{L}_][\p{L}\d_]*) = 字节集_取指针 \(([\p{L}_][\p{L}\d_]*)\)((?: [+-] [\p{L}\d_]+)*)$/u.exec(lines[i])
    if(!m||!local.has(m[2]))continue
    const [,indent,ptr,buffer,offset]=m
    const ref=new RegExp('(?<![\\p{L}\\d_])'+ptr+'(?![\\p{L}\\d_])','u')
    const converted=new Map<number,string>()
    for(let j=i+1;j<lines.length;j++){
      const line=lines[j]
      if(!ref.test(line))continue
      const read=new RegExp('^(\\s*)RtlMoveMemory_整数传址1 \\(('+id+'), '+ptr+' \\+ ('+id+') - 1, ([\\p{L}\\d_ +\\-]+)\\)$','u').exec(line)
      if(read){
        converted.set(j,read[1]+read[2]+' = 取字节集数据 (取字节集中间 ('+buffer+', '+read[3]+', '+read[4]+') + {0,0,0,0}, #整数型, )')
        continue
      }
      if(!line.trim().startsWith('返回 (指针到字节集 ('+ptr+', ')){converted.clear();break}
      converted.set(j,line.replace('指针到字节集 ('+ptr+', ','取字节集中间 ('+buffer+', '+ptr+' + 1, '))
    }
    if(converted.size){
      lines[i]=indent+ptr+' = 0'+offset
      for(const [j,line] of converted)lines[j]=line
    }
  }
  const pointer=/^([\p{L}_][\p{L}\d_]*) = (?:取指针_字节集型|取指针字节集_) \(([\p{L}_][\p{L}\d_]*)\)$/u
  for(let i=0;i<lines.length;i++){
    const match=pointer.exec(lines[i].trim())
    if(!match||!local.has(match[1]))continue
    const [,ptr,bytes]=match
    const ref=new RegExp('(?<![\\p{L}\\d_])'+ptr+'(?![\\p{L}\\d_])','u')
    const replacements=new Map<number,string>()
    let valid=true
    for(let j=i+1;j<lines.length;j++){
      const line=lines[j].split("'")[0]
      if(!ref.test(line))continue
      // In a managed buffer, byte offsets become checked one-based indices.
      const write=new RegExp('^(\\s*)__set_byte \\('+ptr+', ('+id+'), ([\\p{L}\\d_\\[\\]]+)\\)$','u').exec(line)
      if(write&&!ref.test(write[3])){
        replacements.set(j,write[1]+bytes+'['+write[2]+' + 1] = '+write[3])
        continue
      }
      const percent=new RegExp('^(\\s*)('+id+') = \\2 \\+ sprintf(?:_Dll_0x[\\da-fA-F]+)? \\('+ptr+' \\+ \\2, “%%%02X”, ('+id+'\\['+id+'\\])\\)$','u').exec(line)
      if(percent){
        const [,indent,pos,value]=percent
        const digit=(v:string)=>'取代码 (“0123456789ABCDEF”, '+v+' + 1)'
        replacements.set(j,['37',digit('右移 ('+value+', 4)'),digit('位与 ('+value+', 15)')]
          .map((v,n)=>indent+bytes+'['+pos+' + '+(n+1)+'] = '+v)
          .concat(indent+pos+' = '+pos+' + 3').join('\n'))
        continue
      }
      const converted=line
        .replace(new RegExp('指针到字节集 \\('+ptr+', strlen \\('+ptr+'\\)\\)','u'),'取字节集左边 ('+bytes+', __ycLenA ('+bytes+'))')
        .replace(new RegExp('指针到字节集 \\('+ptr+', ('+id+')\\)','u'),'取字节集左边 ('+bytes+', $1)')
        .replace(new RegExp('指针_到短整数型_汇编 \\('+ptr+' \\+ ('+id+')\\)','u'),'取字节集数据 ('+bytes+', #短整数型, $1 + 1)')
        .replace('strlen ('+ptr+')','__ycLenA ('+bytes+')')
        .replace('lstrlenW ('+ptr+')','__ycLenW ('+bytes+')')
        .replace(ptr+' != 0 且 ','取字节集长度 ('+bytes+') > 0 且 ')
        .replace(new RegExp('(MultiByteToWideChar|WideCharToMultiByte) \\(('+id+'), 0, '+ptr+', -1, ','u'),'__yc$1 ($2, '+bytes+', ')
        .replace(new RegExp('(__ycWideCharToMultiByte \\('+id+', '+id+', )'+ptr+', ','u'),'$1'+bytes+', ')
      if(ref.test(converted)){valid=false;break}
      replacements.set(j,converted+lines[j].slice(line.length))
    }
    if(valid&&replacements.size){
      lines[i]=''
      for(const [j,line] of replacements)lines[j]=line
    }
  }
  return lines.map(line=>{
    if(line.includes('“')||line.includes("'"))return line
    return line.replace(/指针到文本 \(字节集_取指针 \(([\p{L}\d_]+)\)\)/gu,'取字节集数据 ($1, #文本型, )')
      .replace(/^(\s*)PathRemoveBlanksA \(取指针_字节集型 \(([\p{L}\d_]+)\)\)$/u,'$1$2 = 到字节集 (删首尾空 (到文本 ($2)))')
      .replace(/^(\s*[\p{L}\d_]+ = )到字节集 \((欲编码的文本)\)$/u,
        (raw,left,input)=>urlEncoder?left+'__ycAnsi ('+input+')':raw)
      .replace(/A2W_CP \(到字节集 \(([\p{L}\d_]+)\), #CP_gb2312\)/gu,'A2W_CP (__ycAnsi ($1), #CP_gb2312)')
      .replace(/lstrlenA \(取指针文本_ \(([\p{L}\d_]+)\)\)/gu,'__ycLenA (__ycAnsi ($1))')
      .replace(/lstrlenW \(取指针_字节集型 \(([\p{L}\d_]+)\)\)/gu,'__ycLenW ($1)')
      .replace(/(__ycMultiByteToWideChar \([^()]+, )取指针_字节集型 \(([\p{L}\d_]+)\)/gu,'$1$2')
  }).join('\n')
}

// Apply release-specific translations before resolving dependencies. Keep the
// original body whenever a translation does not recognize the declaration.
function adaptJingyi(part:string,name:string,owner=''){
  let text=adaptDialog(part,owner,name)
  text=adaptAudio(text,owner,name)
  text=adaptDatabase(text,owner,name)
  text=adaptLocalInfo(text,owner,name)
  text=adaptText(text,owner)
  text=adaptRegistry(text,owner,name)
  text=adaptLocalHtml(owner,name,text)
  if(owner){
    text=adaptEnumerate(name,text,owner)
    text=adaptShell(owner,name,adaptBitmap(owner,text))
    text=adaptBufferMethod(owner,name,text)
    text=adaptJobClass(owner,name,text)
    text=adaptEdit(owner,name,text)
    text=adaptAccessible(owner,name,text)
    text=adaptListView(owner,name,text)
    return adaptTree(owner,name,text)
  }
  text=adaptRar(name,adaptEnumerate(name,adaptSystem(name,adaptImage(name,text))))
  return portableBody(managedBuffers(adaptJob(name,adaptBuffer(name,adaptComRefs(name,text)))))
}

// Index declarations separately from bodies. Only the transitive closure of
// calls from the host project enters the native compiler's declaration pass.
export function sourceModule(source:{extension:'.e'|'.ec',snapshot:ReturnType<typeof parseNativeProjectSnapshot>,classNames:Set<string>,isJingyi1035:boolean},prefix:string,compat:Map<string,string>){
  const files=wizardProjectFiles(source.snapshot,source.extension)
  if(source.extension==='.ec'&&source.isJingyi1035)restoreHelperNames(files)
  return indexSourceFiles(files,source.classNames,prefix,compat,source.isJingyi1035)
}

// The distributed Jingyi module strips private names. Resolve only unique
// helper aliases from its own annotations and DLL entry points.
function restoreHelperNames(files:Record<string,string>){
  const aliases=new Map<string,string>()
  const seen=new Set<string>(),duplicates=new Set<string>()
  for(const [file,text] of Object.entries(files)){
    if(!/\.(eyc|ell)$/i.test(file))continue
    for(const [,name,rest] of text.matchAll(/^\.(?:子程序|DLL命令) ([^,\r\n]+)(.*)$/gm)){
      const alias=name.startsWith('_Sub_')?/_-@S<([\p{L}_][\p{L}\d_]*)>/u.exec(rest)?.[1]:
        name.startsWith('_Dll_')?rest.split(',')[3]?.trim().replace(/^@/,''):undefined
      const target=alias&&/^[\p{L}_][\p{L}\d_]*$/u.test(alias)?alias:name
      if(seen.has(target))duplicates.add(target)
      seen.add(target)
      if(target!==name)aliases.set(name,target)
    }
  }
  for(const [file,text] of Object.entries(files)){
    if(!/\.(eyc|ell)$/i.test(file))continue
    if(!/^\.(?:子程序|DLL命令) /m.test(text))continue
    files[file]=text.replace(/“[^”\n]*”|"[^"\n]*"|'[^\n]*|(?<![\p{L}\d_])_(?:Sub|Dll)_0x[\da-fA-F]+(?![\p{L}\d_])/gu,name=>{
      const target=aliases.get(name)
      if(target==='sprintf')return 'sprintf'+name
      return target&&!duplicates.has(target)?target:name
    })
  }
}

export function indexSourceFiles(files:Record<string,string>,classNames:Set<string>,prefix:string,compat=new Map<string,string>(),isJingyi1035=false,yc=false){
  const functions=new Map<string,Chunk>(),decls=new Map<string,Chunk[]>()
  const headers=new Map<string,string>()
  const methods=new Map<string,Map<string,Chunk>>()
  const add=(name:string,part:Chunk)=>{
    if(!decls.has(name))decls.set(name,[])
    decls.get(name)!.push(part)
  }
  if(isJingyi1035){
    for(const text of desktopImports.split(/^(?=\.DLL命令 )/m)){
      const name=text.split(',')[0].slice('.DLL命令 '.length)
      add(name,{file:'_ycDesktop.ell',text})
    }
  }
  for(const [file,raw] of Object.entries(files)){
    const text=raw.replace(/\r\n?/g,'\n')
    if(file.endsWith('.eyc')){
      const [header,...parts]=text.split(/^(?=\.子程序[ \t])/m)
      const owner=/^\.程序集\s+([^,\n]+)/m.exec(header)?.[1].trim()
      if(!owner)continue
      if(classNames.has(owner)){
        const table=new Map<string,Chunk>()
        for(const part of parts){
          const name=/^\.子程序\s+([^,\n]+)/.exec(part)?.[1].trim()
          if(name){
            // This legacy enumerator stores IUnknown in 32-bit locals. Keep
            // the actual field, index and return type but query inside the ABI.
            const cpu=isJingyi1035&&owner==='类_CPU信息'&&/“Select \* From Win32_Processor”/i.test(part)&&
              /^\.参数 CPU索引, (?:整数型)?, 可空/m.test(part)&&/COM_bstr_t \(“([A-Za-z0-9_]+)”\)/i.exec(part)
            if(cpu){
              const header=part.split('\n').slice(0,2)
              const op=header[0].split(',')[1].trim()==='文本型'?'__ycCpuText':'__ycCpuInt'
              table.set(name,{file,text:header.join('\n')+'\n返回 ('+op+' (“'+cpu[1]+'”, 选择 (是否为空 (CPU索引), 1, CPU索引)))\n'})
              continue
            }
            const text=isJingyi1035?adaptJingyi(part,name,owner)
              .replace(/查询类属性 \(“Select ([A-Za-z0-9_]+) From Win32_OperatingSystem”, “\1”\)/gi,'__ycLocalProperty (“$1”, “”)')
              .replace(/查询类属性 \(_格式化文本 \(硬盘名称\), “([A-Za-z0-9_]+)”\)/g,'__ycLocalProperty (“$1”, 选择 (硬盘名称 = “”, “ ”, 硬盘名称))'):part
            const reason=isJingyi1035?(listViewUnavailable(owner,name)??treeUnavailable(owner,name)??
              (owner==='类_内存'&&name==='读代码_字节集'?'地址表达式需要外部指针，受管缓冲区只支持明确的本地地址和长度':undefined)):undefined
            const database=isJingyi1035&&owner==='类_ODBC数据库'?{name,original:part}:undefined
            table.set(name,{file,text,database,unavailable:reason&&owner+'.'+name+'：'+reason})
          }
        }
        methods.set(file,table)
        let classHeader=header
        if(isJingyi1035){
          classHeader=adaptText(header,owner)
          if(owner==='类_时钟')classHeader=classHeader.replace(/^\.程序集变量 集_程序指针,.*$/gm,'')
          if(owner==='类_任务栏自身')classHeader+='\n.程序集变量 _ycTaskId, 整数型\n'
          if(owner==='类_通用对话框')classHeader+='\n.程序集变量 _ycPresetEnabled, 逻辑型\n'
          if(owner==='类_任务栏')classHeader+='\n.程序集变量 _ycTaskShortcut, 整数型\n'
          if(owner==='外部超级列表框')classHeader=classHeader.replace(/^\.程序集变量 集_(外部控件操作|进程句柄),.*$/gm,'')
        }
        add(owner,{file,text:classHeader})
        continue
      }
      headers.set(file,header)
      for(const part of parts){
        const name=/^\.子程序\s+([^,\n]+)/.exec(part)?.[1].trim()
        if(!name||name==='_启动子程序')continue
        const body=compat.get(name)??(isJingyi1035?adaptJingyi(part,name):part)
        // These self-contained adapters don't use original assembly globals.
        // In particular, unrelated class initializers and destructors must
        // not be linked when a project only requests a byte buffer.
        if(isJingyi1035&&(declaredDllCalls.has(name)||['程序_取参数个数','取指针地址_子程序指针','程序_取子程序地址'].includes(name)||localInterface(name)||needsBufferContract(name))){
          const arityFile='_ycCallbackInfo.eyc'
          headers.set(arityFile,'.版本 2\n.程序集 _ycCallbackInfo\n')
          functions.set(name,{file:arityFile,text:body,owner:'_ycCallbackInfo'})
        }else functions.set(name,{file,text:body,owner})
      }
    }else if(/\.(edt|egv|ell|ecs)$/.test(file)){
      for(const part of text.split(/^(?=\.(?:数据类型|全局变量|DLL命令|常量|长文本常量)[ \t])/m)){
        const name=/^\.\S+\s+([^,\n]+)/.exec(part)?.[1].trim()
        if(name&&!part.startsWith('.版本'))add(name,{file,text:part})
      }
    }else if(/^资源_.+\.bin$/.test(file))add(file.slice(3,-4),{file,text:raw})
  }
  const queue=new Set<Chunk>()
  function select(name:string){
    const item=functions.get(name)
    if(item)queue.add(item)
    else for(const d of decls.get(name)??[])queue.add(d)
    return item?prefix+name:name
  }
  const calls=new Set<string>()
  function useMethod(name:string){
    calls.add(name)
  }
  function emit(sources:Map<string,string>,resources:Map<string,Buffer>,legacyFiles=new Set<string>()){
    const result=new Map<string,string[]>()
    const active=new Set<string>()
    const internalCalls=new Set<string>()
    const dbMode=databaseMode(calls)
    function activate(name:string){
      if(calls.has(name))return
      calls.add(name)
      for(const file of active){
        const method=methods.get(file)?.get(name)
        if(method)queue.add(method)
      }
    }
    function rewrite(body:string,file:string){
      // Documentation columns and comments aren't references.
      return body.split('\n').map(line=>{
        const fields=/^\.(\S+)\s/.exec(line)?.[1]
        if(fields&&['局部变量','程序集变量','全局变量','参数','子程序','成员','DLL命令','程序集','数据类型'].includes(fields)){
          const type=line.split(',')[1]?.trim()
          if(type)for(const d of decls.get(type)??[])if(/\.(edt|eyc)$/.test(d.file))queue.add(d)
          return line
        }
        if(!file.endsWith('.eyc'))return line
        const stripped=line.replace(/“[^”\n]*”|"[^"\n]*"|'[^\n]*/g,'')
        for(const m of stripped.matchAll(namePattern)){
          const id=m[0],before=stripped[m.index!-1]
          if(before==='.'||before==='。'||before==='．'){
            if(/^\s*[(（]/.test(stripped.slice(m.index!+id.length)))activate(id)
            continue
          }
          for(const d of decls.get(id)??[]){
            if(before==='#'?/\.(ecs|bin)$/.test(d.file):d.file.endsWith('.egv'))queue.add(d)
          }
        }
        return line.replace(references,(raw,addr,name)=>{
          const id=addr||name
          if(!id)return raw
          if(methods.get(file)?.has(id)){activate(id);return raw}
          for(const d of decls.get(id)??[])if(d.file.endsWith('.ell'))queue.add(d)
          const callee=functions.get(id)
          if(callee&&isJingyi1035&&(declaredDllCalls.has(id)||id==='取指针地址_子程序指针'||id==='程序_取子程序地址')){
            queue.clear()
            calls.clear()
            throw Error(file+'：'+id+' 仅支持工程内声明，不能用于模块内部的动态地址调用')
          }
          const needsShell=(id==='系统_取DOS执行结果'&&line!==systemInfoCall)||id==='系统_取DOS执行结果T'
          if(callee&&isJingyi1035&&(needsBufferContract(id)||localInterface(id)||needsShell)){
            queue.clear()
            calls.clear()
            if(needsShell)throw Error(file+'：原模块需要命令解释器，控制台接口只接受本地可执行文件的绝对路径')
            if(localInterface(id))throw Error(file+'：'+id+' 需要本线程登记的 COM 接口编号，不能直接调用原始接口地址')
            throw Error(file+'：'+id+' 只支持本地缓冲区，原模块内部调用需要单独适配地址来源和写回方式')
          }
          if(callee&&callee.file!==file)internalCalls.add(prefix+id)
          return callee?(addr?'&':'')+select(id):raw
        })
      }).join('\n')
    }
    for(const item of queue){
      if(item.unavailable){
        queue.clear()
        calls.clear()
        throw Error(item.unavailable)
      }
      const {file,owner,database}=item
      const mode=database&&dbMode(database.name)
      if(mode==='conflict'){
        queue.clear()
        calls.clear()
        throw Error('类_ODBC数据库：旧版 SQL 枚举与托管数据接口不能混用，原始 ODBC 句柄与连接编号不兼容')
      }
      const text=database&&mode==='legacy'?database.original:item.text
      if(file.endsWith('.bin')){
        const name=file.slice(3,-4)
        if(resources.has(name))throw Error('模块资源重名 '+name)
        resources.set(name,Buffer.from(text,'hex'))
        continue
      }
      if(!result.has(file)){
        const table=methods.get(file)
        if(table){
          active.add(file)
          for(const [name,part] of table)if(name==='_初始化'||name==='_销毁'||calls.has(name))queue.add(part)
        }
        result.set(file,[headers.has(file)?rewrite(headers.get(file)!,file):file.endsWith('.eyc')?'':yc&&/^\s*\.版本\s+3\b/m.test(files[file])?'.版本 3':'.版本 2'])
      }
      if(isJingyi1035&&file==='_ycCallbackInfo.eyc'&&/^\.子程序 程序_(调用DLL命令|取函数地址_API),/.test(text)){
        const generated=declaredDllBody(text,prefix,sources,legacyFiles,select)
        result.get(file)!.push(generated.replace(/^\.子程序 /,'.子程序 '+prefix))
        continue
      }
      const body=owner?text.replace(/^\.子程序\s+([^,\n]+)/,'.子程序 '+prefix+'$1'):text
      result.get(file)!.push(rewrite(body,file))
    }
    queue.clear()
    calls.clear()
    const linked=new Map<string,string>()
    for(const [file,parts] of result){
      if(sources.has(prefix+file))throw Error('模块文件重名 '+file)
      if(!yc)legacyFiles.add(prefix+file)
      // EC may omit the private method reference table. Only elevate
      // namespaced helpers actually called from another assembly.
      const text=parts.join('\n')
      linked.set(prefix+file,headers.has(file)?text.replace(/^\.子程序 ([^,\n]+)(?:,([^,\n]*)(?:,([^,\n]*))?)?/gm,
        (line,name,type,visibility)=>internalCalls.has(name)&&!visibility?.trim()
          ?'.子程序 '+name+','+(type??'')+', 工程内':line):text)
    }
    if([...linked.values()].some(text=>/\)\.[\p{L}\w]+\s*\(/u.test(text)))
      lowerComChains(linked,[adapters.krnln])
    for(const [path,source] of linked)sources.set(path,source)
  }
  return {select,emit,useMethod,has:(name:string)=>functions.has(name)||decls.has(name)}
}
