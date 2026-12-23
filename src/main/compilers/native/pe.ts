import type { encodeX64 } from './x64'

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
const OPTIONAL_SIZE = 0xf0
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
function windowManifest(rva: number): Buffer {
  const xml = Buffer.from(manifestXml('amd64'))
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

export function writePeImage({ bytes, frames, imports, strings, staticRefs, staticBytes, subsystem }: ReturnType<typeof encodeX64>): Buffer {
  const textRva = SECTION_ALIGNMENT
  const dataRva = align(textRva + bytes.length, SECTION_ALIGNMENT)
  const textRawSize = align(bytes.length, FILE_ALIGNMENT)
  const dllImports = new Map<string, Set<string>>()
  for (const { dll, name } of imports) {
    const names = dllImports.get(dll) ?? new Set<string>()
    names.add(name)
    dllImports.set(dll, names)
  }
  let dataSize = (dllImports.size + 1) * 20 // Include the terminating import descriptor.
  const importSize = dataSize
  function reserve(size: number, alignment = 1): number {
    const offset = align(dataSize, alignment)
    dataSize = offset + size
    return offset
  }
  const groups = Array.from(dllImports, ([dll, names]) => ({
    dll,
    names: [...names],
    lookup: reserve((names.size + 1) * 8, 8),
    iat: 0,
    nameOffset: 0,
  }))
  const iat = align(dataSize, 8)
  for (const group of groups) group.iat = reserve((group.names.length + 1) * 8, 8)
  const iatSize = dataSize - iat
  const importSlots = new Map<string, number>()
  const hintNames = new Map<string, number>()
  const importKey = (dll: string, name: string): string => dll + '\0' + name
  for (const group of groups) {
    group.nameOffset = reserve(Buffer.byteLength(group.dll, 'ascii') + 1)
    for (const [index, name] of group.names.entries()) {
      const key = importKey(group.dll, name)
      importSlots.set(key, group.iat + index * 8)
      hintNames.set(key, reserve(2 + importNameBytes(name).length + 1, 2))
    }
  }
  const readOnlyStrings = new Map<string, (typeof strings)[number]>()
  const stringKey = (value: string, encoding: string): string => encoding + '\0' + value
  for (const { value, encoding } of strings) {
    const key = stringKey(value, encoding)
    if (!readOnlyStrings.has(key)) {
      const width = encoding === 'utf16le' ? 2 : 1
      const managed = encoding === 'managed' || encoding === 'latin1'
      const length = Buffer.byteLength(value, encoding === 'managed' ? 'utf8' : encoding)
      const prefix = managed ? 8 : 0
      const offset = reserve(prefix + length + width, managed ? 8 : width) + prefix
      readOnlyStrings.set(key, { offset, value, encoding })
    }
  }
  const unwind = reserve(frames.reduce((size, frame) => size + frame.unwind.length, 0), 4)
  const functionTableSize = frames.length * 12
  const functionTable = reserve(functionTableSize, 4)
  const resourceOffset = align(dataSize, 4)
  const manifest = subsystem === 2 ? windowManifest(dataRva + resourceOffset) : undefined
  if (manifest) reserve(manifest.length, 4)
  const dataRawSize = align(dataSize, FILE_ALIGNMENT)
  const optional = PE_OFFSET + 24
  const sectionTable = optional + OPTIONAL_SIZE
  const sectionCount = staticBytes ? 3 : 2
  const staticRva = align(dataRva + dataSize, SECTION_ALIGNMENT)
  const headersSize = align(sectionTable + sectionCount * 40, FILE_ALIGNMENT)
  const image = Buffer.alloc(headersSize + textRawSize + dataRawSize)
  const u16 = (offset: number, value: number): void => { image.writeUInt16LE(value, offset) }
  const u32 = (offset: number, value: number): void => { image.writeUInt32LE(value, offset) }
  const u64 = (offset: number, value: bigint): void => { image.writeBigUInt64LE(value, offset) }

  image.write('MZ', 0, 'ascii')
  u32(0x3c, PE_OFFSET)
  image.write('PE\0\0', PE_OFFSET, 'ascii')
  u16(PE_OFFSET + 4, 0x8664) // AMD64
  u16(PE_OFFSET + 6, sectionCount)
  u16(PE_OFFSET + 20, OPTIONAL_SIZE)
  u16(PE_OFFSET + 22, 0x23) // executable, large-address aware, relocations stripped

  u16(optional, 0x20b) // PE32+
  u32(optional + 4, textRawSize)
  u32(optional + 8, dataRawSize)
  u32(optional + 12, align(staticBytes, FILE_ALIGNMENT))
  u32(optional + 16, textRva)
  u32(optional + 20, textRva)
  u64(optional + 24, 0x140000000n)
  u32(optional + 32, SECTION_ALIGNMENT)
  u32(optional + 36, FILE_ALIGNMENT)
  u16(optional + 40, 6)
  u16(optional + 48, 6)
  u32(optional + 56, align(staticRva + staticBytes, SECTION_ALIGNMENT))
  u32(optional + 60, headersSize)
  u16(optional + 68, subsystem)
  u16(optional + 70, 0x100) // NX compatible
  u64(optional + 72, 0x100000n)
  u64(optional + 80, 0x1000n)
  u64(optional + 88, 0x100000n)
  u64(optional + 96, 0x1000n)
  u32(optional + 108, 16) // directory count

  function directory(index: number, rva: number, size: number): void {
    const offset = optional + 112 + index * 8
    u32(offset, rva)
    u32(offset + 4, size)
  }
  directory(1, dataRva, importSize)
  directory(3, dataRva + functionTable, functionTableSize) // x64 runtime function table
  directory(12, dataRva + iat, iatSize)

  function section(offset: number, name: string, size: number, rva: number, rawSize: number, rawOffset: number, flags: number): void {
    image.write(name, offset, 'ascii')
    u32(offset + 8, size)
    u32(offset + 12, rva)
    u32(offset + 16, rawSize)
    u32(offset + 20, rawOffset)
    u32(offset + 36, flags)
  }
  const data = headersSize + textRawSize
  section(sectionTable, '.text', bytes.length, textRva, textRawSize, headersSize, 0x60000020)
  section(sectionTable + 40, '.rdata', dataSize, dataRva, dataRawSize, data, 0x40000040)
  // 无文件负载的独立可读写零初始化区，由 Windows 装载时分配。
  if (staticBytes) section(sectionTable + 80, '.bss', staticBytes, staticRva, 0, 0, 0xc0000080)

  if (manifest) {
    directory(2, dataRva + resourceOffset, manifest.length)
    manifest.copy(image, data + resourceOffset)
  }
  bytes.copy(image, headersSize)
  for (const { offset, slot } of staticRefs) {
    image.writeInt32LE(staticRva + slot * 4 - (textRva + offset + 4), headersSize + offset)
  }
  function patchDataReference(codeOffset: number, dataOffset: number): void {
    image.writeInt32LE(dataRva + dataOffset - (textRva + codeOffset + 4), headersSize + codeOffset)
  }
  for (const { offset, dll, name } of imports) patchDataReference(offset, importSlots.get(importKey(dll, name))!)
  for (const { offset, value, encoding } of strings) {
    patchDataReference(offset, readOnlyStrings.get(stringKey(value, encoding))!.offset)
  }
  for (const { value, offset, encoding } of readOnlyStrings.values()) {
    if (encoding === 'managed' || encoding === 'latin1') {
      u32(data + offset - 8, 0xffffffff) // 只读常量不修改计数
      u32(data + offset - 4, Buffer.byteLength(value, encoding === 'managed' ? 'utf8' : encoding))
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
      const hintName = hintNames.get(importKey(group.dll, name))!
      u32(data + group.lookup + thunk * 8, dataRva + hintName)
      u32(data + group.iat + thunk * 8, dataRva + hintName)
      importNameBytes(name).copy(image, data + hintName + 2)
    }
  }
  let unwindOffset = unwind
  for (const [index, frame] of frames.entries()) {
    const offset = data + functionTable + index * 12
    u32(offset, textRva + frame.start)
    u32(offset + 4, textRva + frame.end)
    u32(offset + 8, dataRva + unwindOffset)
    frame.unwind.copy(image, data + unwindOffset)
    unwindOffset += frame.unwind.length
  }
  return image
}
