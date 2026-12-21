import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [manifest, dll, destination] = process.argv.slice(2)
if (!destination) throw new Error('用法 node pack.mjs manifest.json 文件.dll 输出根目录')
const doc = JSON.parse(readFileSync(manifest, 'utf8'))
const id = doc.library
if (typeof id !== 'string' || !/^[a-z][a-z0-9_]{0,47}$/.test(id)) throw new Error('库标识无效')
const data = readFileSync(dll)
const directory = resolve(destination, id)
const entry = 'yc-' + id + '-v1.dll'
doc.implementations = { windows: { language: 'yc-abi-v1', entry, sha256: createHash('sha256').update(data).digest('hex') } }
mkdirSync(destination, { recursive: true })
mkdirSync(directory)
writeFileSync(join(directory, entry), data, { flag: 'wx' })
writeFileSync(join(directory, id + '.commands.ycmd.json'), JSON.stringify(doc, null, 2) + '\n', { flag: 'wx' })
console.log(directory)
