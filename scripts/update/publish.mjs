import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createZstdCompress } from 'node:zlib'
import semver from 'semver'

export const sha = data => createHash('sha256').update(data).digest('hex')
const json = value => Buffer.from(JSON.stringify(value))

export function checkRelease(channel, version) {
  if (!['beta', 'stable'].includes(channel) || !version || semver.valid(version) !== version)
    throw Error('无效的更新通道或版本号')
}

async function scan(root, cache) {
  const files = [], objects = new Map(), seen = new Set()
  async function walk(dir) {
    const entries = await readdir(join(root, dir), { withFileTypes: true })
    for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (!dir && entry.name.toLowerCase() === 'compiler') continue
      const path = dir + entry.name
      if (/[\\:\x00-\x1f]|[. ]$/.test(entry.name) || seen.has(path.toLowerCase()))
        throw Error('不安全或重复的 Windows 路径 ' + path)
      seen.add(path.toLowerCase())
      if (entry.isDirectory()) { await walk(path + '/'); continue }
      if (!entry.isFile()) throw Error('不允许链接或特殊文件 ' + path)
      const input = createReadStream(join(root, path))
      const hash = createHash('sha256')
      input.on('data', chunk => hash.update(chunk))
      const packed = createZstdCompress()
      const digest = createHash('sha256')
      packed.on('data', chunk => digest.update(chunk))
      const local = join(cache, String(files.length))
      await pipeline(input, packed, createWriteStream(local))
      const sha256 = hash.digest('hex')
      const compressedSha256 = digest.digest('hex')
      const compressedSize = (await stat(local)).size
      const object = 'objects/' + compressedSha256.slice(0, 2) + '/' + compressedSha256 + '.zst'
      objects.set(object, { local, compressedSize, compressedSha256 })
      files.push({ path, size: input.bytesRead, sha256, object, compressedSize, compressedSha256 })
    }
  }
  await walk('')
  if (!files.some(f => f.path === 'ycIDE.exe' && f.size) ||
      !files.some(f => f.path === 'resources/app.asar' && f.size)) throw Error('Windows 包不完整')
  return { files, objects }
}

export function decodeLatest(bytes, key, channel) {
  const { payload, signature } = JSON.parse(bytes)
  const raw = Buffer.from(payload, 'base64')
  if (!verify(null, raw, key, Buffer.from(signature, 'base64'))) throw Error('latest 签名无效')
  const info = JSON.parse(raw)
  if (info.schema !== 1 || info.channel !== channel || info.platform !== 'win-x64')
    throw Error('更新通道或格式不符')
  checkRelease(channel, info.version)
  return info
}

export async function publish({ root, channel, version, notes, key, store }) {
  checkRelease(channel, version)
  if (key.asymmetricKeyType !== 'ed25519') throw Error('需要 Ed25519 私钥')
  const latest = channel + '/latest.json'
  const pub = createPublicKey(key)
  console.log('发布公钥 SPKI (base64)', pub.export({ type: 'spki', format: 'der' }).toString('base64'))
  async function current() {
    const data = await store.readLatest(latest)
    if (!data) return
    const old = decodeLatest(data, pub, channel)
    if (semver.gt(old.version, version)) throw Error('禁止版本回退')
    return old
  }
  const old = await current()
  const cache = await mkdtemp(join(tmpdir(), 'ycide-zstd-'))
  try {
    const { files, objects } = await scan(root, cache)
    const meta = { schema: 1, channel, platform: 'win-x64', version }
    const manifest = json({ ...meta, compression: 'zstd', files })
    const manifestSha256 = sha(manifest)
    const path = 'manifests/win-x64/' + channel + '/' + version + '-' + manifestSha256 + '.json'
    const raw = json({ ...meta, notes, manifest: path, manifestSha256 })
    const signed = json({ payload: raw.toString('base64'), signature: sign(null, raw, key).toString('base64') })
    const check = info => {
      if (info?.version === version && info.manifestSha256 !== manifestSha256)
        throw Error('同版本清单发生变化，请提升版本号')
    }
    check(old)
    const pending = await store.missing(objects)
    const bytes = pending.reduce((n, [, obj]) => n + obj.compressedSize, 0)
    console.log({ version, files: files.length, unique: objects.size, uploads: pending.length, bytes })
    await store.upload(pending)
    await store.putMetadata(path, manifest)
    check(await current())
    await store.putMetadata(latest, signed)
    return { uploads: pending.length, bytes }
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
}
