import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [manifest, dll, destination, companion] = process.argv.slice(2)
if (!destination) throw new Error('用法 node pack.mjs manifest.json 文件.dll 输出根目录 [附加x86.dll]')
const doc = JSON.parse(readFileSync(manifest, 'utf8'))
const id = doc.library
if (typeof id !== 'string' || !/^[a-z][a-z0-9_]{0,47}$/.test(id)) throw new Error('库标识无效')
const data = readFileSync(dll)
const directory = resolve(destination, id)
const entry = 'yc-' + id + '-v1.dll'
doc.implementations = { windows: { language: 'yc-abi-v1', entry, sha256: createHash('sha256').update(data).digest('hex') } }
const extra = companion ? readFileSync(companion) : undefined
if (extra) {
  if (doc.target !== 'windows-x64') throw Error('仅 windows-x64 主实现可附加 x86 DLL')
  doc.implementations.windows.x86 = { entry: 'yc-'+id+'-v1-x86.dll', sha256: createHash('sha256').update(extra).digest('hex') }
}
mkdirSync(destination, { recursive: true })
mkdirSync(directory)
if (extra) writeFileSync(join(directory,doc.implementations.windows.x86.entry),extra,{flag:'wx'})
writeFileSync(join(directory, entry), data, { flag: 'wx' })
writeFileSync(join(directory, id + '.commands.ycmd.json'), JSON.stringify(doc, null, 2) + '\n', { flag: 'wx' })
console.log(directory)
