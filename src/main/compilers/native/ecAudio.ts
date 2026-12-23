// Per-call native wrappers own COM initialization and release; the old module's
// 32-bit endpoint address is never stored in an integer.
type Kind='bool'|'int'
const operations=new Map<string,{op:number,result:Kind,params:Kind[],args:string}>()
function add(name:string,op:number,result:Kind,params:Kind[]=[],args=''){
  operations.set(name,{op,result,params,args})
}
add('获取音量',12090,'int')
add('设置音量',12091,'int',['int','int','bool'],'音量大小, 声道, 是否为空 (声道) = 假')
add('静音',12092,'int',['bool'],'是否静音')
add('是否静音',12093,'bool')
add('音量_取当前程序音量',12094,'int')
add('音量_设置当前程序音量',12095,'bool',['int'],'音量')
add('音量_设置当前程序静音',12096,'bool',['bool'],'是否静音')
add('音量_当前程序是否静音',12097,'bool')

const prefix='__ycAudio_'
export function audioIntrinsic(name:string){
  return name.startsWith(prefix)?operations.get(name.slice(prefix.length)):undefined
}

export function adaptAudio(part:string,owner:string,name:string){
  if(owner!=='类_系统音量'&&(owner||!name.startsWith('音量_')))return part
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  if(owner==='类_系统音量'&&name==='_销毁')return header
  const operation=operations.get(name)
  return operation?header+'返回 ('+prefix+name+' ('+operation.args+'))\n':part
}
