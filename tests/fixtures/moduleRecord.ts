import iconv from 'iconv-lite'

export function u32(value: number) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0)
  return buffer
}
const cat = (...parts: Buffer[]) => Buffer.concat(parts)
const block = (data: Buffer) => cat(u32(data.length), data)
const gbk = (value: string) => block(iconv.encode(value, 'gbk'))

type RecordInput = {
  name: string
  path: string
  fileSize?: number
  version?: number
  ranges?: [number, number][]
}

export function moduleRecordSection(records: RecordInput[]) {
  const rows = records.map(({ name, path, fileSize, version = 2, ranges = [] }) => {
    const starts = block(cat(...ranges.map(([id]) => u32(id))))
    const counts = block(cat(...ranges.map(([, count]) => u32(count))))
    return cat(u32(version), u32(fileSize ?? 0), Buffer.alloc(8), Buffer.alloc(version >= 2 ? 4 : 0),
      gbk(name), gbk(path), starts, counts)
  })
  return cat(u32(rows.length), ...rows)
}

// 与导入器无共享序列化代码。构造一个 .e 调用 .ec 公开子程序并引用其类型的最小二进制工程。
function section(key: number, name: string, data: Buffer) {
  const header = Buffer.alloc(100)
  u32(353465113).copy(header)
  const mask = u32(key)
  mask.copy(header, 8)
  iconv.encode(name, 'gbk').copy(header, 12)
  for (let i = 0; i < 30; i++) header[12 + i] ^= mask[(i + 1) % 4]
  u32(data.length).copy(header, 56)
  return cat(header, data)
}

function list(...rows: [number, Buffer][]) {
  return cat(u32(rows.length * 8), ...rows.map(([id]) => u32(id)), Buffer.alloc(rows.length * 4), ...rows.map(([, data]) => data))
}

function variable(id: number, type: number, name: string) {
  const data = cat(u32(type), Buffer.alloc(3), iconv.encode(name, 'gbk'), Buffer.alloc(2))
  return cat(u32(1), u32(12 + data.length), u32(id), u32(0), block(data))
}

const integer = 0x80000301
const typeId = 0x41000001
const host = 0x09000001
const stub = 0x09000002
const entry = 0x04000001
const command = 0x04000002

function assembly(name: string, method: number, variables: Buffer = Buffer.alloc(8)) {
  return cat(Buffer.alloc(8), gbk(name), u32(0), block(u32(method)), variables)
}

function method(owner: number, name: string, flags: number, expression: Buffer = Buffer.alloc(0)) {
  return cat(u32(owner), u32(flags), u32(integer), gbk(name), u32(0), Buffer.alloc(36), block(expression))
}

function call(tag: number, id: number, library: number, args: Buffer = Buffer.alloc(0)) {
  return cat(Buffer.from([tag]), u32(id), u32(library & 0xffff), Buffer.alloc(8), Buffer.from([0x36]), args, Buffer.from([1]))
}

function program(classes: Buffer, methods: Buffer, flags: number) {
  const member = variable(0x35000001, integer, flags ? '编号' : '工程独有字段')
  const types = list([typeId, cat(u32(flags), gbk('订单记录'), u32(0), member)])
  const code = cat(Buffer.alloc(38), classes, methods, Buffer.alloc(8), types, u32(0))
  return cat(u32(1415007811), u32(1196576837), section(0x03007319, '程序段', code))
}

export const orderModule = program(
  list([host, assembly('模块程序集', entry)]),
  list([entry, method(host, '读订单号', 8, call(0x6a, 13, 0, cat(Buffer.from([0x3b]), u32(73))))]),
  1,
)

export const orderReference: RecordInput = {
  name: '订单', path: 'lib\\订单.ec', fileSize: orderModule.length,
  ranges: [[stub, 1], [command, 1], [typeId, 1]],
}

export function orderProject(localType = false, records = moduleRecordSection([orderReference])) {
  const classes = list(
    [host, assembly('主程序集', entry, variable(0x15000001, typeId, '当前记录'))],
    [stub, assembly('__HIDDEN_TEMP_MOD__', command)],
  )
  const methods = list(
    [entry, method(host, '_启动子程序', 0, call(0x6a, 13, 0, call(0x21, command, -2)))],
    [command, method(stub, '读订单号', 0x80)],
  )
  return cat(program(classes, methods, localType ? 0 : 2), section(0x0c007319, '易模块记录段', records))
}
