import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { zstdDecompressSync } from 'node:zlib'
import { publish, decodeLatest, sha } from './publish.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ycide-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = (path, text) => writeFile(join(root, path), text)
  await mkdir(join(root, 'resources'))
  await mkdir(join(root, 'compiler'))
  await put('compiler/zig.exe', 'excluded')
  await put('ycIDE.exe', 'program')
  await put('resources/app.asar', 'v1')
  await put('中文.txt', 'v1')
  const data = new Map()
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const store = {
    readLatest: path => data.get(path),
    readManifest: path => data.get(path),
    missing: objects => [...objects].filter(([path]) => !data.has(path)),
    async upload(entries) {
      for (const [path, obj] of entries) data.set(path, await readFile(obj.local))
    },
    putMetadata(path, bytes) { data.set(path, bytes) }
  }
  function run(version, channel = 'beta', preview = false) {
    return publish({ root, channel, version, key: privateKey, notes: '说明', store, preview })
  }
  return { data, store, publicKey, run, put }
}

test('清单签名覆盖元数据和清单摘要，内容去重，排除工具链，跨通道复用', async t => {
  const { run, put, data, publicKey } = await fixture(t)
  assert.equal((await run('1.0.0-beta.1', 'beta', true)).uploads, 1)
  assert.equal(data.size, 0)
  assert.equal((await run('1.0.0-beta.1')).uploads, 1)
  const first = data.get('beta/latest.json')
  const info = decodeLatest(first, publicKey, 'beta')
  assert.throws(() => decodeLatest(first, publicKey, 'stable'))
  const manifest = data.get(info.manifest)
  assert.equal(sha(manifest), info.manifestSha256)
  const { files } = JSON.parse(manifest)
  assert.equal(files.length, 3)
  for (const f of files) {
    assert.ok(!f.path.startsWith('compiler/'))
    assert.equal(f.objectSize, data.get(f.object).length)
    const blob = data.get(f.object).subarray(f.offset, f.offset + f.compressedSize)
    assert.equal(sha(blob), f.compressedSha256)
    assert.equal(blob.length, f.compressedSize)
    const original = zstdDecompressSync(blob)
    assert.equal(original.length, f.size)
    assert.equal(sha(original), f.sha256)
  }
  assert.equal((await run('1.0.0', 'stable')).uploads, 0)
  assert.equal(data.get('beta/latest.json'), first)
  await put('resources/app.asar', 'v2')
  await assert.rejects(run('1.0.0-beta.1'), /同版本/)
  const diff = await run('1.0.0-beta.10')
  assert.equal(diff.uploads, 1)
  const updated = decodeLatest(data.get('beta/latest.json'), publicKey, 'beta')
  const next = JSON.parse(data.get(updated.manifest)).files
  assert.equal(diff.bytes, next.find(f => f.path === 'resources/app.asar').compressedSize)
  assert.deepEqual(next.find(f => f.path === 'ycIDE.exe'), files.find(f => f.path === 'ycIDE.exe'))
  assert.equal((await run('1.0.0-beta.10')).uploads, 0)
  await assert.rejects(run('1.0.0-beta.9'), /回退/)
})

test('上传中断保留旧入口，重发复用已传对象，入口被篡改时拒绝发布', async t => {
  const { run, put, store, data } = await fixture(t)
  await run('1.0.0')
  const old = data.get('beta/latest.json')
  await put('resources/app.asar', 'v2')
  const write = store.putMetadata
  store.putMetadata = () => { throw Error('中断') }
  await assert.rejects(run('1.0.1'), /中断/)
  assert.equal(data.get('beta/latest.json'), old)
  store.putMetadata = write
  assert.equal((await run('1.0.1')).uploads, 0)
  data.set('beta/latest.json', JSON.stringify({ payload: '', signature: '' }))
  await assert.rejects(run('1.0.2'), /签名/)
})

test('主程序按 64 KiB 分块，旧客户端仍可整文件解压，新客户端只取差异帧', async t => {
  const { run, data, publicKey, put } = await fixture(t)
  const before = Buffer.alloc(2 * 65536 + 37, 65)
  const after = Buffer.from(before)
  after[65536] = 66
  await put('ycIDE.exe', after)
  await run('1.0.0-beta.2')
  const info = decodeLatest(data.get('beta/latest.json'), publicKey, 'beta')
  const file = JSON.parse(data.get(info.manifest)).files.find(f => f.path === 'ycIDE.exe')
  const bytes = data.get(file.object).subarray(file.offset, file.offset + file.compressedSize)
  assert.deepEqual(zstdDecompressSync(bytes), after)
  const result = Buffer.from(before)
  let cursor = 0, fetched = 0
  for (const [i, [length, digest]] of file.blocks.entries()) {
    const start = i * 65536
    if (sha(before.subarray(start, start + 65536)) !== digest) {
      zstdDecompressSync(bytes.subarray(cursor, cursor + length)).copy(result, start)
      fetched++
    }
    cursor += length
  }
  assert.equal(fetched, 1)
  assert.equal(cursor, file.compressedSize)
  assert.equal(sha(result), file.sha256)
})

test('大文件独立成包，历史清单或文件包损坏时不切换版本', async t => {
  const { run, data, publicKey, put } = await fixture(t)
  const { randomBytes } = await import('node:crypto')
  await put('big.bin', randomBytes(9 * 1024 * 1024))
  await run('1.0.0')
  const old = data.get('beta/latest.json')
  const info = decodeLatest(old, publicKey, 'beta')
  const manifest = data.get(info.manifest)
  const big = JSON.parse(manifest).files.find(f => f.path === 'big.bin')
  assert.equal(big.objectSize, big.compressedSize)
  assert.equal(big.offset, 0)
  data.set(info.manifest, Buffer.from('{}'))
  await assert.rejects(run('1.0.1'), /历史清单/)
  data.set(info.manifest, manifest)
  data.delete(big.object)
  await assert.rejects(run('1.0.1'), /历史文件包/)
  assert.equal(data.get('beta/latest.json'), old)
})
