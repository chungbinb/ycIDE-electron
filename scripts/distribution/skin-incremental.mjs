// 离线验收。两个参数为已核对的 Windows 解压目录，第三个为测试产物父目录。
// 只在全新临时目录演练文件替换。临时密钥不会落盘，也不连接发布服务器。
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { publish, decodeLatest, sha } from '../update/publish.mjs'
import { isPersonalPath } from './release-paths.mjs'
import { inventory, packagePath, save } from './archive.mjs'

const [before, after, parent] = process.argv.slice(2)
assert(before && after && parent, '请指定旧版、候选包、输出目录')
mkdirSync(parent, { recursive: true })
const work = mkdtempSync(join(resolve(parent), 'delta-'))
const install = join(work, 'app')
const data = new Map()
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const store = {
  readLatest: (path) => data.get(path),
  readManifest: (path) => data.get(path),
  missing: (objects) => [...objects].filter(([path]) => !data.has(path)),
  async upload(entries) {
    for (const [path, obj] of entries) {
      const bytes = readFileSync(obj.local)
      assert.equal(sha(bytes), obj.compressedSha256)
      assert.equal(bytes.length, obj.compressedSize)
      data.set(path, bytes)
    }
  },
  putMetadata(path, bytes) {
    data.set(path, bytes)
  },
}
const report = { testVersions: true, releases: [], transitions: [] }
async function release(root, version) {
  const stats = await publish({
    root: resolve(root),
    channel: 'internal',
    version,
    notes: 'SK9 离线模拟',
    key: privateKey,
    store,
  })
  const latest = decodeLatest(data.get('internal/latest.json'), publicKey, 'internal')
  const raw = data.get(latest.manifest)
  assert.equal(sha(raw), latest.manifestSha256)
  const files = JSON.parse(raw).files
  const expected = inventory(root, true)
  assert.equal(files.length, Object.keys(expected).filter((path) => !isPersonalPath(path)).length)
  for (const file of files) {
    const path = packagePath(file.path)
    assert.doesNotMatch(
      path,
      /^(compiler|skins|userData|Local Storage|Session Storage|IndexedDB|plugin-storage|theme-config\.json|ide-settings\.json|plugin-state\.json|Preferences|\.ycide-session\.json)(\/|$)/i
    )
    assert.equal(file.sha256, expected[path].sha256, path)
    assert.equal(file.size, expected[path].size, path)
  }
  save(join(work, version + '.json'), JSON.parse(raw))
  report.releases.push({ version, count: files.length, ...stats })
  return new Map(files.map((f) => [f.path, f]))
}
function apply(old, next) {
  const changed = []
  // 与更新器一致，仅覆盖清单文件，目录中的其他内容原样保留。
  for (const [path, file] of next) {
    if (old.get(path)?.sha256 === file.sha256) continue
    const pack = data.get(file.object)
    assert.equal(pack.length, file.objectSize)
    const bytes = pack.subarray(file.offset, file.offset + file.compressedSize)
    assert.equal(sha(bytes), file.compressedSha256, path)
    const raw = zstdDecompressSync(bytes)
    assert.equal(sha(raw), file.sha256, path)
    const dest = join(install, path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, raw)
    changed.push(path)
  }
  const actual = inventory(install)
  assert.equal(readFileSync(personal, 'utf8'), 'edited')
  for (const [path, file] of next) assert.equal(actual[path]?.sha256, file.sha256, path)
  assert.equal(readFileSync(sentinel, 'utf8'), 'personal')
  assert(changed.includes('resources/app.asar'))
  if (old.size) report.transitions.push({ changed, unchanged: next.size - changed.length })
}
const personal = join(install, 'themes', '导入的主题.json')
mkdirSync(dirname(personal), { recursive: true })
writeFileSync(personal, 'edited', { flag: 'wx' })
const sentinel = join(install, 'skins', 'private.ycskin')
mkdirSync(dirname(sentinel), { recursive: true })
writeFileSync(sentinel, 'personal', { flag: 'wx' })
console.log(work)
const first = await release(before, '0.0.1')
const second = await release(after, '0.0.2')
apply(new Map(), first)
apply(first, second)
apply(second, first)
save(join(work, 'result.json'), report)
console.log(
  report.releases,
  report.transitions.map((t) => t.changed.length)
)
