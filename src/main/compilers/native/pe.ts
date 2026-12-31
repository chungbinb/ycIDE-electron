import { blockAbi, writeLiteralHeader } from '../memoryAbi'
import { dllOrdinal } from './dll'
import type { encodeX64 } from './x64'
import { layoutRuntimes } from './runtimeObject'
import { ycideCompilerReleasedAt } from '../../../../package.json'

// The IDE and standalone ycc0 embed the same release timestamp. Reading the
// build machine's clock here would change every EXE and DLL on every build.
const compilerTimestamp = Date.parse(ycideCompilerReleasedAt) / 1000
if (!Number.isInteger(compilerTimestamp) || compilerTimestamp <= 0 || compilerTimestamp >= 0xffffffff)
  throw new Error('无效的 ycIDE 编译器发布时间')

export type MachineImage = ReturnType<typeof encodeX64> & {
  i386?: boolean
  initialData?: Buffer
  codePointers?: {offset: number; target: number}[]
  exports?: {name: string; offset: number}[]
}

// Legacy Chinese DLLs use GBK byte strings in their export tables.
let gbkCodes: Map<string,number> | undefined
export function importNameBytes(name: string) {
  if (/^[\x00-\x7f]+$/.test(name)) return Buffer.from(name,'ascii')
  // Build the reverse lookup only for non-ASCII exports. Keep standalone
  // ycc0 independent of Electron and third-party runtime dependencies.
  if(!gbkCodes){
    const decoder = new TextDecoder('gbk')
    gbkCodes = new Map([['€',128]])
    for(let lead=129;lead<=254;lead++){
      for(let trail=64;trail<=254;trail++){
        if(trail===127)continue
        const ch=decoder.decode(Uint8Array.of(lead,trail))
        if(ch.length===1&&ch!=='\ufffd'&&!gbkCodes.has(ch))gbkCodes.set(ch,lead*256+trail)
      }
    }
  }
  const bytes:number[]=[]
  for(const ch of name){
    const code=ch.charCodeAt(0)<128?ch.charCodeAt(0):gbkCodes.get(ch)
    if(code===undefined)throw Error('DLL 导出名无法编码为 GBK「'+name+'」')
    if(code>255)bytes.push(code>>8)
    bytes.push(code&255)
  }
  return Buffer.from(bytes)
}

const FILE_ALIGNMENT = 0x200
const SECTION_ALIGNMENT = 0x1000
const PE_OFFSET = 0x80
const align = (value: number, boundary: number): number => Math.ceil(value / boundary) * boundary

