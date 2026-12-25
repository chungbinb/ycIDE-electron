// Read the IDE's own, hash-pinned, prelinked runtime objects. Never accept
// project DLLs or SDK binaries here. All linking happens in the compiler:
// Windows resolves the final image's normal imports and base relocations.
import { createHash } from 'node:crypto'
import catalog from '../../../../resources/native/catalog.json'
import hashes32 from '../../../../resources/native/x86/hashes.json'
import offsets32 from '../../../../resources/native/x86/tls-relocations.json'
import offsets64 from '../../../../resources/native/tls-relocations.json'
import { legacyDatabase, sqliteApiSymbol } from './sqliteAbi'
import iconv from '../../../../resources/native/iconv.json'

const hashes=new Map(Object.values(catalog).map(lib=>[lib.dll,lib.sha256]))
hashes.set('yc-iconv-v1.dll',iconv.sha256)
export const isRuntimeObject=(name:string)=>hashes.has(name)

type Block={name:string; rva:number; size:number; bytes:Buffer; flags:number}
type ImportGroup={lookup:number; dll:number; iat:number}
type Relocation={rva:number;kind:number}
export interface RuntimeLayout {
  sections:Block[]
  imports:ImportGroup[]
  relocations:Relocation[]
  unwind:Buffer[]
  bindings:Map<string,number>
  tls?:number
  end:number
}

