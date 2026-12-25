import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { encodeLibrary } from './yclib.mjs'

const [manifest, implementation, destination, ...args] = process.argv.slice(2)
if (!destination) throw Error('用法 node pack.mjs 清单.json 实现.eyc|主实现.dll 输出目录 [x86.dll] [--source 文件.cpp 文件.hpp ...]')
const doc = JSON.parse(readFileSync(manifest, 'utf8'))
const id = doc.library
if (typeof id !== 'string' || !/^[a-z][a-z0-9_]{0,47}$/.test(id)) throw Error('库标识无效')
const files = new Map()
function add(name, path) {
  if (files.has(name)) throw Error('重复文件 ' + name)
  const data = readFileSync(path)
  files.set(name, data)
  return { entry: name, sha256: createHash('sha256').update(data).digest('hex') }
}
const source = /\.eyc$/i.test(implementation)
if (!source && !/\.dll$/i.test(implementation)) throw Error('需要 .eyc 或 .dll')
const win = { language: source ? 'yc-source-v1' : 'yc-abi-v1', ...add(source ? id+'.eyc' : 'yc-'+id+'-v1.dll', implementation) }
if (source) {
  if (args.length) throw Error('源码实现只接受一个 .eyc 文件')
  doc.target = 'windows'
} else {
  if (args.length && args[0] !== '--source') {
    if (doc.target !== 'windows-x64') throw Error('仅 windows-x64 主实现可附加 x86 DLL')
    win.x86 = add('yc-'+id+'-v1-x86.dll', args.shift())
  }
  if (args.length) {
    if (args.shift() !== '--source' || !args.length) throw Error('请用 --source 显式列出要公开的源码')
    win.sources = args.map(path => {
      if (!/\.(cpp|hpp|h|c)$/.test(path)) throw Error('附带源码类型无效')
      return add(basename(path), path)
    })
  }
}
doc.implementations = { windows: win }
files.set(id+'.commands.ycmd.json', Buffer.from(JSON.stringify(doc, null, 2)+'\n'))
const archive = encodeLibrary(files)
mkdirSync(destination, { recursive: true })
const path = resolve(destination, id+'.yclib')
writeFileSync(path, archive, { flag: 'wx' })
console.log(path)