// A single RT_MANIFEST resource enables themed Win32 controls without a sidecar file.
export function manifestXml(arch:'x86'|'amd64') {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="ycIDE.NativeWindow" version="1.0.0.0" processorArchitecture="${arch}"/>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0"
      processorArchitecture="${arch}" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>`
}
function windowManifest(rva: number, i386: boolean): Buffer {
  const xml = Buffer.from(manifestXml(i386 ? 'x86' : 'amd64'))
  // Type, name and language each have one directory entry, followed by IMAGE_RESOURCE_DATA_ENTRY.
  const header = Buffer.alloc(3 * 24 + 16)
  for (const [level, id] of [24, 1, 0].entries()) {
    const base = level * 24
    header.writeUInt16LE(1, base + 14)
    header.writeUInt32LE(id, base + 16)
    header.writeUInt32LE(level === 2 ? 72 : 0x80000000 + base + 24, base + 20)
  }
  header.writeUInt32LE(rva + header.length, 72)
  header.writeUInt32LE(xml.length, 76)
  return Buffer.concat([header, xml])
}

export function writePeImage({ bytes, frames, imports, strings, staticRefs, staticBytes, subsystem, i386 = false, initialData, codePointers = [], exports }: MachineImage, libraries:ReadonlyMap<string,Buffer>=new Map()): Buffer {
  const pointer = i386 ? 4 : 8
  const optionalSize = i386 ? 0xe0 : 0xf0
  const base = exports ? 0x10000000 : 0x400000
  const linkBase=i386?base:exports?0x180000000:0x140000000
  const runtime=layoutRuntimes(libraries,i386,linkBase)
  const textRva=runtime.end
  // PE32 uses absolute operands for the IAT, literals and BSS. Record every
  // address word, including callback pointers, for IMAGE_REL_BASED_HIGHLOW.
  const pages = new Map<number,number[]>()
  function fixAddress(rva:number,kind:number) {
    const page=rva&~4095
    if(!pages.has(page))pages.set(page,[])
    pages.get(page)!.push(kind<<12|(rva&4095))
  }
  for(const {rva,kind} of runtime.relocations)fixAddress(rva,kind)
  const textFixups = i386 ? [...imports, ...strings, ...staticRefs, ...codePointers] : []
  for (const {offset} of textFixups.sort((a,b)=>a.offset-b.offset)) {
    const page = textRva + (offset & ~4095)
    if (!pages.has(page)) pages.set(page, [])
    pages.get(page)!.push(0x3000 | (offset & 4095))
  }
  const dataRva = align(textRva + bytes.length, SECTION_ALIGNMENT)
  const textRawSize = align(bytes.length, FILE_ALIGNMENT)
  const dllImports = new Map<string, Set<string>>()
  for (const { dll, name } of imports) {
    if(libraries.has(dll)){
      if(!runtime.bindings.has(dll+'\0'+name))throw Error('未找到静态支持库符号 '+dll+' '+name)
      continue
    }
    const names = dllImports.get(dll) ?? new Set<string>()
    names.add(name)
    dllImports.set(dll, names)
  }
  let dataSize = (dllImports.size + runtime.imports.length + 1) * 20 // Include the terminating import descriptor.
  const importSize = dataSize
  function reserve(size: number, alignment = 1): number {
    const offset = align(dataSize, alignment)
    dataSize = offset + size
    return offset
  }
  const groups = Array.from(dllImports, ([dll, names]) => ({
    dll,
    names: [...names],
    lookup: reserve((names.size + 1) * pointer, pointer),
    iat: 0,
    nameOffset: 0,
  }))
  const iat = align(dataSize, pointer)
  for (const group of groups) group.iat = reserve((group.names.length + 1) * pointer, pointer)
  const iatSize = dataSize - iat
  const importSlots = new Map<string, number>()
  const hintNames = new Map<string, number>()
  const importKey = (dll: string, name: string): string => dll + '\0' + name
  for (const group of groups) {
    group.nameOffset = reserve(Buffer.byteLength(group.dll, 'ascii') + 1)
    for (const [index, name] of group.names.entries()) {
      const key = importKey(group.dll, name)
      importSlots.set(key, group.iat + index * pointer)
      if (dllOrdinal(name) === undefined) hintNames.set(key, reserve(2 + importNameBytes(name).length + 1, 2))
    }
  }
  const addresses = new Map<number,number>()
  for(const {dll,name} of imports){
    const key=importKey(dll,name)
    if(!libraries.has(dll)||importSlots.has(key))continue
    const slot=reserve(pointer,pointer)
    importSlots.set(key,slot)
    addresses.set(slot,runtime.bindings.get(key)!)
    fixAddress(dataRva+slot,i386?3:10)
  }
  const readOnlyStrings = new Map<string, (typeof strings)[number]>()
  const stringKey = (value: string, encoding: string): string => encoding + '\0' + value
  for (const { value, encoding } of strings) {
    const key = stringKey(value, encoding)
    if (!readOnlyStrings.has(key)) {
      const width = encoding === 'utf16le' ? 2 : 1
      const managed = encoding === 'managed' || encoding === 'latin1'
      const length = Buffer.byteLength(value, encoding === 'managed' ? 'utf8' : encoding)
      const prefix = managed ? blockAbi.headerSize : 0
      const offset = reserve(prefix + length + width, managed ? 8 : width) + prefix
      readOnlyStrings.set(key, { offset, value, encoding })
    }
  }
  const unwind = reserve(frames.reduce((size, frame) => size + frame.unwind.length, 0), 4)
  const externalFrames=Buffer.concat(runtime.unwind)
  const functionTableSize = frames.length * 12 + externalFrames.length
  const functionTable = reserve(functionTableSize, 4)
  const resourceOffset = align(dataSize, 4)
  const manifest = subsystem === 2 ? windowManifest(dataRva + resourceOffset, i386) : undefined
  if (manifest) reserve(manifest.length, 4)
  const symbols = exports?.map(e=>({...e, encoded: importNameBytes(e.name)}))
    .sort((a,b)=>Buffer.compare(a.encoded,b.encoded)) ?? []
  if (exports && !symbols.length) throw Error('动态链接库没有公开子程序')
  if (symbols.length > 65535) throw Error('超出 DLL 导出数量限制')
  const edata = reserve(exports ? 40 + symbols.length * 10 : 0, 4)
  const dllName = reserve(exports ? 10 : 0)
  const names = symbols.map(({encoded},i)=>{
    if (!encoded.length || encoded.includes(0) || (i && symbols[i-1].encoded.equals(encoded)))
      throw Error('DLL 导出名无效或重复 ' + symbols[i].name)
    return reserve(encoded.length+1)
  })
  const exportSize = dataSize - edata
  const reloc = reserve(0,4)
  if (exports && !pages.size) pages.set(SECTION_ALIGNMENT, [])
  for (const entries of pages.values()) reserve(8 + align(entries.length * 2,4))
  const relocSize = dataSize - reloc
  const dataRawSize = align(dataSize, FILE_ALIGNMENT)
  const optional = PE_OFFSET + 24
  const sectionTable = optional + optionalSize
  const sectionCount = (staticBytes ? 3 : 2)+runtime.sections.length
  const staticRva = align(dataRva + dataSize, SECTION_ALIGNMENT)
  const headersSize = align(sectionTable + sectionCount * 40, FILE_ALIGNMENT)
  const initialSize = align(initialData?.length ?? 0, FILE_ALIGNMENT)
  if(headersSize>SECTION_ALIGNMENT||sectionCount>96)throw Error('静态支持库节数量超出 Windows 限制')
  const runtimeSize=runtime.sections.reduce((n,s)=>n+s.bytes.length,0)
  const image = Buffer.alloc(headersSize + textRawSize + dataRawSize + initialSize+runtimeSize)
  const u16 = (offset: number, value: number): void => { image.writeUInt16LE(value, offset) }
  const u32 = (offset: number, value: number): void => { image.writeUInt32LE(value, offset) }
  const u64 = (offset: number, value: bigint): void => { image.writeBigUInt64LE(value, offset) }

  image.write('MZ', 0, 'ascii')
  u32(0x3c, PE_OFFSET)
  image.write('PE\0\0', PE_OFFSET, 'ascii')
  u16(PE_OFFSET + 4, i386 ? 0x14c : 0x8664)
  u16(PE_OFFSET + 6, sectionCount)
  u32(PE_OFFSET + 8, compilerTimestamp)
  u16(PE_OFFSET + 20, optionalSize)
  u16(PE_OFFSET + 22, (i386 ? 0x102 : 0x22) | (exports ? 0x2000 : 0) | (relocSize ? 0 : 1))

  u16(optional, i386 ? 0x10b : 0x20b)
  u32(optional + 4, textRawSize)
  u32(optional + 8, dataRawSize + initialSize)
  u32(optional + 12, Math.max(0,align(staticBytes, FILE_ALIGNMENT)-initialSize))
  u32(optional + 16, textRva)
  u32(optional + 20, textRva)
  if (i386) {
    u32(optional + 24, dataRva)
    u32(optional + 28, base)
  } else u64(optional + 24, exports ? 0x180000000n : 0x140000000n)
  u32(optional + 32, SECTION_ALIGNMENT)
  u32(optional + 36, FILE_ALIGNMENT)
  u16(optional + 40, 6)
  u16(optional + 48, 6)
  u32(optional + 56, align(staticRva + staticBytes, SECTION_ALIGNMENT))
  u32(optional + 60, headersSize)
  u16(optional + 68, subsystem)
  u16(optional + 70, 0x100 | (relocSize ? 0x40 : 0))
  for (const [i,size] of [0x100000,0x1000,0x100000,0x1000].entries())
    u32(optional + 72 + i * pointer, size)
  const directories = optional + optionalSize - 128
  u32(directories - 4,16)

  function directory(index: number, rva: number, size: number): void {
    const offset = directories + index * 8
    u32(offset, rva)
    u32(offset + 4, size)
  }
  directory(1, dataRva, importSize)
  if (functionTableSize) directory(3, dataRva + functionTable, functionTableSize) // x64 runtime function table
  if(!runtime.imports.length)directory(12, dataRva + iat, iatSize)
  if(runtime.tls)directory(9,runtime.tls,i386?24:40)

  function section(offset: number, name: string, size: number, rva: number, rawSize: number, rawOffset: number, flags: number): void {
    image.write(name, offset, 'ascii')
    u32(offset + 8, size)
    u32(offset + 12, rva)
    u32(offset + 16, rawSize)
    u32(offset + 20, rawOffset)
    u32(offset + 36, flags)
  }
  const data = headersSize + textRawSize
  let raw=data+dataRawSize+initialSize
  for(const [idx,block] of runtime.sections.entries()){
    section(sectionTable+40*idx,block.name,block.size,block.rva,block.bytes.length,raw,block.flags)
    block.bytes.copy(image,raw)
    raw+=block.bytes.length
  }
  const appTable=sectionTable+40*runtime.sections.length
  for(const [slot,rva] of addresses){
    if(i386)u32(data+slot,base+rva)
    else u64(data+slot,BigInt(linkBase+rva))
  }
  section(appTable, '.text', bytes.length, textRva, textRawSize, headersSize, 0x60000020)
  section(appTable + 40, '.rdata', dataSize, dataRva, dataRawSize, data, 0x40000040)
  // 无文件负载的独立可读写零初始化区，由 Windows 装载时分配。
  if(initialData){
    section(appTable + 80, '.data', staticBytes, staticRva, initialSize, data+dataRawSize, 0xc0000040)
    initialData.copy(image,data+dataRawSize)
  }else if (staticBytes) section(appTable + 80, '.bss', staticBytes, staticRva, 0, 0, 0xc0000080)

  if (manifest) {
    directory(2, dataRva + resourceOffset, manifest.length)
    manifest.copy(image, data + resourceOffset)
  }
  if (exports) {
    directory(0, dataRva+edata, exportSize)
    const table = data + edata
    const addresses = edata + 40, pointers = addresses + symbols.length*4, ordinals = pointers + symbols.length*4
    image.write('ycide.dll',data+dllName,'ascii')
    ;[dllName,addresses,pointers,ordinals].forEach((pos,i)=>u32(table+[12,28,32,36][i],dataRva+pos))
    u32(table+16,1)
    u32(table+20,symbols.length)
    u32(table+24,symbols.length)
    symbols.forEach((symbol,i)=>{
      u32(data+addresses+i*4,textRva+symbol.offset)
      u32(data+pointers+i*4,dataRva+names[i])
      u16(data+ordinals+i*2,i)
      symbol.encoded.copy(image,data+names[i])
    })
  }
  if (relocSize) {
    directory(5, dataRva+reloc, relocSize)
    let pos = data + reloc
    for (const [page,entries] of pages) {
      const block = 8 + align(entries.length*2,4)
      u32(pos,page)
      u32(pos+4,block)
      entries.forEach((entry,i)=>u16(pos+8+i*2,entry))
      pos += block
    }
  }
  bytes.copy(image, headersSize)
  for (const {offset,target} of codePointers) u32(headersSize+offset,base+textRva+target)
  for (const { offset, slot } of staticRefs) {
    image.writeInt32LE(staticRva + slot * 4 + (i386 ? base : -(textRva + offset + 4)), headersSize + offset)
  }
  function patchDataReference(codeOffset: number, dataOffset: number): void {
    image.writeInt32LE(dataRva + dataOffset + (i386 ? base : -(textRva + codeOffset + 4)), headersSize + codeOffset)
  }
  for (const { offset, dll, name } of imports) patchDataReference(offset, importSlots.get(importKey(dll, name))!)
  for (const { offset, value, encoding } of strings) {
    patchDataReference(offset, readOnlyStrings.get(stringKey(value, encoding))!.offset)
  }
  for (const { value, offset, encoding } of readOnlyStrings.values()) {
    if (encoding === 'managed' || encoding === 'latin1') {
      writeLiteralHeader(image, data + offset, Buffer.byteLength(value, encoding === 'managed' ? 'utf8' : encoding))
    }
    image.write(value, data + offset, encoding === 'managed' ? 'utf8' : encoding)
  }
  for (const [index, group] of groups.entries()) {
    const descriptor = data + index * 20
    u32(descriptor, dataRva + group.lookup)
    u32(descriptor + 12, dataRva + group.nameOffset)
    u32(descriptor + 16, dataRva + group.iat)
    image.write(group.dll, data + group.nameOffset, 'ascii')
    for (const [thunk, name] of group.names.entries()) {
      const ordinal = dllOrdinal(name)
      if (ordinal !== undefined) {
        for (const table of [group.lookup, group.iat]) {
          const slot = data + table + thunk * pointer
          if (i386) u32(slot, 0x80000000 + ordinal)
          else image.writeBigUInt64LE(0x8000000000000000n + BigInt(ordinal), slot)
        }
        continue
      }
      const hintName = hintNames.get(importKey(group.dll, name))!
      u32(data + group.lookup + thunk * pointer, dataRva + hintName)
      u32(data + group.iat + thunk * pointer, dataRva + hintName)
      importNameBytes(name).copy(image, data + hintName + 2)
    }
  }
  for(const [i,entry] of runtime.imports.entries()){
    const offset=data+20*(groups.length+i)
    u32(offset,entry.lookup)
    u32(offset+12,entry.dll)
    u32(offset+16,entry.iat)
  }
  externalFrames.copy(image,data+functionTable)
  let unwindOffset = unwind
  for (const [index, frame] of frames.entries()) {
    const offset = data + functionTable + externalFrames.length + index * 12
    u32(offset, textRva + frame.start)
    u32(offset + 4, textRva + frame.end)
    u32(offset + 8, dataRva + unwindOffset)
    frame.unwind.copy(image, data + unwindOffset)
    unwindOffset += frame.unwind.length
  }
  return image
}
