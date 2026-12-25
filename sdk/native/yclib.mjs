// A single bounded, flat container. Publisher tooling and ycc0 share the
// same codec and require only Node built-ins. No extraction on CLI builds.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'

const magic = Buffer.from('YCLIB1\r\n')
export const maxSize = 280 * 1024 * 1024
const digest = data => createHash('sha256').update(data).digest('hex')

function checkName(name, seen) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}\.(json|dll|eyc|cpp|hpp|h|c)$/.test(name) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name) || seen.has(name.toLowerCase())) throw Error('无效或重复的 yclib 文件名 ' + name)
  seen.add(name.toLowerCase())
}
export function encodeLibrary(files) {
  const seen = new Set()
  const data = [], index = []
  let length = 0
  for (const [name, bytes] of files) {
    checkName(name, seen)
    length += bytes.length
    if (!bytes.length || length > maxSize || index.length >= 128) throw Error('yclib 文件数量或大小超限')
    data.push(bytes)
    index.push({ name, size: bytes.length, sha256: digest(bytes) })
  }
  const header = Buffer.from(JSON.stringify(index))
  if (!data.length || length + 12 + header.length > maxSize) throw Error('yclib 内容为空或过大')
  const size = Buffer.alloc(4)
  size.writeUInt32LE(header.length)
  return Buffer.concat([magic, size, header, ...data])
}

export function readLibraryFile(path) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > maxSize) throw Error('需要普通 .yclib 文件，最大 280 MiB')
  return decodeLibrary(readFileSync(path))
}

export function decodeLibrary(data) {
  if (data.length < 12 || data.length > maxSize || !magic.equals(data.subarray(0, 8))) throw Error('无效的 .yclib 文件或不支持的格式版本')
  let pos = data.readUInt32LE(8) + 12
  if (pos > 65548 || pos > data.length) throw Error('yclib 文件索引越界')
  const index = JSON.parse(data.toString('utf8', 12, pos))
  if (!Array.isArray(index) || !index.length || index.length > 128) throw Error('yclib 文件索引无效')
  const files = new Map(), seen = new Set()
  for (const {name, size, sha256} of index) {
    checkName(name, seen)
    if (!Number.isSafeInteger(size) || size <= 0 || size > data.length - pos) throw Error('yclib 文件大小无效 ' + name)
    const bytes = data.subarray(pos, pos + size)
    if (digest(bytes) !== sha256) throw Error('yclib 校验失败 ' + name)
    files.set(name, bytes)
    pos += size
  }
  if (pos !== data.length) throw Error('yclib 存在未声明数据')
  const manifests = [...files.keys()].filter(name => name.endsWith('.commands.ycmd.json'))
  if (manifests.length !== 1) throw Error('yclib 需要唯一 YCMD 清单')
  const id = manifests[0].split('.')[0]
  if (!/^[a-z][a-z0-9_]{0,47}$/.test(id) || manifests[0] !== id + '.commands.ycmd.json') throw Error('yclib 库标识无效')
  return { id, files }
}
