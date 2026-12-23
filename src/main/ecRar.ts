// The system reader supports ordinary unencrypted RAR archives. Never pass
// a module-supplied filename, command or password to a shell.
const commands=new Map<string,number>([
  ['RAR_测试压缩文件',0],
  ['rar_测试文件',0],
  ['rar_取压缩包内的文件数量',1],
  ['RAR_解压文件',2],
])

export function adaptRar(name:string,part:string){
  const mode=commands.get(name)
  if(mode===undefined)return part
  const header=/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/.exec(part)?.[0]
  if(!header)return part
  const [,file,password,destination]=header.split('\n').map(line=>line.slice(4).split(',')[0].trim())
  if(!file||!password||(mode===2&&!destination))return part
  return `${header}
.如果真 (${password} != “”)
返回 (${mode===1?'0':'假'})
.如果真结束
返回 (__ycRar (${mode}, ${file}, ${destination??'“”'})${mode===1?'':' != 0'})
`
}
