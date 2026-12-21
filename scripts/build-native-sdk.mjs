import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import AdmZip from 'adm-zip'

const directory = resolve('out/native-sdk')
const stage = mkdtempSync(join(tmpdir(), 'yc-native-sdk-'))
const sdk = resolve('sdk/native')
const cli = resolve('out/ycc0/ycc0.cjs')
const opts = { stdio: 'inherit', windowsHide: true }
try {
  mkdirSync(directory, { recursive: true })
  const dll = join(stage, 'demo.dll')
  const pkg = join(stage, 'democalc')
  execFileSync(resolve('compiler/zig/zig.exe'), ['c++', '-std=c++17', '-target', 'x86_64-windows-gnu',
    '-shared', '-O1', '-s', join(sdk, 'example/demo.cpp'), '-luser32', '-o', dll], opts)
  execFileSync(process.execPath, [join(sdk, 'pack.mjs'), join(sdk, 'example/manifest.json'), dll, stage], opts)
  execFileSync(process.execPath, [cli, 'check-library', pkg], opts)
  const zip = new AdmZip()
  for (const file of ['bridge.hpp', 'yc-sdk.hpp', 'README.md', 'pack.mjs']) zip.addLocalFile(join(sdk, file))
  for (const name of ['example','window']) {
    zip.addLocalFolder(join(sdk, name), name, path => /\.(cpp|json|epp|eyc|efw)$/.test(path))
  }
  zip.addLocalFile(cli)
  zip.addLocalFolder(pkg, 'packages/democalc')
  zip.writeZip(join(directory, 'ycIDE-native-sdk-v1.zip'))
} finally {
  rmSync(stage, { recursive: true, force: true, maxRetries: 5 })
}
