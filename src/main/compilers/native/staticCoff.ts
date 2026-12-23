import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function staticPath(name:string) {
  return /^lib(?:[\\/][\p{L}\d_-]+)+\.(lib|obj)$/iu.test(name)
}

// Only explicit project-relative inputs. Never follow junctions into another project.
export function readStatic(root:string,name:string) {
  if(!staticPath(name))throw Error('静态库必须位于工程 lib 子目录')
  let path=root
  for(const part of name.split(/[\\/]/)){
    path=join(path,part)
    if(!existsSync(path))return
    if(lstatSync(path).isSymbolicLink())throw Error('静态库路径不支持符号链接')
  }
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size>64*1024*1024)throw Error('静态库不是有效文件或超过 64 MB')
  return readFileSync(path)
}

// VC6 emits CRT directives that conflict with Zig's MinGW runtime.
// Only edit section contents in the temporary linker input, preserving archive offsets.
export function prepareI386(input:Buffer) {
  const data=Buffer.from(input)
  function object(b:Buffer){
    if(b.length<20||b.readUInt16LE()!==0x14c)throw Error('需要 x86 COFF 目标文件')
    const count=b.readUInt16LE(2),first=20+b.readUInt16LE(16)
    if(first+40*count>b.length)throw Error('无效的 COFF 节表')
    for(let i=0;i<count;i++){
      const header=first+40*i
      if(b.toString('latin1',header,header+8)!=='.drectve')continue
      const start=b.readUInt32LE(header+20),end=start+b.readUInt32LE(header+16)
      if(start<first+40*count||end>b.length)throw Error('无效的 COFF 链接指令')
      const directives=b.toString('latin1',start,end)
      if(directives.replace(/[-/]defaultlib:(?:LIBCMT|OLDNAMES|uuid\.lib)(?=\s|$)/gi,'').trim())
        throw Error('静态库包含未支持的链接指令')
      b.fill(32,start,end)
    }
  }
  if(data.toString('ascii',0,8)!=='!<arch>\n')object(data)
  else for(let pos=8;pos<data.length;){
    const size=Number(data.toString('ascii',pos+48,pos+58))
    const name=data.toString('ascii',pos,pos+16).trim()
    pos+=60
    if(!Number.isSafeInteger(size)||size<0||pos+size>data.length)throw Error('静态库成员长度无效')
    if(name!=='/'&&name!=='//')object(data.subarray(pos,pos+size))
    pos+=size+(size%2)
  }
  return data
}
