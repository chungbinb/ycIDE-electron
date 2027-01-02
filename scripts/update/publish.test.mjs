import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { zstdDecompressSync } from 'node:zlib'
import { publish, publishLegacyTransition, decodeLatest, sha } from './publish.mjs'
import { archivePaths, buildArchive, extractArchive, publishArchive } from './archive.mjs'

for (const ext of ['.7z', '.zip']) {
  test('用项目自带的 7-Zip 解压含中文和空格的发布包 ' + ext, {skip:process.platform !== 'win32'}, async t => {
    const tool = resolve('node_modules/electron-winstaller/vendor/7z.exe')
    const root = await mkdtemp(join(tmpdir(), 'ycide-发布 测试-'))
    t.after(() => rm(root, { recursive:true, force:true }))
    const archive = join(root, '完整 包' + ext)
    const out = join(root, '解压 目录')
    const name = '中文 主题.json'
    const text = JSON.stringify({ name:'浅色主题' })
    await mkdir(out)
    await writeFile(join(root, name), text)
    execFileSync(tool, ['a', '-bso0', '-bsp0', archive, name], { cwd:root, windowsHide:true })
    extractArchive(archive, out, tool)
    assert.equal(await readFile(join(out, name), 'utf8'), text)
  })
}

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
  return { data, store, publicKey, run, put, root,
    bridge: (preview = false) => publishLegacyTransition({store, key: privateKey, preview}) }
}

test('旧版只迁移一次，内测与正式版使用独立的纯数字版本和完整包目录', async t => {
  const { data, run, put, publicKey, bridge } = await fixture(t)
  await run('0.0.5-beta.74')
  const old = data.get('beta/latest.json')
  await put('Updater.exe', 'internal updater')
  await put('resources/app.asar', 'internal 0.1.0')
  await run('0.1.0', 'internal')
  const current = data.get('internal/latest.json')
  const info = decodeLatest(current, publicKey, 'internal')
  assert.equal(info.version, '0.1.0')
  assert.throws(() => decodeLatest(current, publicKey, 'beta'))
  assert.throws(() => decodeLatest(current, publicKey, 'stable'))
  const files = JSON.parse(data.get(info.manifest)).files
  const oldFiles = JSON.parse(data.get(decodeLatest(old, publicKey, 'beta').manifest)).files
  assert.deepEqual(files.find(f => f.path === 'ycIDE.exe'), oldFiles.find(f => f.path === 'ycIDE.exe'))
  await bridge(true)
  assert.equal(data.get('beta/latest.json'), old)
  const before = data.size
  await bridge()
  const compat = data.get('beta/latest.json')
  const alias = decodeLatest(compat, publicKey, 'beta')
  assert.equal(alias.version, '0.0.5-beta.75')
  assert.match(alias.notes, /内测版 v0\.1\.0/)
  assert.deepEqual(JSON.parse(data.get(alias.manifest)).files, files)
  assert.equal(data.size, before + 1)
  await bridge()
  assert.equal(data.get('beta/latest.json'), compat)
  assert.equal(data.get('stable/latest.json'), undefined)
  await run('0.1.1', 'internal')
  await assert.rejects(bridge(), /停止迁移/)
  await assert.rejects(run('0.1.0', 'internal'), /回退/)
  await assert.rejects(run('0.1.2-beta.1', 'internal'), /版本号/)
  assert.equal(data.get('beta/latest.json'), compat)
  const a = await archiveFixture(t, 'internal')
  await a.sync()
  assert.ok(a.data.has('downloads/internal/ready-1.0.0.7z.png'))
  assert.ok(!a.data.has('downloads/stable/latest.json'))
})

test('兼容清单发布中断不能改变旧入口或混用新清单', async t => {
  const { data, store, run, put, bridge, publicKey } = await fixture(t)
  await run('0.0.5-beta.74')
  const old = data.get('beta/latest.json')
  await run('0.1.0', 'internal')
  await assert.rejects(bridge(), /缺少新更新器/)
  const info = decodeLatest(data.get('internal/latest.json'), publicKey, 'internal')
  data.set(info.manifest, Buffer.from('{}'))
  await assert.rejects(bridge(), /历史清单校验失败/)
  assert.equal(data.get('beta/latest.json'), old)
  data.delete('internal/latest.json')
  await put('Updater.exe', 'updater')
  await run('0.1.0', 'internal')
  store.putMetadata = () => { throw Error('中断') }
  await assert.rejects(bridge(), /中断/)
  assert.equal(data.get('beta/latest.json'), old)
})

test('同一版本的旧 7z 不遮盖新生成的 ZIP，不接受只留下历史文件的构建', async t => {
  const { root } = await fixture(t)
  const base = join(root, 'test')
  await writeFile(base + '.7z', 'old')
  assert.equal(buildArchive(base, () => writeFileSync(base + '.zip', 'new')), '.zip')
  assert.throws(() => buildArchive(base, () => {}), /无法确定/)
})

