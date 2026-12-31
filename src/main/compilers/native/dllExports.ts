import { importNameBytes } from './pe'
import type { NativeFunction } from './ir'

export function cEntrySource(fn: NativeFunction, symbol: (name:string)=>string, alias: string, form?: string): string {
  const params:string[]=[],args:string[]=[],setup:string[]=[],writeback:string[]=[]
  const version=fn.name==='GetExtensionVersion'
  const request=fn.name==='HttpExtensionProc'
  const terminate=fn.name==='TerminateExtension'
  if(terminate&&!fn.parameters.length)params.push('DWORD flags')
  let self=0
  for(const [j,p] of fn.parameters.entries()){
    const a='a'+j
    const field=p.name.startsWith('$self.')
    if((p.recordName&&!field)||p.array||p.generic||p.type==='object'||p.type==='bytes'||p.name.startsWith('$return.'))
      throw Error(fn.location+' DLL 导出不支持此参数 '+p.name)
    if(field){
      if(!self)params.push('W *instance')
      args.push('(W)(instance+'+(self++)+')')
      continue
    }
    const type=p.procedure||((version||request)&&j===0)?'W':p.type==='real'?'double':p.type==='long'?'long long':p.type==='text'?'const char*':'int'
    if(p.byRef&&p.type==='text')throw Error(fn.location+' DLL 文本传址需要明确缓冲区大小')
    params.push(type+(p.byRef?'* ':' ')+a)
    const raw=p.byRef?'*'+a:a
    const box=p.type==='real'?'num':p.type==='long'?'lng':undefined
    if(p.byRef){
      setup.push('if(!'+a+')RaiseException(ERROR_INVALID_PARAMETER,EXCEPTION_NONCONTINUABLE,0,NULL);W local'+j+'='+(box?box+'('+raw+')':raw)+';')
      args.push('(W)&local'+j)
      writeback.push('*'+a+'='+(box?(p.type==='real'?'real':'integer')+'(local'+j+')':'(int)local'+j)+';')
      if(box)writeback.push('release((void*)local'+j+');')
    }else args.push(box?box+'('+a+')':p.type==='text'?'readString((void*)'+a+',0)':a)
    if(p.optional)throw Error(fn.location+' DLL 导出参数不能标记为可空')
  }
  if(self)setup.push('if(!instance)RaiseException(ERROR_INVALID_PARAMETER,EXCEPTION_NONCONTINUABLE,0,NULL);')
  const type=fn.resultType
  if(type==='bytes'||type==='object')throw Error(fn.location+' DLL 不能直接返回托管对象')
  const ret=type==='text'?'const char*':type==='real'?'double':type==='long'?'long long':type?'int':'void'
  const result=type==='text'?'static _Thread_local char* last;free(last);last=dllString(v,0);release((void*)v);return last;':type==='real'||type==='long'?ret+' out='+(type==='real'?'real':'integer')+'(v);release((void*)v);return out;':type?'return (int)v;':''
  const storage = form === undefined ? '__declspec(dllexport) ' : 'static '
  const init = form === undefined ? 'if(!ensureReady())return'+(type?' 0':'')+';' : ''
  return storage+ret+' WINAPI '+alias+'('+(params.join(',')||'void')+'){'+init+setup.join('')+
    'W v='+symbol(fn.name)+'('+(form ?? 'NULL')+args.map(s=>','+s).join('')+');'+writeback.join('')+result+'}\n'
}

// The linker decorates stdcall symbols on i686. Reserve ordered ASCII names
// and replace only their entries in the PE export name table after linking.
// GetProcAddress expects the actual GBK bytes for legacy Chinese clients.
export function dllExports(functions: NativeFunction[], symbol:(name:string)=>string) {
  const list=functions.filter(f=>f.exported).map(fn=>({fn,name:importNameBytes(fn.exportName??fn.name)}))
  list.sort((a,b)=>Buffer.compare(a.name,b.name))
  if(!list.length)throw Error('动态链接库没有公开子程序')
  const names=new Map<string,Buffer>()
  let source=''
  for(const [i,{fn,name}] of list.entries()){
    if(i&&name.equals(list[i-1].name))throw Error('DLL 导出名重复 '+fn.name)
    const alias='ycExport'+String(i).padStart(6,'0')+'_'+ 'x'.repeat(name.length)
    names.set(alias,name)
    source += cEntrySource(fn, symbol, alias)
  }
  return {source,finish(image:Buffer){
    const pe=image.readUInt32LE(60),opt=pe+24,start=opt+image.readUInt16LE(pe+20)
    if(!(image.readUInt16LE(pe+22)&0x2000))throw Error('输出不是 DLL')
    function offset(rva:number){
      for(let j=0;j<image.readUInt16LE(pe+6);j++){
        const s=start+j*40,d=rva-image.readUInt32LE(s+12)
        if(d>=0&&d<image.readUInt32LE(s+16))return image.readUInt32LE(s+20)+d
      }
      throw Error('DLL 导出表地址无效')
    }
    const dir=offset(image.readUInt32LE(opt+(image.readUInt16LE(opt)===267?96:112)))
    const entries=offset(image.readUInt32LE(dir+32))
    if(image.readUInt32LE(dir+24)!==names.size)throw Error('DLL 导出数量不符')
    for(let i=0;i<names.size;i++){
      const pos=offset(image.readUInt32LE(entries+i*4)),end=image.indexOf(0,pos)
      const alias=image.toString('ascii',pos,end).replace(/^_/,'').replace(/@\d+$/,'')
      const name=names.get(alias)
      if(!name||name!==list[i].name||name.length>end-pos)throw Error('DLL 导出名不符 '+alias)
      image.fill(0,pos,end);name.copy(image,pos)
    }
    return image
  }}
}
