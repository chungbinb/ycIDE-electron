import { readCoffProject, type CoffSymbol } from './coffLink'
import type { DllCommand } from './dll'

// The portable subset is deliberately small. Only straight-line integer
// expressions and checked API wrappers have a representation here. Never
// copy a 32-bit instruction, pointer or stack layout into the Win64 image.
export type CoffExpression =
  | {kind:'int';value:number}
  | {kind:'arg';index:number}
  | {kind:'add'|'sub';left:CoffExpression;right:CoffExpression}
  | {kind:'time'}
  | {kind:'message';index:number;title:string;style:number}

type Value=CoffExpression|{kind:'text';index:number}|{kind:'constant';text:string}

export function liftCoffCall(dir:string,dll:DllCommand):CoffExpression {
  const name=dll.entry.replace(/^@/,'')
  const fail=(why:string):never=>{throw Error('无法将 x86 COFF 转为 x64：'+name+'，'+why)}
  if(!dll.staticFiles||!dir)throw Error('缺少 COFF 工程路径')
  if(dll.result&&dll.result!=='整数型')fail('只支持整数或无返回值')
  const args:Value[]=dll.params.map((p,index)=>{
    if(p.array||p.optional||p.ref)return fail('不支持数组、可空或引用参数')
    if(p.type==='整数型')return {kind:'arg',index}
    if(p.type==='文本型')return {kind:'text',index}
    return fail('不支持 '+p.type)
  })
  const {definitions,owners}=readCoffProject(dir,dll.staticFiles)
  let budget=1024
  function decode(symbol:string,params:Value[],depth:number):CoffExpression{
    if(depth>12)fail('调用层数过深')
    const entry=definitions.get(symbol)
    const section=entry?.section
    if(!entry||!section||!(section.flags&0x20)||section.flags&0x80000000)return fail('没有可转换的代码符号 '+symbol)
    const unit=owners.get(section)!
    const code=section.data
    let pc=entry.value,limit=code.length
    for(const s of definitions.values())if(s.section===section&&s.value>pc)limit=Math.min(limit,s.value)
    const fixes=new Map<number,{kind:number;sym:CoffSymbol}>()
    for(let j=0;j<section.count;j++){
      const at=section.reloc+j*10,off=unit.data.readUInt32LE(at)
      if(off<pc||off>=limit)continue
      const sym=unit.symbols.get(unit.data.readUInt32LE(at+4))
      if(!sym||fixes.has(off)||off+4>limit)return fail('重定位无效')
      fixes.set(off,{kind:unit.data.readUInt16LE(at+8),sym})
    }
    const read=()=>{
      if(pc>=limit||fixes.has(pc))return fail('不完整的指令或重定位')
      return code[pc++]
    }
    const relocation=(kind:number)=>{
      const r=fixes.get(pc)
      if(!r||r.kind!==kind||code.readUInt32LE(pc)!==0)return fail('不支持的重定位')
      fixes.delete(pc)
      pc+=4
      return r.sym
    }
    // x86 volatile registers only. The virtual stack never contains host addresses.
    const regs:(Value|undefined)[]=[],stack:Value[]=[]
    const reg=(i:number)=>regs[i]??fail('寄存器未定义')
    const integer=(v:Value)=>{
      if(v.kind==='arg'||v.kind==='int'||v.kind==='add'||v.kind==='sub')return v
      return fail('需要纯整数表达式')
    }
    let ebp=false,effect=false
    const next=(b:number)=>{if(read()!==b)fail('不支持的操作数')}
    while(pc<limit&&--budget>0){
      const op=read()
      if(effect&&op!==0x83&&op!==0xc3&&op!==0xc2&&op!==0xc9)fail('外部调用后存在其他操作')
      if(op===0x55&&pc===entry.value+1){
        next(0x8b);next(0xec);ebp=true
      }else if(op===0xc9&&ebp&&!stack.length){
        ebp=false
      }else if(op===0x8b){
        const mode=read(),dst=(mode>>3)&7
        if(dst>2||((mode&0xc7)!==0x44&&(mode&0xc7)!==0x45))fail('只接受栈参数读取')
        const frame=(mode&7)===5
        if(frame&&!ebp)fail('缺少栈帧')
        if(!frame)next(0x24)
        const offset=read()
        const index=offset/4-(ebp?2:1)-(frame?0:stack.length)
        if(offset>=128||!Number.isInteger(index)||!params[index])fail('栈参数越界')
        regs[dst]=params[index]
      }else if(op===0x03||op===0x2b){
        const mode=read(),dst=(mode>>3)&7
        if(mode<0xc0||dst>2||(mode&7)>2)fail('只接受寄存器算术')
        regs[dst]={kind:op===3?'add':'sub',left:integer(reg(dst)),right:integer(reg(mode&7))}
      }else if(op>=0x50&&op<=0x52){
        stack.push(reg(op-0x50))
      }else if(op===0x6a){
        stack.push({kind:'int',value:read()<<24>>24})
      }else if(op===0x68){
        const src=relocation(6),data=src.section
        if(!data||!(data.flags&0x40)||data.count)return fail('需要常量数据')
        const end=data.data.indexOf(0,src.value)
        if(end<0||end-src.value>4096)fail('无效的文本常量')
        const text=data.data.toString('latin1',src.value,end)
        if(/[^\x20-\x7e]/.test(text))fail('常量标题需要 ASCII')
        stack.push({kind:'constant',text})
      }else if(op===0x83){
        next(0xc4)
        const n=read()
        if(n>=128||n%4||n>stack.length*4)fail('无效的参数清理')
        stack.length-=n/4
      }else if(op===0xe8){
        const target=relocation(20).name
        const argv=stack.slice().reverse()
        regs.length=0
        if(target==='_time'&&!definitions.has(target)){
          if(depth||argv.length!==1||argv[0].kind!=='int'||argv[0].value!==0)fail('time 只接受空参数')
          regs[0]={kind:'time'}
          effect=true
        }else{
          if(/@\d+$/.test(target))fail('嵌套调用只接受 cdecl')
          regs[0]=decode(target,argv,depth+1)
        }
      }else if(op===0xff){
        next(0x15)
        if(depth||relocation(6).name!=='__imp__MessageBoxA@16'||stack.length!==4)fail('不支持的外部调用')
        const [style,title,msg,parent]=stack
        if(parent.kind!=='int'||parent.value||msg.kind!=='text'||title.kind!=='constant'||style.kind!=='int')
          return fail('无效的 MessageBoxA 参数')
        regs[0]={kind:'message',index:msg.index,title:title.text,style:style.value}
        stack.length=0
        effect=true
      }else if(op===0xc3||op===0xc2){
        const cleanup=op===0xc2?read()+read()*256:0
        if(ebp||stack.length||fixes.size||cleanup!==(depth||dll.entry.startsWith('@')?0:args.length*4))fail('返回约定不匹配')
        const result=reg(0)
        return result.kind==='time'||result.kind==='message'?result:integer(result)
      }else fail('未支持的指令 0x'+op.toString(16))
    }
    return fail('未找到返回或表达式过大')
  }
  return decode(name,args,0)
}
