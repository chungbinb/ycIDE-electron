import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, readdir, rm, stat, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createZstdCompress, zstdCompressSync } from 'node:zlib'
import { Transform } from 'node:stream'
import semver from 'semver'

export const sha = data => createHash('sha256').update(data).digest('hex')
// 独立 Zstd 帧串联，旧客户端可继续整文件解压。清单记录帧长与原始块摘要。
function exeFrames(blocks) {
  return new Transform({
    transform(chunk, _, callback) {
      try {
        const frame = zstdCompressSync(chunk)
        blocks.push([frame.length, sha(chunk)])
        callback(null, frame)
      } catch (error) { callback(error) }
    }
  })
}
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
      const blocks = path === 'ycIDE.exe' ? [] : undefined
      const input = createReadStream(join(root, path), { highWaterMark: 65536 })
      const hash = createHash('sha256')
      input.on('data', chunk => hash.update(chunk))
      const packed = blocks ? exeFrames(blocks) : createZstdCompress()
      const digest = createHash('sha256')
      packed.on('data', chunk => digest.update(chunk))
      const local = join(cache, String(files.length))
      await pipeline(input, packed, createWriteStream(local))
      const sha256 = hash.digest('hex')
      const compressedSha256 = digest.digest('hex')
      const compressedSize = (await stat(local)).size
      objects.set(compressedSha256, { local, compressedSize, compressedSha256 })
      if (blocks && blocks.length !== Math.ceil(input.bytesRead / 65536)) throw Error('主程序分块不完整')
      files.push({ path, size: input.bytesRead, sha256, compressedSize, compressedSha256, blocks })
    }
  }
  await walk('')
  if (!files.some(f => f.path === 'ycIDE.exe' && f.size) ||
      !files.some(f => f.path === 'resources/app.asar' && f.size)) throw Error('Windows 包不完整')
  return { files, objects }
}

// 每个文件仍是独立的 Zstd 帧。只拼接新增帧，旧文件沿用已签名的字节范围。
async function pack(files, objects, previous, cache) {
  const limit = 8 * 1024 * 1024
  const locations = new Map(), transfers = new Map()
  for (const f of previous) {
    if (!objects.has(f.compressedSha256)) continue
    const { object, offset, objectSize } = f
    const match = /^objects\/v1\/([a-f0-9]{64})\.pack$/.exec(object)
    if (!match) continue
    locations.set(f.compressedSha256, { object, offset, objectSize })
    transfers.set(object, { compressedSize: objectSize, compressedSha256: match[1] })
  }
  let batch = [], size = 0
  async function flush() {
    if (!batch.length) return
    let { local, compressedSha256: digest } = batch[0]
    if (batch.length > 1) {
      const bytes = Buffer.allocUnsafe(size)
      let cursor = 0
      for (const obj of batch) cursor += (await readFile(obj.local)).copy(bytes, cursor)
      if (cursor !== size) throw Error('临时压缩文件长度错误')
      digest = sha(bytes)
      local = join(cache, digest + '.pack')
      await writeFile(local, bytes)
    }
    const object = 'objects/v1/' + digest + '.pack'
    transfers.set(object, { local, compressedSize: size, compressedSha256: digest })
    let offset = 0
    for (const obj of batch) {
      locations.set(obj.compressedSha256, { object, offset, objectSize: size })
      offset += obj.compressedSize
    }
    batch = []
    size = 0
  }
  for (const obj of objects.values()) {
    if (locations.has(obj.compressedSha256)) continue
    if (size + obj.compressedSize > limit) await flush()
    batch.push(obj)
    size += obj.compressedSize
  }
  await flush()
  for (const file of files) Object.assign(file, locations.get(file.compressedSha256))
  return transfers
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

export async function publish({ root, channel, version, notes, key, store, preview = false }) {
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
  let previous = []
  if (old) {
    const bytes = await store.readManifest(old.manifest)
    if (sha(bytes) !== old.manifestSha256) throw Error('历史清单校验失败')
    previous = JSON.parse(bytes).files
  }
  const cache = await mkdtemp(join(tmpdir(), 'ycide-zstd-'))
  try {
    const { files, objects } = await scan(root, cache)
    const transfers = await pack(files, objects, previous, cache)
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
    const pending = await store.missing(transfers)
    if (pending.some(([, obj]) => !obj.local)) throw Error('历史文件包缺失或大小不符，需从备份恢复')
    const bytes = pending.reduce((n, [, obj]) => n + obj.compressedSize, 0)
    console.log({ version, files: files.length, unique: objects.size, uploads: pending.length, bytes })
    if (preview || (old?.version === version && !pending.length && old.notes === notes))
      return { uploads: pending.length, bytes }
    if (!old && store.verifyExisting) {
      const needed = new Set(pending.map(([path]) => path))
      await store.verifyExisting([...transfers].filter(([path]) => !needed.has(path)))
    }
    await store.upload(pending)
    await store.putMetadata(path, manifest)
    check(await current())
    await store.putMetadata(latest, signed)
    return { uploads: pending.length, bytes }
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
}
