import { createHash, verify } from 'node:crypto'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createZstdDecompress } from 'node:zlib'
import type * as Fs from 'node:fs'

const keys = {
  beta: 'MCowBQYDK2VwAyEA9dX6sMQgAQIYRgyDdagF6A3R+75I88NB1EWcyDZxS4s=',
  stable: 'MCowBQYDK2VwAyEAZY/JjJDSIMvC4cAPYsFTENjH2WVlfDOKkCUwYkPVULg='
}
type Channel = keyof typeof keys
type Release = { schema: number; platform: string; version: string; channel: Channel; notes: string; manifest: string; manifestSha256: string }
export type Entry = { path: string; size: number; sha256: string; object: string; objectSize: number; offset: number; compressedSize: number; compressedSha256: string }
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const hex = /^[a-f0-9]{64}$/
const validSize = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 2 ** 31
const base = 'https://update.ycide.dev:65510/'

function parts(version: string) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version)
  if (!m) throw Error('不支持的版本号 ' + version)
  const numbers = m.slice(1).filter(Boolean).map(Number)
  if (!numbers.every(Number.isSafeInteger)) throw Error('无效版本号')
  return numbers
}
export function channelOf(version: string): Channel {
  return parts(version).length === 4 ? 'beta' : 'stable'
}
export function newer(next: string, local: string) {
  const a = parts(next), b = parts(local)
  if (a.length !== b.length) return false
  const i = a.findIndex((n, index) => n !== b[index])
  return i >= 0 && a[i] > b[i]
}

export function decodeRelease(bytes: Buffer, channel: Channel): Release {
  const envelope = JSON.parse(bytes.toString())
  const raw = Buffer.from(envelope.payload, 'base64')
  const key = Buffer.from(keys[channel], 'base64')
  if (!verify(null, raw, { key, format:'der', type:'spki' }, Buffer.from(envelope.signature, 'base64')))
    throw Error('更新签名无效')
  const info: Release = JSON.parse(raw.toString())
  if (info.schema !== 1 || info.platform !== 'win-x64' || info.channel !== channel ||
      channelOf(info.version) !== channel || !hex.test(info.manifestSha256) || typeof info.notes !== 'string' ||
      info.manifest !== 'manifests/win-x64/' + channel + '/' + info.version + '-' + info.manifestSha256 + '.json')
    throw Error('更新通道或版本信息错误')
  return info
}

export function parseFiles(bytes: Buffer, info: Release): Entry[] {
  if (digest(bytes) !== info.manifestSha256) throw Error('更新清单摘要错误')
  const m = JSON.parse(bytes.toString())
  if (m.schema !== 1 || m.version !== info.version || m.channel !== info.channel ||
      m.platform !== info.platform || m.compression !== 'zstd' || !Array.isArray(m.files)) throw Error('更新清单不匹配')
  const paths = new Set<string>()
  for (const f of m.files as Entry[]) {
    const path = f.path.toLowerCase()
    if (paths.has(path) || /^(compiler|\.ycide-update[^/]*)(\/|$)/.test(path) ||
        path.split('/').some(p => !p || /[. ]$|[\\:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/.test(p)) ||
        !hex.test(f.sha256) || !hex.test(f.compressedSha256) || !/^objects\/v1\/[a-f0-9]{64}\.pack$/.test(f.object) ||
        ![f.size,f.compressedSize,f.offset,f.objectSize].every(validSize) || !f.compressedSize ||
        f.offset + f.compressedSize > f.objectSize) throw Error('不安全的文件记录 ' + f.path)
    paths.add(path)
  }
  if (!paths.has('ycide.exe') || !paths.has('resources/app.asar')) throw Error('更新包不完整')
  return m.files
}

async function request(path: string, f?: Entry) {
  const range = f && f.offset + '-' + (f.offset + f.compressedSize - 1)
  const res = await fetch(base + path, {
    redirect:'error', cache:'no-store', signal: AbortSignal.timeout(f ? 300000 : 30000),
    headers: range ? { Range:'bytes=' + range, 'Accept-Encoding':'identity' } : {}
  })
  if (!res.body || res.status !== (f ? 206 : 200) ||
      (f && res.headers.get('content-range') !== 'bytes ' + range + '/' + f.objectSize)) {
    await res.body?.cancel()
    throw Error('更新服务器响应异常 HTTP ' + res.status)
  }
  return Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>)
}
export async function metadata(path: string, limit: number) {
  const chunks: Buffer[] = []
  for await (const chunk of await request(path)) {
    limit -= chunk.length
    if (limit < 0) throw Error('更新数据过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Electron 将 app.asar 当作目录，调用方传入 original-fs 读取真实文件。
export async function changes(fs: typeof Fs, root: string, files: Entry[]) {
  const directories = new Set<string>()
  const pending: Entry[] = []
  for (const f of files) {
    const segments = f.path.split('/')
    let path = root
    for (const part of segments) {
      path = join(path, part)
      if (directories.has(path)) continue
      const stat = await fs.promises.lstat(path).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (!stat) { pending.push(f); break }
      if (stat.isSymbolicLink()) throw Error('更新路径含链接 ' + path)
      if (path !== join(root,f.path)) {
        if (!stat.isDirectory()) throw Error('目录冲突 ' + path)
        directories.add(path)
        continue
      }
      if (!stat.isFile()) throw Error('文件冲突 ' + path)
      if (stat.size === f.size) {
        const hash = createHash('sha256')
        for await (const chunk of fs.createReadStream(path)) hash.update(chunk)
        if (hash.digest('hex') === f.sha256) continue
      }
      pending.push(f)
    }
  }
  return pending
}

export async function stageFile(fs: typeof Fs, f: Entry, target: string, progress: (bytes: number) => void) {
  const compressed = createHash('sha256'), raw = createHash('sha256')
  let received = 0, written = 0
  const input = await request(f.object, f)
  input.on('data', chunk => {
    received += chunk.length
    if (received > f.compressedSize) input.destroy(Error('下载长度超限'))
    compressed.update(chunk)
    progress(chunk.length)
  })
  const decoder = createZstdDecompress()
  decoder.on('data', chunk => {
    written += chunk.length
    if (written > f.size) decoder.destroy(Error('解压长度超限'))
    raw.update(chunk)
  })
  await pipeline(input, decoder, fs.createWriteStream(target,{flags:'wx'}))
  if (received !== f.compressedSize || written !== f.size || compressed.digest('hex') !== f.compressedSha256 ||
      raw.digest('hex') !== f.sha256) throw Error('文件校验失败 ' + f.path)
}
