import { build, version as esbuildVersion } from 'esbuild'
import { isBuiltin } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const directory = resolve(root, 'out/ycc0')
const catalog = JSON.parse(readFileSync(resolve(root, 'resources/native/catalog.json'), 'utf8'))
const iconv = JSON.parse(readFileSync(resolve(root, 'resources/native/iconv.json'), 'utf8'))
const host = JSON.parse(readFileSync(resolve(root, 'resources/native/core-host.json'), 'utf8'))
const x86 = JSON.parse(readFileSync(resolve(root,'resources/native/x86/hashes.json'),'utf8'))
const runtimeEntries = [...Object.entries(x86).map(([name,sha256])=>({dll:'x86/'+name,sha256})),host, { dll: 'yc-iconv-v1.dll', ...iconv }, ...Object.values(catalog)]
const files = runtimeEntries.map(entry => entry.dll)
const libraries = Object.fromEntries(runtimeEntries.map(({ dll, sha256 }) => {
  if (dll !== 'yc-core-host.exe' && !/^(?:x86\/)?yc-[a-z0-9]+-v1\.dll$/.test(dll)) throw new Error('原生运行库名称无效 ' + dll)
  const data = readFileSync(resolve(root, 'resources/native', dll))
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('原生运行库校验失败 ' + dll)
  return [dll, data.toString('base64')]
}))
const options = {
  absWorkingDir: root,
  define: { __YCC_LIBS__: JSON.stringify(libraries) },
  entryPoints: ['src/main/compilers/native/cli.ts'],
  platform: 'node', target: 'node22', format: 'cjs', charset: 'utf8',
  bundle: true, write: false, metafile: true,
  banner: { js: '#!/usr/bin/env node' },
}
const artifact = await build(options)
for (const output of Object.values(artifact.metafile.outputs)) {
  for (const dependency of output.imports) {
    if (!isBuiltin(dependency.path)) throw new Error('ycc0 存在外部依赖 ' + dependency.path)
  }
}
const inputs = Object.keys(artifact.metafile.inputs).filter(path => path !== '<define:__YCC_LIBS__>').sort()
if (inputs.some(path => path.includes('node_modules/') || path === 'src/main/compiler.ts' ||
    /^src\/main\/compilers\/native\/(x86|runtime32)\.ts$/.test(path))) {
  throw new Error('ycc0 不应打包 IDE 或旧编译器的运行时依赖')
}
const bytes = artifact.outputFiles[0].contents
const sha256 = createHash('sha256').update(bytes).digest('hex')
const sourceHash = createHash('sha256')
const buildInputs = ['scripts/build-ycc0.mjs', 'package-lock.json', ...files.map(file => 'resources/native/' + file)]
for (const path of [...inputs, ...buildInputs]) {
  sourceHash.update(path + '\0').update(readFileSync(resolve(root, path))).update('\0')
}
let revision
try {
  revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  revision = null
}
mkdirSync(directory, { recursive: true })
writeFileSync(resolve(directory, 'ycc0.cjs'), bytes, { mode: 0o755 })
writeFileSync(resolve(directory, 'build.json'), JSON.stringify({
  stage: 0, baseRevision: revision, sourceSha256: sourceHash.digest('hex'),
  node: process.version, esbuild: esbuildVersion, target: 'windows-x64', targets: ['windows-x64','windows-x86'], sha256, inputs, buildInputs,
  bundle: { platform: options.platform, target: options.target, format: options.format, charset: options.charset },
}, null, 2) + '\n')
