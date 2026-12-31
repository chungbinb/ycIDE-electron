import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { inspectModule } from '../../modules'

// Small deterministic UTF-8 ZIP, no external runtime dependency for ycc0.
// Only explicit entries are accepted, never a recursive project directory.
function archive(entries: [string, Buffer][]) {
  const chunks:Buffer[]=[], directory:Buffer[]=[]
  let offset=0
  for(const [file,data] of entries){
    const name=Buffer.from(file)
    if(!name.length || name.length>65535 || /[\/\\:\0\r\n]/.test(file)) throw Error('分发文件名无效')
    const bytes=deflateRawSync(data)
    const header=Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(0x800,6)
    header.writeUInt16LE(8,8)
    header.writeUInt16LE(33,12) // DOS 1980-01-01
    header.writeUInt32LE(crc32(data),14)
    header.writeUInt32LE(bytes.length,18)
    header.writeUInt32LE(data.length,22)
    header.writeUInt16LE(name.length,26)
    chunks.push(header,name,bytes)
    const record=Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    record.writeUInt16LE(20,4)
    header.copy(record,6,4)
    record.writeUInt32LE(offset,42)
    directory.push(record,name)
    offset+=header.length+name.length+bytes.length
  }
  const central=Buffer.concat(directory)
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length,8)
  end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(central.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...chunks,central,end])
}

export function modulePackage(file:string, image:Buffer) {
  const name=basename(file)
  const {info}=inspectModule(name,image)
  const sha256=createHash('sha256').update(image).digest('hex')
  const meta=info.metadata
  const lines=[
    meta?.name || info.name, '版本 '+(meta?.version||'未指定'), '作者 '+(meta?.author||'未填写'),
    meta?.description || '', 'Windows  '+(info.architectures?.join(' / ')||'引用时按目标编译'),
    '解压后，在 ycIDE 的模块引用表中添加 '+name+'。请自行准备所需第三方 DLL。',
    '打包时的引用：'+(info.dependencies.join('、')||'无'), '', '公开接口',
    ...info.symbols.map(s=>s.category+' '+(s.ownerTypeName?s.ownerTypeName+'.':'')+s.name+
      (s.callable?' ('+s.params.map(p=>p.name+': '+p.type).join(', ')+')':'')+
      (s.returnType?' → '+s.returnType:'')+' '+s.description),
  ]
  return archive([[name,image],['接口.json',Buffer.from(JSON.stringify({...info,sha256},null,2))],
    ['说明.txt',Buffer.from(lines.join('\r\n'))],['SHA256SUMS',Buffer.from(sha256+'  '+name+'\n')]])
}