async function archiveFixture(t, channel = 'beta', ext = '.7z') {
  const { root, store, publicKey, run, data } = await fixture(t)
  const version = channel === 'beta' ? '1.0.0-beta.1' : '1.0.0'
  const local = join(root, 'compiler', 'test' + ext)
  const bytes = Buffer.from('test package')
  await writeFile(local, bytes)
  const digest = sha(bytes)
  const paths = archivePaths(channel, version, ext)
  const log = []
  store.matches = (path, hash) => data.has(path) && sha(data.get(path)) === hash
  store.putArchive = async (path, src, hash, check) => {
    const staged = await readFile(src)
    assert.equal(sha(staged), hash)
    await check()
    data.set(path, staged)
    log.push(path)
  }
  store.pruneDownloads = (folder, obsolete) => {
    assert.equal(folder, paths.folder)
    for (const path of data.keys()) {
      if (path.startsWith(folder + '/') && obsolete(path.slice(folder.length + 1))) data.delete(path)
    }
  }
  const sync = (preview = false) => publishArchive({ store, pub: publicKey, channel, version, local, digest, preview })
  await run(version, channel)
  return { sync, log, paths, data, store, run, version, digest }
}

test('预览不写国内服务器，同版本可补传，重复执行复用已验证的完整包', async t => {
  const { sync, log, paths, data, digest, run, version } = await archiveFixture(t)
  const original = new Map(data)
  await sync(true)
  assert.deepEqual(data, original)
  assert.equal((await run(version)).uploads, 0)
  await sync()
  assert.equal(sha(data.get(paths.path)), digest)
  assert.equal(JSON.parse(data.get('downloads/beta/latest.json')).sha256, digest)
  const marker = 'downloads/beta/ready-1.0.0-beta.1.7z.png'
  assert.ok(data.has(marker))
  data.delete(marker)
  await sync()
  assert.ok(data.has(marker))
  assert.equal(log.length, 1)
  data.set(paths.path, Buffer.from('bad'))
  await sync()
  assert.equal(log.length, 2)
  assert.equal(data.get('beta/latest.json'), original.get('beta/latest.json'))
})

test('正式版 ZIP 和测试版 7z 分开，禁止版本跨通道或混入其他格式', async t => {
  const { sync, data } = await archiveFixture(t, 'stable', '.zip')
  await sync()
  assert.ok(data.has('downloads/stable/ycIDE-win-x64-latest.zip'))
  assert.ok(data.has('downloads/stable/ready-1.0.0.zip.png'))
  assert.ok(!data.has('downloads/beta/latest.json'))
  assert.throws(() => archivePaths('stable', '1.0.0-beta.1', '.7z'))
  assert.throws(() => archivePaths('beta', '1.0.0', '.7z'))
  assert.throws(() => archivePaths('stable', '1.0.0', '.exe'))
})

test('完整包上传失败或版本发生变化时保留原文件，不标记就绪', async t => {
  const { sync, paths, store, data, run } = await archiveFixture(t)
  data.set(paths.path, 'old')
  const upload = store.putArchive
  store.putArchive = async () => { throw Error('中断') }
  await assert.rejects(sync(), /中断/)
  assert.equal(data.get(paths.path), 'old')
  store.putArchive = async (...args) => {
    await run('1.0.0-beta.2')
    await upload(...args)
  }
  await assert.rejects(sync(), /线上增量版本/)
  assert.equal(data.get(paths.path), 'old')
  assert.ok(!data.has(paths.folder + '/' + paths.marker))
  assert.ok(!data.has(paths.folder + '/latest.json'))
})

test('覆盖前撤下旧标记，中断后可重试，切换压缩格式只清理本通道的旧下载', async t => {
  const { sync, paths, store, data } = await archiveFixture(t)
  const oldMarker = 'downloads/beta/ready-1.0.0-beta.0.7z.png'
  const oldFormat = 'downloads/beta/ycIDE-win-x64-latest.zip'
  const keep = ['downloads/stable/ycIDE-win-x64-latest.zip', 'downloads/beta/backup.7z', 'downloads/beta/ready-notes.png']
  for (const path of [paths.path, oldMarker, oldFormat, ...keep]) data.set(path, 'old')
  const upload = store.putArchive
  store.putArchive = async (...args) => {
    await upload(...args)
    assert.ok(!data.has(oldMarker))
    throw Error('重命名后中断')
  }
  await assert.rejects(sync(), /重命名后中断/)
  assert.ok(!data.has(paths.folder + '/' + paths.marker))
  assert.equal(data.get(oldFormat), 'old')
  store.putArchive = upload
  await sync()
  assert.ok(!data.has(oldFormat))
  assert.ok(data.has(paths.folder + '/' + paths.marker))
  for (const path of keep) assert.equal(data.get(path), 'old')
})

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

test('增量只发布预设主题，保留个人皮肤和配置', async t => {
  const { root, put, run, data, publicKey } = await fixture(t)
  for (const dir of ['themes','skins','Local Storage']) await mkdir(join(root,dir))
  for (const path of ['themes/默认浅色.json','themes/自用.json','skins/me.ycskin','Local Storage/session','theme-config.json','plugin-secrets.json','workbench-windows.json']) await put(path,'sample')
  await run('0.1.1','internal')
  const info = decodeLatest(data.get('internal/latest.json'),publicKey,'internal')
  assert.deepEqual(JSON.parse(data.get(info.manifest)).files.map(f=>f.path).filter(path=>/json|session|ycskin/.test(path)),['themes/默认浅色.json'])
})
