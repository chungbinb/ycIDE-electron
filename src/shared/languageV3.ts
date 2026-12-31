import { codeOnly } from './sourceSegments'
export {codeOnly} from './sourceSegments'
import {addressBindings} from './addressBindings'
import { lowerAddressStorage, type Storage } from './addressStorage'
import { parseSourceVersion } from './languageVersion'

export const v3Commands = ['取高精度时间戳','取高精度计时','取计时频率','取处理器信息','取处理器特性','取指针大小','取数据类型大小','取成员偏移','字节序转换']
export type CompileEnv = {arch:string;cpp?:boolean;staticLink?:boolean;debug?:boolean;platform?:string}
export type Problem={file:string;line:number;column:number;message:string;code:string}
export function environment(env:CompileEnv): Record<string,number>{
  return {目标架构:env.arch==='x86'?1:env.arch==='x64'?2:3,架构_x86:1,架构_x64:2,架构_ARM64:3,
    目标系统:env.platform==='linux'?2:env.platform==='macos'?3:1,系统_Windows:1,系统_Linux:2,系统_macOS:3,
    指针大小:env.arch==='x86'?4:8,静态编译:Number(!!env.staticLink),调试模式:Number(!!env.debug),
    处理器_名称:1,处理器_厂商:2,处理器_架构:3,处理器特性_SSE2:10,处理器特性_AVX:39,处理器特性_AVX2:40}
}
function condition(source:string,values:Record<string,number>){
  const parts=source.match(/#[\p{L}\d_]+|\d+|>=|<=|!=|==|[()（）><＝=≥≤≠]|[真假且或非]|[^\s]/gu)??[]
  if(parts.length>256)throw Error('编译条件过长')
  let pos=0
  const atom=():number=>{
    const t=parts[pos++]
    if(t==='非')return Number(!atom())
    if(t==='('||t==='（'){
      const n=or()
      if(![')','）'].includes(parts[pos++]))throw Error('编译条件缺少右括号')
      return n
    }
    if(t==='真'||t==='假')return Number(t==='真')
    if(t?.startsWith('#')&&Object.prototype.hasOwnProperty.call(values,t.slice(1)))return values[t.slice(1)]
    if(/^\d+$/.test(t))return Number(t)
    throw Error('无效的编译条件或常量 '+(t??''))
  }
  const compare=()=>{
    const l=atom(),op=parts[pos]
    if(!['=','＝','==','≠','!=','>','<','≥','≤','>=','<='].includes(op))return l
    pos++
    const r=atom()
    return Number(op==='>'?l>r:op==='<'?l<r:op==='≥'||op==='>='?l>=r:op==='≤'||op==='<='?l<=r:op==='!='||op==='≠'?l!==r:l===r)
  }
  const and=()=>{let n=compare();while(parts[pos]==='且'){pos++;const r=compare();n=Number(!!n&&!!r)}return n}
  const or=():number=>{let n=and();while(parts[pos]==='或'){pos++;const r=and();n=Number(!!n||!!r)}return n}
  const result=or()
  if(pos!==parts.length)throw Error('编译条件中存在多余内容')
  return !!result
}

// Only rewrite code, never string literals, comments or embedded source in long text constants.
export function inlineBytes(literal: string): number[] | undefined {
  const body = /^\s*\{([^{}]*)\}\s*$/.exec(literal)?.[1]
  if (!body) return
  const bytes: number[] = []
  for (const part of body.split(/[,，]/)) {
    const token = part.trim()
    if (!/^\d+$/.test(token) || Number(token) > 255) return
    bytes.push(Number(token))
  }
  return bytes
}

// These complete legacy functions return a boxed long on the native backend.
export function legacyTimerBytes(arch: string) {
  return arch === 'x86' ? '15,49,201,195' : '15,49,72,193,226,32,72,9,208,195'
}

export function selectSource(file:string,source:string,env:CompileEnv,report:(p:Problem)=>void){
  const v3=parseSourceVersion(source).version===3
  const values=environment(env)
  const stack:{active:boolean;match:boolean;other:boolean;line:number}[]=[]
  let active=true,quote=''
  const lines=source.split(/\r\n?|\n/)
  const selected:string[]=[]
  const ownInsert = /^\s*\.(?:子程序|DLL命令)\s+置入代码(?:[,，\s]|$)/m.test(source)
  const timers: number[] = []
  const transform=(raw:string,i:number)=>{
    const problem=(message:string,code='version.feature')=>report({file,line:i+1,column:raw.search(/\S/)+1,message,code})
    if(quote){if(raw.includes(quote))quote='';return active?raw:''}
    const literal=/^\s*\.长文本常量\s+[^,，]+[,，]\s*(["“])(.*)$/.exec(raw)
    if(literal){const close=literal[1]==='"'?'"':'”';if(!literal[2].includes(close))quote=close;return active?raw:''}
    const directive=/^\s*\.(如果编译结束|如果编译|否则编译)(?=\s|[（(']|$)([^']*)/.exec(raw)
    if(directive){
      if(!v3){problem('条件编译需要 .版本 3');return ''}
      const [,kind,expr]=directive
      if(kind==='如果编译'){
        let match=false
        try{match=condition(expr,values)}catch(e){problem((e as Error).message)}
        stack.push({active,match,other:false,line:i+1})
        active=active&&match
      }else{
        if(expr.trim())problem(kind+' 后不能有表达式')
        const top=stack[stack.length-1]
        if(!top)problem('缺少对应的 .如果编译')
        else if(kind==='否则编译'){
          if(top.other)problem('重复的 .否则编译')
          top.other=true
          active=top.active&&!top.match
        }else{active=top.active;stack.pop()}
      }
      return ''
    }
    if(!active)return ''
    const insert=/^(\s*置入代码\s*[(（]\s*\{\s*)(?:\[([^\]]*)\]\s*)?/i.exec(raw)
    if (insert && !ownInsert) {
      const arch=(insert[2]??'x86').trim().toLowerCase()
      if(!['x86','x64'].includes(arch))problem(arch==='arm64'?'置入代码 [ARM64] 已预留，当前尚不支持':'置入代码架构无效，请使用 [x86] 或 [x64]','arch.invalid')
      else if(arch!==env.arch)problem('置入代码'+(insert[2]===undefined?'默认':'声明为')+arch+'，目标为 '+env.arch+'。请使用置入代码 ({['+env.arch+'] …}) 并提供对应实现，不能仅修改标识。','arch.mismatch')
      const clean=insert[1]+raw.slice(insert[0].length)
      const literal = /^\s*置入代码\s*[(（]\s*(\{[^{}]*\})\s*[)）]\s*(?:'.*)?$/.exec(clean)
      const bytes = literal && inlineBytes(literal[1])
      if (!bytes) {
        problem('置入代码需要非空字节集，每个字节须为 0～255 的整数')
        return clean
      }
      if (env.cpp && bytes.join(',') === legacyTimerBytes(arch)) timers.push(i)
      return clean
    }
    if(!v3)return raw
    return codeOnly(raw,s=>s.replace(/#([\p{L}\d_]+)/gu,(whole,key)=>Object.prototype.hasOwnProperty.call(values,key)?String(values[key]):whole))
  }
  lines.forEach((raw,i)=>selected.push(transform(raw,i)))
  // Match only a complete timer leaf after conditional branches have been removed.
  if (timers.length) {
    const code = selected.map(line => line.split("'")[0].trim())
    for (const i of timers) {
      let before = i - 1, after = i + 1
      while (before >= 0 && !code[before]) before--
      if (!/^\.子程序\s+[^,，]+[,，]\s*长整数型(?:[,，\s]|$)/.test(code[before] ?? '')) continue
      while (after < code.length && !code[after]) after++
      if (/^\.?返回\s*[(（]\s*0\s*[)）]$/.test(code[after] ?? '')) {
        after++
        while (after < code.length && !code[after]) after++
      }
      if (after === code.length || /^\.(子程序|程序集)\s/.test(code[after])) selected[i] = '返回 (__ycTimerRead ())'
    }
  }
  for(const top of stack)report({file,line:top.line,column:1,code:'version.condition',message:'缺少 .如果编译结束'})
  return selected.join('\n')
}

const declaration=/^(\s*\.(?:参数|局部变量|全局变量|程序集变量|成员|子程序|DLL命令)\s+[^,，'"]+[,，]\s*)指针型(?=\s*[,，']|\s*$)/
export function prepareSources(files:Iterable<[string,string]>,env:CompileEnv,report:(p:Problem)=>void){
  const sources=new Map<string,string>()
  const ptr=env.arch==='x86'?4:8
  const sizes:Record<string,number>={字节型:1,短整数型:2,整数型:4,逻辑型:4,小数型:4,长整数型:8,双精度小数型:8,日期时间型:8,指针型:ptr,子程序指针:ptr,文本型:ptr,字节集:ptr}
  type Field={name:string;type:string;count:number;array:boolean;ref:boolean}
  const records=new Map<string,Field[]>()
  const v3=new Set<string>()
  for(const [file,raw] of files){
    const text=selectSource(file,raw,env,report)
    const enabled=parseSourceVersion(raw).version===3
    if(enabled)v3.add(file)
    let fields:Field[]|undefined
    sources.set(file,text.split('\n').map(line=>{
      if(/\.ecs$/i.test(file))return line
      const def=/^\s*\.(数据类型|成员)\s+([^']+)/.exec(line)
      if(def){
        const [name,type,flags,len]=def[2].split(/[,，]/).map(s=>s.trim())
        if(def[1]==='数据类型'){fields=[];records.set(name,fields)}
        else fields?.push({name,array:!!len,ref:flags==='传址'||flags==='参考',type:type||'整数型',count:len?Number(len.replace(/["“”]/g,'')):1})
      }
      if(!enabled)return line
      return line.replace(declaration,'$1'+(ptr===8?'长整数型':'整数型'))
    }).join('\n'))
  }
  function layout(name:string,seen=new Set<string>()):{size:number;align:number;offsets:Map<string,number>}{
    const offsets=new Map<string,number>()
    if(name==='对象'||name==='变体型')return {size:ptr===4?16:24,align:8,offsets}
    if(Object.prototype.hasOwnProperty.call(sizes,name))return {size:sizes[name],align:sizes[name],offsets}
    const fields=records.get(name)
    if(!fields||seen.has(name)||seen.size>64)throw Error('无法计算类型布局「'+name+'」')
    seen.add(name)
    let size=0,align=1
    for(const f of fields){
      const indirect=f.ref || f.type==='对象' || f.type==='变体型' || (f.array && f.count===0)
      const item=layout(indirect?'指针型':f.type,seen)
      size=Math.ceil(size/item.align)*item.align
      offsets.set(f.name,size)
      size+=item.size*(indirect?1:f.count)
      align=Math.max(align,item.align)
      if(!Number.isSafeInteger(size)||size>2147483647||(!indirect&&f.count<1))throw Error('不支持此数组布局')
    }
    seen.delete(name)
    return {size:Math.ceil(size/align)*align,align,offsets}
  }
  for(const file of v3){
    if(!/\.(eyc|ecc)$/i.test(file))continue
    const text=sources.get(file)!
    const short=new Set<string>()
    sources.set(file,text.split('\n').map((line,i)=>{
      if(/^\s*\.子程序\s/.test(line))short.clear()
      const narrow=/^\s*\.(?:局部变量|参数|程序集变量|全局变量)\s+([^\s,，]+)\s*[,，]\s*短整数型/.exec(line)
      if(narrow)short.add(narrow[1])
      if(/^\s*\.(?:子程序|程序集|局部变量|参数|程序集变量|全局变量)\s/.test(line))return line
      return codeOnly(line,s=>s.replace(/(?<![\p{L}\d_.])(取指针大小|取数据类型大小|取成员偏移|字节序转换)\s*[(（]([^()（）]*)[)）]/gu,(whole,cmd,args)=>{
        const [name,member,extra]=args.split(/[,，]/).map((a:string)=>a.trim())
        if(cmd==='字节序转换')return short.has(name)?whole.replace(cmd,'__ycSwap16'):whole
        try{
          if(cmd==='取指针大小'&&!args.trim())return String(ptr)
          if(cmd==='取数据类型大小'&&member===undefined)return String(layout(name).size)
          if(cmd==='取成员偏移'&&member&&extra===undefined){
            let offset=0, owner=name
            const path=member.split(/\s*\.\s*/)
            for(const [index,part] of path.entries()){
              const field=records.get(owner)?.find(f=>f.name===part)
              const delta=layout(owner).offsets.get(part)
              if(!field||delta===undefined)throw Error('找不到成员「'+member+'」')
              if(index+1<path.length&&(field.ref||field.array))throw Error('不能跨引用或数组计算成员偏移')
              offset+=delta
              owner=field.type
            }
            return String(offset)
          }
          throw Error(cmd+' 参数无效')
        }catch(e){report({file,line:i+1,column:line.indexOf(whole)+1,code:'version.layout',message:(e as Error).message});return whole}
      }))
    }).join('\n'))
  }
  if (![...sources.values()].some(s=>/取变量(?:数据)?地址/.test(s)))return sources
  const managed = new Set(['文本型','字节集','对象','变体型'])
  for (let previous = 0; previous !== managed.size;) {
    previous = managed.size
    for (const [name, fields] of records) {
      if (fields.some(field => field.ref || (field.array && field.count===0) || managed.has(field.type))) managed.add(name)
    }
  }
  const bindings=addressBindings(sources,new Set(records.keys()),managed,records)
  const globals = new Map<string,Storage>()
  let unit = 0
  const units=[...sources].filter(([file])=>/\.(eyc|ecc|egv)$/i.test(file))
  units.sort(([a],[b])=>Number(/\.egv$/i.test(b))-Number(/\.egv$/i.test(a)))
  for(const [file,text] of units) {
    if(!bindings.has(file)&&!globals.size)continue
    let prefix: string
    do { prefix = '__ycStorage' + (++unit) + '_' } while (text.includes(prefix))
    sources.set(file, lowerAddressStorage(file,text,prefix,ptr,records,sizes,layout,report,bindings.get(file)??new Map(),globals,!!env.cpp))
  }
  return sources
}
