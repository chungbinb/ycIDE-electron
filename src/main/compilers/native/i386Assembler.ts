import type { MachineImage } from './pe'

// All words are 32 bits. EAX holds expression results, ECX/EDX are scratch.
// Only EBP is callee-saved here. All frame offsets remain stable across calls.
export type Arg = number | (()=>void)
export type Label = string | symbol
export function i386Assembler() {
  const code:number[] = []
  const labels = new Map<Label,number>()
  const branches:{offset:number;label:Label;absolute:boolean}[]=[]
  const imports:MachineImage['imports']=[]
  const strings:MachineImage['strings']=[]
  const staticRefs:MachineImage['staticRefs']=[]
  function emit(...b:number[]) { code.push(...b) }
  function word(n:number) { emit(n&255,n>>>8&255,n>>>16&255,n>>>24) }
  function patch(at:number,n:number) { for(let i=0;i<4;i++) code[at+i]=n>>>(8*i)&255 }
  function label(key:Label) {
    if(labels.has(key))throw Error('重复代码标记 '+String(key))
    labels.set(key,code.length)
  }
  function ref(key:Label,absolute=false) {
    branches.push({offset:code.length,label:key,absolute})
    word(0)
  }
  function branch(key:Label,condition?:number) {
    if(condition===undefined)emit(0xe9)
    else emit(0x0f,condition)
    ref(key)
  }
  function pointer(key:Label) { return ()=>{emit(0xb8);ref(key,true)} }
  function literal(value:string,encoding:MachineImage['strings'][number]['encoding']='utf8') {
    return ()=>{emit(0xb8);strings.push({offset:code.length,value,encoding});word(0)}
  }
  function global(slot:number, register: 'eax' | 'ebx' = 'eax') {
    return ()=>{emit(register === 'ebx' ? 0xbb : 0xb8);staticRefs.push({offset:code.length,slot});word(0)}
  }
  const addr=(offset:number)=>()=>{emit(0x8d,0x85);word(offset)}
  const local=(offset:number)=>()=>{emit(0x8b,0x85);word(offset)}
  const arg=(i:number)=>local(8+i*4)
  let frameSize=0, sizePatch=0
  function reserve(words=1) {
    frameSize+=words*4
    if(frameSize>0x80000)throw Error('x86 局部变量超过栈帧限制')
    return -frameSize
  }
  const checkpoint=()=>frameSize
  let high=0
  function reset(offset:number){ high=Math.max(high,frameSize);frameSize=offset }
  function begin(name:Label) {
    label(name)
    emit(0x55,0x89,0xe5,0xb9)
    frameSize=high=0
    sizePatch=code.length
    word(0)
    // Initialize the whole frame, touching every guard page.
    emit(0x85,0xc9,0x74,0x04,0x6a,0,0xe2,0xfc)
  }
  function end(pop=0, initialized = false) {
    const size = Math.max(high, frameSize)
    if (initialized && size < 4096) {
      // Same prologue length, no guard page can be skipped. Scalar tail
      // loops initialize all slots before use, including parallel copies.
      code[sizePatch - 1] = 0x81
      code[sizePatch] = 0xec
      patch(sizePatch + 1, size)
      code.splice(sizePatch + 5, 7, 0x0f, 0x1f, 0x80, 0, 0, 0, 0)
    } else patch(sizePatch, size / 4)
    emit(0xc9)
    if(pop)emit(0xc2,pop*4&255,pop*4>>>8)
    else emit(0xc3)
  }
  function load(v:Arg) { if(typeof v==='number'){emit(0xb8);word(v)}else v() }
  function save(offset:number,v?:Arg) { if(v!==undefined)load(v);emit(0x89,0x85);word(offset) }
  function temp(v?:Arg) { const t=reserve();save(t,v);return local(t) }
  function push(v:Arg) {
    if(typeof v==='number'){emit(0x68);word(v)}
    else {v();emit(0x50)}
  }
  function args(values:Arg[]){for(let i=values.length-1;i>=0;i--)push(values[i])}
  function clean(n:number){if(n){emit(0x81,0xc4);word(n*4)}}
  function call(key:Label|(()=>void),...values:Arg[]){
    args(values)
    if(typeof key==='function'){key();emit(0xff,0xd0)}
    else {emit(0xe8);ref(key)}
    clean(values.length)
  }
  function symbol(dll:string,name:string){
    emit(0xa1)
    imports.push({dll,name,offset:code.length})
    word(0)
  }
  function api(dll:string,name:string,values:Arg[],cdecl=false){
    args(values)
    emit(0xff,0x15)
    imports.push({dll,name,offset:code.length})
    word(0)
    if(cdecl)clean(values.length)
  }
  const crt=(name:string,...v:Arg[])=>api('msvcrt.dll',name,v,true)
  const kernel=(name:string,...v:Arg[])=>api('KERNEL32.dll',name,v)
  const user=(name:string,...v:Arg[])=>api('USER32.dll',name,v)
  const field=(p:Arg,offset=0)=>()=>{load(p);emit(0x8b,0x80);word(offset)}
  const plus=(p:Arg,n:number)=>()=>{load(p);emit(0x05);word(n)}
  function store(p:Arg,v:Arg,offset=0){
    push(v);load(p);emit(0x59,0x89,0x88);word(offset)
  }
  function test(v:Arg,zero:Label,onTrue=false) {
    load(v);emit(0x85,0xc0);branch(zero,onTrue?0x85:0x84)
  }
  function cmp(a:Arg,b:Arg) {push(b);load(a);emit(0x59,0x39,0xc8)}
  function finish() {
    const codePointers:NonNullable<MachineImage['codePointers']>=[]
    for(const {offset,label,absolute} of branches){
      const target=labels.get(label)
      if(target===undefined)throw Error('缺少 x86 子程序 '+String(label))
      if(absolute)codePointers.push({offset,target})
      else patch(offset,target-offset-4)
    }
    return {bytes:Buffer.from(code),frames:[],imports,strings,staticRefs,i386:true,codePointers}
  }
  return {emit,word,label,branch,pointer,literal,global,addr,local,arg,reserve,begin,end,
    load,save,temp,push,call,api,symbol,crt,kernel,user,field,plus,store,test,cmp,finish,
    checkpoint,reset,position:()=>code.length}
}
export type Assembler32 = ReturnType<typeof i386Assembler>
