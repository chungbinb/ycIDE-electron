import { verify } from 'node:crypto'
import { Readable } from 'node:stream'
import { releaseChannel } from '../shared/releaseChannel'

const testKey = 'MCowBQYDK2VwAyEA9dX6sMQgAQIYRgyDdagF6A3R+75I88NB1EWcyDZxS4s='
const keys = {
  internal: testKey,
  beta: testKey,
  stable: 'MCowBQYDK2VwAyEAZY/JjJDSIMvC4cAPYsFTENjH2WVlfDOKkCUwYkPVULg='
}
type Channel = keyof typeof keys
type Release = { schema: number; platform: string; version: string; channel: Channel; notes: string; manifest: string; manifestSha256: string }
const hex = /^[a-f0-9]{64}$/
const base = 'https://update.ycide.dev:65510/'

function parts(version: string) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version)
  if (!m) throw Error('不支持的版本号 ' + version)
  const numbers = m.slice(1).filter(Boolean).map(Number)
  if (!numbers.every(Number.isSafeInteger)) throw Error('无效版本号')
  return numbers
}
export function channelOf(version: string): Channel {
  return parts(version).length === 4 ? 'beta' : releaseChannel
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
      (parts(info.version).length === 4) !== (channel === 'beta') || !hex.test(info.manifestSha256) || typeof info.notes !== 'string' ||
      info.manifest !== 'manifests/win-x64/' + channel + '/' + info.version + '-' + info.manifestSha256 + '.json')
    throw Error('更新通道或版本信息错误')
  return info
}

export async function metadata(path: string, limit: number) {
  const res = await fetch(base + path, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000)
  })
  if (!res.body || res.status !== 200) throw Error('更新服务器响应异常 HTTP ' + res.status)
  const input = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>)
  const chunks: Buffer[] = []
  for await (const chunk of input) {
    limit -= chunk.length
    if (limit < 0) throw Error('更新数据过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
