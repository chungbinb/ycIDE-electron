import { execFileSync } from 'node:child_process'
import { readLibraryFile } from '../sdk/native/yclib.mjs'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const args = new Map()
for (let i = 2; i < process.argv.length; i += 1) {
  const value = process.argv[i]
  if (!value.startsWith('--')) continue
  const key = value.slice(2)
  const next = process.argv[i + 1]
  if (next && !next.startsWith('--')) {
    args.set(key, next)
    i += 1
  } else {
    args.set(key, 'true')
  }
}

const sourceRoot = args.get('source') || 'out/native-sdk/packages'
const outRoot = args.get('out') || 'dist/libraries'
const packageDir = args.get('packages-dir') || join(outRoot, 'packages')
const baseUrl = (args.get('base-url') || 'https://ycide.dev/libraries/packages').replace(/\/$/, '')

// Publish only final artifacts. Walking development folders here could leak
// implementation files even when a developer opted for a binary-only package.
if (!existsSync(sourceRoot)) throw Error('请用 --source 指定已打包的 .yclib 所在目录')
const libraries = []
const seen = new Set()
for (const entry of readdirSync(sourceRoot, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.yclib$/i.test(entry.name)) continue
  const path = resolve(sourceRoot, entry.name)
  const { id, files } = readLibraryFile(path)
  if (seen.has(id)) throw Error('存在多个同名支持库 ' + id)
  seen.add(id)
  const manifest = JSON.parse(files.get(id + '.commands.ycmd.json').toString('utf8'))
  const packageFileName = id + '.yclib'
  const data = readFileSync(path)
  libraries.push({
    kind: 'library', id, displayName: manifest.libraryDisplayName, version: manifest.libraryVersion,
    packageFileName, packageUrl: baseUrl + '/' + encodeURIComponent(packageFileName),
    packageSha256: createHash('sha256').update(data).digest('hex'), size: data.length,
    supportedPlatforms: ['windows'], publishedAt: new Date().toISOString(),
  })
  execFileSync(process.execPath, [resolve('out/ycc0/ycc0.cjs'), 'check-library', path], {stdio:'inherit',windowsHide:true})
  mkdirSync(packageDir, { recursive: true })
  const out = resolve(packageDir, packageFileName)
  if (out !== path) writeFileSync(out, data)
}
if (!libraries.length) throw Error('没有可发布的 .yclib 文件，已保留原索引')

const index = {
  schemaVersion: '1.0',
  updatedAt: new Date().toISOString(),
  libraries: libraries.sort((a, b) => a.id.localeCompare(b.id)),
}

mkdirSync(outRoot, { recursive: true })
writeFileSync(join(outRoot, 'index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf-8')

console.log(`Packaged ${basename(sourceRoot)} libraries: ${libraries.length}`)
