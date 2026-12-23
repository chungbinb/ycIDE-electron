import type { NativeWindow } from './ir'
import type { Library, Method } from './bridge'

// Materialize the intermediate COM references in the current procedure. Quoted
// arguments and comments are opaque, including parentheses inside SQL text.
function mask(line:string):string{
  return line.replace(/“[^”]*”|"[^"]*"|'.*$/g, token=>' '.repeat(token.length))
}
export function lowerComChains(sources:Map<string,string>, libraries:Library[], windows:NativeWindow[] = []) {
  const methods=new Map<string,Method>()
  const owners=new Set<string>()
  for(const lib of libraries){
    Object.keys(lib.constructors).forEach(name=>owners.add(name))
    for(const method of lib.methods)methods.set(method.owner+'.'+method.name,method)
  }
  const declarations=/^\.(?:程序集变量|全局变量|参数|局部变量)\s+([\w\p{L}]+)\s*,\s*([\w\p{L}]+)/u
  const globals=new Map<string,string>()
  const returns=new Map<string,string>()
  if(owners.has('变体型'))returns.set('__ycLocalProperty','变体型')
  for(const text of sources.values())for(const m of text.matchAll(/^\.子程序\s+([\w\p{L}]+)\s*,[ \t]*([\w\p{L}]+)/gmu)){
    if(owners.has(m[2]))returns.set(m[1],m[2])
  }
  for(const text of sources.values())for(const line of text.split(/\r?\n/)){
    const decl=declarations.exec(line)
    if(decl && line.startsWith('.全局变量'))globals.set(decl[1],decl[2])
  }
  for(const [file,text] of sources){
    if(!file.toLowerCase().endsWith('.eyc'))continue
    const blocks=text.split(/(?=^\.子程序\s)/m)
    let serial=0
    const module=new Map(globals)
    for(const form of windows){
      if(form.sourceFile && file.toLowerCase()!==form.sourceFile.toLowerCase())continue
      for(const control of form.controls)if(control.adapter && libraries.some(lib=>lib.surfaces?.[control.adapter!.type]))
        module.set(control.name,control.adapter.type)
    }
    const output=blocks.map((block,index)=>{
      const lines=block.split(/\r?\n/)
      const scope=index?new Map(module):module
      let at=1
      for(const [i,line] of lines.entries()){
        const decl=declarations.exec(line)
        if(decl){scope.set(decl[1],decl[2]);at=i+1}
      }
      if(!index)return block
      const refs=new Set<string>()
      const temps:string[]=[]
      for(let i=at;i<lines.length;i++){
        let line=lines[i]
        const transfer=/^\s*([\p{L}\w]+)\.取接口\s*\((.*),\s*\)/u.exec(line)
        if(transfer && owners.has(scope.get(transfer[2].split('.')[0])??'')){
          refs.add(transfer[1]);line=transfer[1]+' = '+transfer[2]+'.取COM引用 ()'
        }
        const prep:string[]=[]
        for(let depth=0;depth<32;depth++){
          const plain=mask(line)
          let changed=false
          for(const m of plain.matchAll(/([\p{L}\w]+)(?:\.([\p{L}\w]+))?\s*\(/gu)){
            const type=m[2]?methods.get(scope.get(m[1])+'.'+m[2])?.ret:returns.get(m[1])
            if(!type||!owners.has(type))continue
            let start=m.index!
            const owner=/[\p{L}\w]+\.$/u.exec(plain.slice(0,start))
            if(owner)start-=owner[0].length
            let pos=m.index!+m[0].length, level=1
            while(level && pos<plain.length){
              if(plain[pos]==='(')level++
              if(plain[pos]===')')level--
              pos++
            }
            if(level || plain[pos]!=='.')continue
            let name:string
            do{name='__ycCOM'+(++serial)}while(text.includes(name))
            scope.set(name,type)
            temps.push('.局部变量 '+name+', '+type)
            prep.push(name+' = '+line.slice(start,pos))
            line=line.slice(0,start)+name+line.slice(pos)
            changed=true
            break
          }
          if(!changed)break
        }
        const from=/^\s*([\p{L}\w]+)\.取对象\s*\(([\p{L}\w]+),\s*\)/u.exec(line)
        if(from && owners.has(scope.get(from[1])??'')){
          refs.add(from[2]);line=from[2]+' = '+from[1]+'.取COM引用 ()'
        }
        if(/\.LoadFromVariant\s*\(/.test(mask(line)))line=line.replace(/(\.LoadFromVariant\s*\(\s*[\p{L}\w]+)\.读\s*\(/u,'$1.读字节集 (')
        lines[i]=line
        if(prep.length){
          if(/^\s*\.判断循环首\s*\(/.test(line)){
            const condition=line.slice(0,mask(line).trimEnd().length).replace(/^\s*\.判断循环首\s*/,'')
            lines[i]=['.判断循环首 (真)',...prep,'.如果真 (取反 '+condition+')','跳出循环 ()','.如果真结束'].join('\n')
          }else lines[i]=[...prep,line].join('\n')
        }
      }
      const variants=new Set<string>()
      for(const line of lines){
        const call=/^\s*([\w\p{L}]+)\s*=\s*([\w\p{L}]+)\.([\w\p{L}]+)\s*\(/u.exec(mask(line))
        if(call && methods.get(scope.get(call[2])+'.'+call[3])?.ret==='COM变体')variants.add(call[1])
      }
      for(const [i,line] of lines.entries()){
        const d=declarations.exec(line)
        if(d && refs.has(d[1]) && d[2]==='对象')lines[i]=line.replace(/,\s*对象/,', COM引用')
      }
      for(const [i,line] of lines.entries()){
        const d=declarations.exec(line)
        if(d && d[2]==='变体型' && variants.has(d[1]))
          lines[i]=line.replace(/,\s*变体型/,', COM变体')
      }
      lines.splice(at,0,...temps)
      return lines.join('\n')
    })
    sources.set(file,output.join(''))
  }
}