export function layoutRuntimes(input:ReadonlyMap<string,Buffer>,x86:boolean,base:number):RuntimeLayout {
  const sections:Block[]=[],imports:ImportGroup[]=[],relocations:Relocation[]=[],unwind:Buffer[]=[]
  const bindings=new Map<string,number>()
  let end=4096,tls:number|undefined
  const width=x86?4:8
  // Prelinked TLS displacements are local to each unit. Keep the unit
  // without secondary fixups (usually krnln) first at TLS offset zero.
  const symbols:Record<string,{sha256:string;indices:number[];offsets:number[]}>=x86?offsets32:offsets64
  const order=[...input].sort(([a],[b])=>Number(!!symbols[a])-Number(!!symbols[b]))
  let indexRva=0,templateSize=0
  const chunks:Buffer[]=[],callbacks:number[]=[]
  for(const [name,bytes] of order){
    const expected=x86?(hashes32 as Record<string,string>)[name]:hashes.get(name)
    if(!isRuntimeObject(name)||!expected||createHash('sha256').update(bytes).digest('hex')!==expected)
      throw Error('静态链接仅支持已校验的内置运行库 '+name)
    const u=(p:number)=>bytes.readUInt32LE(p)
    const h=(p:number)=>bytes.readUInt16LE(p)
    const ptr=(p:number)=>x86?u(p):Number(bytes.readBigUInt64LE(p))
    const pe=u(60),opt=pe+24,table=opt+h(pe+20),dir=table-128
    const imageBase=ptr(opt+(x86?28:24))
    if(h(pe+4)!==(x86?0x14c:0x8664)||u(dir+13*8)||u(dir+10*8))
      throw Error('内置库架构或目录不兼容 '+name)
    const delta=end-4096
    const local:Block[]=[]
    let relocOffset=0
    for(let i=0;i<h(pe+6);i++){
      const a=table+i*40
      const key=bytes.toString('ascii',a,a+8).split('\0')[0]
      if(key==='.reloc'){relocOffset=u(a+20)-u(a+12);continue}
      // Preserve section alignment even when the build metadata is not needed.
      const rva=u(a+12),size=u(a+8),length=u(a+16),pos=u(a+20),flags=u(a+36)
      if((flags&0x20000000)&&(flags&0x80000000))throw Error('运行库含可写代码段')
      const block={name:key,rva:rva+delta,size,bytes:Buffer.from(bytes.subarray(pos,pos+length)),flags}
      sections.push(block)
      local.push(block)
      end=Math.max(end,block.rva+Math.ceil(size/4096)*4096)
    }
    function locate(rva:number){
      const block=local.find(b=>rva+delta>=b.rva&&rva+delta<b.rva+b.bytes.length)
      if(!block)throw Error(name+' 含无效节引用 '+rva)
      return {b:block.bytes,i:rva+delta-block.rva}
    }
    const read=(rva:number)=>{const {b,i}=locate(rva);return b.readUInt32LE(i)}
    const read16=(rva:number)=>{const {b,i}=locate(rva);return b.readUInt16LE(i)}
    const write=(rva:number,n:number)=>{const {b,i}=locate(rva);b.writeUInt32LE(n,i)}
    const lookup=(rva:number)=>{const {b,i}=locate(rva);return b.toString('ascii',i,b.indexOf(0,i))}
    const exp=u(dir)
    for(let j=0;j<read(exp+24);j++){
      const symbol=lookup(read(read(exp+32)+4*j))
      const addr=read(read(exp+28)+4*read16(read(exp+36)+2*j))
      bindings.set(name+'\0'+symbol,addr+delta)
    }
    bindings.set(name+'\0$initialize',u(opt+16)+delta)
    if(x86&&legacyDatabase(name)){
      const api=sqliteApiSymbol(name,expected)
      const data=local.find(s=>s.name==='.data')
      if(!data||api+delta<data.rva||api+delta+100>data.rva+data.size)throw Error('SQLite API 超出静态数据段')
      bindings.set(name+'\0$sqliteApi',api+delta)
    }
    // Keep each unit's IAT adjacent to its code. Only import-by-name
    // entries carry an RVA. Ordinals have the high bit set.
    let iatStart=Infinity,iatEnd=0
    for(let p=u(dir+8);p&&read(p+12);p+=20){
      const ilt=read(p),iat=read(p+16)
      iatStart=Math.min(iatStart,iat&~4095)
      imports.push({lookup:ilt+delta,dll:read(p+12)+delta,iat:iat+delta})
      for(let offset=0;read(ilt+offset)||(!x86&&read(ilt+offset+4));offset+=width){
        iatEnd=Math.max(iatEnd,Math.ceil((iat+offset+width)/4096)*4096)
        if(read(ilt+offset+width-4)>>>31)continue
        const hint=read(ilt+offset)+delta
        write(ilt+offset,hint)
        write(iat+offset,hint)
      }
    }
    const tlsDir=u(dir+72)
    const address=(at:number)=>{
      const {b,i}=locate(at)
      return (x86?b.readUInt32LE(i):Number(b.readBigUInt64LE(i)))-imageBase
    }
    const index=tlsDir?address(tlsDir+2*width):0
    if(tlsDir&&order.length>1){
      const start=address(tlsDir),length=address(tlsDir+width)-start
      if(!indexRva)indexRva=index+delta
      const {b,i}=locate(start)
      const slot=Buffer.alloc(Math.ceil((length+read(tlsDir+width*4))/16)*16)
      b.copy(slot,0,i,i+length)
      chunks.push(slot)
      for(let t=address(tlsDir+3*width);read(t)||(!x86&&read(t+4));t+=width)
        callbacks.push(address(t)+delta)
      if(templateSize){
        const spec=symbols[name]
        if(!spec||spec.sha256!==expected)throw Error(name+' 缺少线程局部存储重定位信息')
        for(const p of spec.offsets){
          const disp=read(p)
          if(disp>=length)throw Error(name+' 线程局部变量超出模板范围')
          write(p,disp+templateSize)
        }
        for(const p of spec.indices){
          if(p+4+read(p)!==index)throw Error(name+' 线程索引位置不匹配')
          write(p,(indexRva-(p+delta+4))>>>0)
        }
      }
      templateSize+=slot.length
    }
    for(let a=u(dir+40),limit=a+u(dir+44);a<limit;){
      const len=u(relocOffset+a+4)
      if(len<8||a+len>limit)throw Error('运行库重定位长度错误')
      for(let i=a+8;i<a+len;i+=2){
        const rec=h(relocOffset+i),kind=rec>>>12
        if(!kind)continue
        if(kind!==(x86?3:10))throw Error('不支持的运行库重定位')
        const rva=u(relocOffset+a)+(rec&4095)
        const {b,i:pos}=locate(rva)
        const adjustment=base+delta-imageBase
        if(x86&&indexRva&&rva<local[0].rva+local[0].size-delta&&b.readUInt32LE(pos)===imageBase+index)
          b.writeUInt32LE(base+indexRva,pos)
        else if(x86)b.writeUInt32LE((b.readUInt32LE(pos)+adjustment)>>>0,pos)
        else b.writeBigUInt64LE(BigInt.asUintN(64,b.readBigUInt64LE(pos)+BigInt(adjustment)),pos)
        relocations.push({rva:rva+delta,kind})
      }
      a+=len
    }
    if(!x86&&u(dir+28)){
      const {b,i}=locate(u(dir+24)),entries=b.subarray(i,i+u(dir+28))
      const visited=new Set<number>()
      function adjustFrame(p:number){
        if(visited.has(p))return
        visited.add(p)
        const info=read(p),flags=(info>>>3)&31
        const ext=p+4+4*Math.ceil(((info>>>16)&255)/2)
        if(flags&4){
          adjustFrame(read(ext+8))
          for(let j=0;j<12;j+=4)write(ext+j,read(ext+j)+delta)
        }else if(flags&3)write(ext,read(ext)+delta)
      }
      if(delta)for(let j=0;j<entries.length;j+=12){
        adjustFrame(entries.readUInt32LE(j+8))
        for(let k=j;k<j+12;k+=4)entries.writeUInt32LE(entries.readUInt32LE(k)+delta,k)
      }
      unwind.push(entries)
    }
    if(tlsDir&&order.length===1)tls=tlsDir+delta
    // The Windows loader writes every unit's import slots. Keep all other
    // read-only pages protected, including constants and unwind records.
    const ro=local.find(s=>s.name==='.rdata')
    if(!ro||iatStart<ro.rva-delta||iatEnd>Math.ceil((ro.rva-delta+ro.size)/4096)*4096)
      throw Error('支持库导入表超出数据段 '+name)
    const start=iatStart+delta-ro.rva,stop=Math.min(ro.size,iatEnd+delta-ro.rva)
    const split:Block[]=[]
    for(const [lo,hi] of [[0,start],[start,stop],[stop,ro.size]]){
      if(hi<=lo)continue
      const writable=lo===start
      split.push({name:writable?'.idata':'.rdata',rva:ro.rva+lo,size:hi-lo,
        bytes:ro.bytes.subarray(lo,hi===ro.size?undefined:hi),flags:writable?0xc0000040:ro.flags})
    }
    sections.splice(sections.indexOf(ro),1,...split)
  }
  if(indexRva){
    // One standard IMAGE_TLS_DIRECTORY. The Windows loader allocates the
    // combined template once per thread, including threads created by hosts.
    const header=x86?24:40
    const template=Math.ceil((header+(callbacks.length+1)*width)/16)*16
    const size=template+templateSize
    const bytes=Buffer.alloc(Math.ceil(size/512)*512)
    function pointer(offset:number,rva:number){
      if(x86)bytes.writeUInt32LE(base+rva,offset)
      else bytes.writeBigUInt64LE(BigInt(base+rva),offset)
      relocations.push({rva:end+offset,kind:x86?3:10})
    }
    pointer(0,end+template)
    pointer(width,end+size)
    pointer(2*width,indexRva)
    pointer(3*width,end+header)
    bytes.writeUInt32LE(5<<20,width*4+4)
    callbacks.forEach((rva,i)=>pointer(header+i*width,rva))
    Buffer.concat(chunks).copy(bytes,template)
    tls=end
    sections.push({name:'.tls',rva:end,bytes,size,flags:0x40000040})
    end+=Math.ceil(size/4096)*4096
  }
  // Coalesce contiguous sections with equal access rights. This preserves
  // all virtual addresses while keeping large control projects under the
  // Windows section count limit. Leave file-less tails zero-filled.
  const compact:Block[]=[]
  for(const part of sections){
    const last=compact[compact.length-1]
    if(last&&last.flags===part.flags&&last.rva+Math.ceil(last.size/4096)*4096===part.rva){
      const gap=part.rva-last.rva-last.bytes.length
      last.bytes=Buffer.concat([last.bytes,Buffer.alloc(gap),part.bytes])
      last.size=part.rva+part.size-last.rva
    }else compact.push(part)
  }
  return {sections:compact,imports,unwind,relocations,bindings,tls,end}
}
