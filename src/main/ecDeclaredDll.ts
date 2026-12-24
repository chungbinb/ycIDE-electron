import { readDllCommands, type DllCommand } from './compilers/native/dll'

export const declaredDllCalls = new Set(['程序_调用DLL命令','程序_取函数地址_API'])

// The original EC resolves arbitrary symbols at runtime and passes integer
// addresses. Instead compile ordinary calls to project imports. Only bind DLLs
// and exports named in the host so that unused declarations are not loaded.
export function declaredDllBody(part:string,prefix:string,sources:Map<string,string>,legacy:Set<string>,select:(name:string)=>string){
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)throw Error('缺少 DLL 调用声明')
  const lookup=header.startsWith('.子程序 程序_取函数地址_API,')
  const dlls=new Map<string,DllCommand>()
  const literals=new Set<string>()
  for(const [path,source] of sources){
    if(legacy.has(path))continue
    if(/\.ell$/i.test(path))readDllCommands(path,source,dlls)
    else if(/\.eyc$/i.test(path))for(const m of source.matchAll(/“([^”\n]*)”|"([^"\n]*)"|'[^\n]*/g)){
      const value=m[1]??m[2]
      if(value)literals.add(value.toLowerCase())
    }
  }
  const lines=[header],helpers:string[]=[]
  const seen=new Set<string>()
  for(const [alias,dll] of dlls){
    const name=dll.dll.toLowerCase(),entry=dll.entry
    const n=dll.params.length
    if(!literals.has(name)||!literals.has(entry.toLowerCase())||
       !/^[\p{L}\p{N}_.-]+\.dll$/u.test(name)||!/^[\w@$?]+$/.test(entry)||
       dll.staticFiles||dll.result!=='整数型'||n>(lookup?5:15)||
       dll.params.some(p=>p.ref||p.array||p.type!=='整数型'))continue
    const id=name+'/'+entry
    if(seen.has(id))throw Error('DLL 导出声明不唯一 '+id)
    seen.add(id)
    const [moduleArg,entryArg]=lookup?['参_模块名','参_命令名']:['DLL路径','函数名称']
    const conditions=['到小写 ('+moduleArg+') = “'+name+'”',entryArg+' = “'+entry+'”']
    const args=dll.params.map((_,i)=>'参数'+(i+1))
    if(lookup){
      const target=prefix+'_dllExport'+seen.size
      const remember=select('程序_取子程序地址')
      lines.push('.如果真 ('+conditions.join(' 且 ')+')','    返回 ('+remember+' (&'+target+'))','.如果真结束')
      helpers.push('.子程序 '+target+', 整数型',...args.map(a=>'.参数 '+a+', 整数型'),'返回 ('+alias+' ('+args.join(', ')+'))')
    }else{
      for(let i=0;i<15;i++){
        if(i<n&&dll.params[i].optional)continue
        conditions.push('是否为空 (参数'+(i+1)+') = '+(i<n?'假':'真'))
      }
      lines.push('.如果真 ('+conditions.join(' 且 ')+')','    返回 ('+alias+' ('+args.join(', ')+'))','.如果真结束')
    }
  }
  return [...lines,lookup?'返回 (0)':'返回 (-1)',...helpers,''].join('\n')
}
