import { gunzipSync } from 'node:zlib'

const archOf = machine => ({ 332:'x86', 34404:'x64', 43620:'arm64' })[machine] || '0x'+machine.toString(16)
function check(test, message) {
  if (!test) throw Error(message)
}

// 仅解析磁盘上的 PE/COFF，不加载或执行待检 DLL。
export function inspectPE(bytes) {
  const u16 = i => bytes.readUInt16LE(i)
  const u32 = i => bytes.readUInt32LE(i)
  check(bytes.length >= 64 && u16(0) === 0x5a4d, '不是 MZ 文件')
  const pe = u32(60)
  check(pe >= 64 && pe + 24 <= bytes.length && u32(pe) === 0x4550, '无有效 PE 头')
  const arch = archOf(u16(pe+4))
  const opt = pe+24
  const wide = u16(opt) === 0x20b
  check((wide || u16(opt) === 0x10b) && (arch === 'x86' ? !wide : wide), 'PE 可选头与目标架构不符')
  const sectionStart = opt+u16(pe+20)
  const dirs = opt+(wide ? 112 : 96)
  const sections = []
  check(dirs <= sectionStart && sectionStart+40*u16(pe+6) <= bytes.length, 'PE 节表越界')
  for (let i=0;i<u16(pe+6);i++) {
    const pos = sectionStart+40*i
    const rva = u32(pos+12), size = u32(pos+16), offset = u32(pos+20)
    check(!size || offset+size <= bytes.length,'PE 节数据不完整')
    sections.push({rva,size,offset})
  }
  function at(address, size=1) {
    const s = sections.find(s => address>=s.rva && address+size<=s.rva+s.size)
    check(s,'无效 PE 地址 0x'+address.toString(16))
    return s.offset + address-s.rva
  }
  function nameAt(address) {
    const start = at(address)
    const end = bytes.indexOf(0,start)
    check(end>start && end-start<65536,'PE 名称不完整')
    return bytes.toString('ascii',start,end)
  }
  function directory(index) {
    if (u32(dirs-4)<=index) return [0,0]
    const pos = dirs+8*index
    check(pos+8<=sectionStart,'PE 数据目录越界')
    return [u32(pos),u32(pos+4)]
  }

  const exports = new Set()
  const [exportRva] = directory(0)
  if (exportRva) {
    const e = at(exportRva,40), base = u32(e+16), count = u32(e+20), names = u32(e+24)
    const table = count && at(u32(e+28),count*4)
    const strings = names && at(u32(e+32),names*4)
    const ordinals = names && at(u32(e+36),names*2)
    for (let i=0;i<count;i++) if (u32(table+4*i)) exports.add(base+i)
    for (let i=0;i<names;i++) {
      const id = u16(ordinals+2*i)
      check(id < count,'PE 导出序号越界')
      if (exports.has(base+id)) exports.add(nameAt(u32(strings+4*i)))
    }
  }

  const imports = []
  for (const delay of [false,true]) {
    const [addr,size] = directory(delay ? 13 : 1)
    if (!addr) continue
    const stride = delay ? 32 : 20
    for (let pos=0;pos+stride<=size;pos+=stride) {
      const p = at(addr+pos,stride)
      const name = u32(p+(delay ? 4 : 12))
      if (!name) break
      if (delay) check(u32(p)&1,'不支持基于 VA 的延迟导入表')
      const dll = nameAt(name)
      check(/^[^/:\\]+$/.test(dll) && !['.','..'].includes(dll),'无效的依赖名 '+dll)
      const table = delay ? u32(p+16) : (u32(p) || u32(p+16))
      const symbols = []
      for (let rva=table;rva;rva+=wide?8:4) {
        const entry = at(rva,wide ? 8 : 4)
        const value = u32(entry)
        const hi = wide ? u32(entry+4) : value
        if (!hi && !value) break
        symbols.push(hi & 0x80000000 ? value & 0xffff : nameAt(value+2))
      }
      imports.push({ dll, symbols, delay })
    }
  }
  return { arch, dll:!!(u16(pe+22)&0x2000), exports, imports }
}

// Windows .lib 的第一个链接器成员按大端存放符号索引；跳过两个索引和长文件名表，逐对象检查机器类型。
export function inspectStatic(compressed) {
  const data = gunzipSync(compressed,{maxOutputLength:512*1024*1024})
  return inspectArchive(data)
}

export function inspectArchive(data) {
  check(data.toString('ascii',0,8) === '!<arch>\n','不是 COFF 静态库')
  const objects = new Map(), symbols = new Map()
  for (let offset=8;offset<data.length;) {
    const start = offset+60
    const size = Number(data.toString('ascii',offset+48,offset+58).trim())
    check(data.toString('ascii',start-2,start)==='\x60\n' && Number.isSafeInteger(size) && size>=0 &&
      start+size<=data.length,'静态库成员不完整')
    const id = data.toString('ascii',offset,offset+16).trim()
    if (offset === 8 && id === '/') {
      const count = data.readUInt32BE(start)
      check(4+count*4<=size,'静态库符号索引越界')
      const list = data.toString('ascii',start+4+4*count,start+size).split('\0')
      check(list.length>count,'静态库符号索引不完整')
      for (let i=0;i<count;i++) symbols.set(list[i],data.readUInt32BE(start+4+4*i))
    } else if (id!=='/' && id!=='//' && id!=='/SYM64/') {
      check(size>=20,'COFF 对象头不完整')
      const machine = data.readUInt32LE(start)===0xffff0000 ? data.readUInt16LE(start+6) : data.readUInt16LE(start)
      objects.set(offset,archOf(machine))
    }
    offset = start+size+(size%2)
  }
  check(objects.size>0 && symbols.size>0,'静态库缺少对象或符号')
  const archs = [...new Set(objects.values())]
  check(archs.length===1,'静态库内部架构混装 '+archs.join('/'))
  const has = name => objects.has(symbols.get((archs[0] === 'x86' ? '_' : '')+name))
  return { arch:archs[0], objects:objects.size, has }
}
