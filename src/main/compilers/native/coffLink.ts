import { prepareI386, readStatic } from './staticCoff'
import type { MachineImage } from './pe'

type Section = { data: Buffer; reloc: number; count: number; flags: number; offset?: number }
export type CoffSymbol = { name: string; value: number; section?: Section }
type Unit = { data: Buffer; symbols: Map<number,CoffSymbol>; sections: Section[] }
export type CoffCall = { files: string[]; symbol: string; offset: number }

function parseUnit(data:Buffer):Unit {
  const sections:Section[]=[], symbols=new Map<number,CoffSymbol>()
  function range(pos:number,n:number) {
    if(pos<0||n<0||pos+n>data.length)throw Error('COFF 表超出文件范围')
    return data.subarray(pos,pos+n)
  }
  const symbolBase=data.readUInt32LE(8),count=data.readUInt32LE(12)
  const strings=symbolBase+count*18
  range(symbolBase,count*18)
  for(let i=0;i<data.readUInt16LE(2);i++){
    const p=20+data.readUInt16LE(16)+i*40
    const len=data.readUInt32LE(p+16),start=data.readUInt32LE(p+20)
    const reloc=data.readUInt32LE(p+24),count=data.readUInt16LE(p+32)
    range(reloc,count*10)
    sections.push({data:range(start,len),reloc,count,flags:data.readUInt32LE(p+36)})
  }
  for(let i=0;i<count;){
    const s=symbolBase+i*18,number=data.readInt16LE(s+12)
    const short=data.readUInt32LE(s)!==0
    const pos=short?s:strings+data.readUInt32LE(s+4)
    const end=short?pos+8:data.indexOf(0,pos)
    const name=range(pos,end-pos).toString('latin1').split('\0')[0]
    if(number>sections.length)throw Error('COFF 符号节索引无效')
    symbols.set(i,{name,value:data.readUInt32LE(s+8),section:sections[number-1]})
    i+=1+data[s+17]
  }
  return {data,sections,symbols}
}

// Only pull sections reachable from declared calls. A symbol may be supplied
// by another archive in the same declaration (including forward references).
export function readCoffProject(dir:string,files:string[]){
  const objects:Unit[]=[],definitions=new Map<string,CoffSymbol>(),owners=new Map<Section,Unit>()
  for(const file of new Set(files)){
    const raw=readStatic(dir,file)
    if(!raw)throw Error('找不到工程静态库 '+file)
    const data=prepareI386(raw)
    if(data.toString('ascii',0,8)!=='!<arch>\n')objects.push(parseUnit(data))
    else for(let i=8;i<data.length;){
      const size=Number(data.toString('ascii',i+48,i+58)),name=data.toString('ascii',i,i+16).trim()
      if(name!=='/'&&name!=='//')objects.push(parseUnit(data.subarray(i+60,i+60+size)))
      i+=60+size+(size&1)
    }
  }
  for(const unit of objects){
    for(const s of unit.sections)owners.set(s,unit)
    for(const [i,sym] of unit.symbols){
      if(sym.section&&unit.data[unit.data.readUInt32LE(8)+i*18+16]===2&&!definitions.has(sym.name))
        definitions.set(sym.name,sym)
    }
  }
  return {definitions,owners}
}

export function linkProjectCoff(image:MachineImage,dir:string,calls:CoffCall[]){
  if(!calls.length)return
  const {definitions,owners}=readCoffProject(dir,calls.flatMap(c=>c.files))
  const writable=new Map<Section,number>()
  const chunks:Buffer[]=[image.bytes],queue:Section[]=[],thunks=new Map<string,number>()
  let length=image.bytes.length
  const append=(data:Buffer)=>{
    const p=length
    length+=data.length
    if(length>128*1024*1024)throw Error('COFF 代码段过大')
    chunks.push(data)
    return p
  }
  function resolve(sym:CoffSymbol):number {
    const def=sym.section?sym:definitions.get(sym.name)
    if(!def?.section){
      const known=thunks.get(sym.name)
      if(known!==undefined)return known
      if(!['_time','_strlen','_memcmp','_memcpy','_memset','_abs'].includes(sym.name))
        throw Error('未解析的 COFF 符号 '+sym.name)
      const at=append(Buffer.from([0xff,0x25,0,0,0,0]))
      image.imports.push({offset:at+2,dll:'msvcrt.dll',name:sym.name.slice(1)})
      thunks.set(sym.name,at)
      return at
    }
    const section=def.section
    if(section.offset===undefined){
      // A writable section needs its own PE data placement. Never make .text writable.
      if(!(section.flags&0x60) || section.flags&0x80000000)throw Error('COFF 节需要独立可写数据区 '+sym.name)
      append(Buffer.alloc((16-length%16)%16))
      section.offset=append(Buffer.from(section.data))
      queue.push(section)
    }
    if(def.value>section.data.length)throw Error('COFF 符号偏移无效')
    return section.offset+def.value
  }
  const patches=calls.map(c=>({offset:c.offset,target:resolve({name:c.symbol,value:0})}))
  for(const section of queue){
    const unit=owners.get(section)!
    for(let i=0;i<section.count;i++){
      const pos=section.reloc+i*10,delta=unit.data.readUInt32LE(pos),kind=unit.data.readUInt16LE(pos+8)
      const sym=unit.symbols.get(unit.data.readUInt32LE(pos+4))
      if(!sym||delta+4>section.data.length)throw Error('COFF 重定位项无效')
      const offset=section.offset!+delta
      const dst=sym.section?sym:definitions.get(sym.name)
      if(kind===6&&dst?.section&&(dst.section.flags&0x80000000)){
        const data=dst.section
        if(data.count||dst.value>data.data.length)throw Error('未支持的 COFF 数据重定位 '+sym.name)
        if(!writable.has(data)){
          const at=Math.ceil(image.staticBytes/16)*16
          writable.set(data,at)
          image.staticBytes=at+data.data.length
        }
        const off=writable.get(data)!+dst.value+section.data.readInt32LE(delta)
        image.staticRefs.push({offset,slot:off/4})
        continue
      }
      if(kind===6&&sym.name==='__imp__MessageBoxA@16'){
        image.imports.push({dll:'USER32.dll',name:'MessageBoxA',offset})
        continue
      }
      const target=resolve(sym)+section.data.readInt32LE(delta)
      if(kind===20)patches.push({offset,target})
      else if(kind===6)image.codePointers!.push({offset,target})
      else throw Error('未支持的 COFF 重定位类型 '+kind)
    }
  }
  if(writable.size){
    image.initialData=Buffer.alloc(image.staticBytes)
    for(const [section,offset] of writable)section.data.copy(image.initialData,offset)
  }
  image.bytes=Buffer.concat(chunks)
  for(const {offset,target} of patches)image.bytes.writeInt32LE(target-offset-4,offset)
}
