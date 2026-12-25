import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
  const pkg = join(stage, 'democalc.yclib')
  const dll32=join(stage,'demo32.dll')
  const prebuilt = process.argv.indexOf('--prebuilt')
  if (prebuilt >= 0) {
    const dir = resolve(process.argv[prebuilt + 1])
    execFileSync(process.execPath, [join(sdk, 'pack.mjs'), join(sdk, 'example/manifest.json'),
      join(dir,'yc-democalc-v1.dll'), stage, join(dir,'yc-democalc-v1-x86.dll')], opts)
  } else {
    execFileSync(resolve('compiler/zig/zig.exe'), ['c++', '-std=c++17', '-target', 'x86_64-windows-gnu',
      '-shared', '-O1', '-s', join(sdk, 'example/demo.cpp'), '-luser32', '-o', dll], opts)
    execFileSync(resolve('compiler/zig/zig.exe'), ['c++','-std=c++17','-target','x86-windows-gnu',
      '-shared','-O1','-s',join(sdk,'example/demo.cpp'),'-luser32','-o',dll32],opts)
    execFileSync(process.execPath, [join(sdk, 'pack.mjs'), join(sdk, 'example/manifest.json'), dll, stage,dll32], opts)
  }
  execFileSync(process.execPath, [cli, 'check-library', pkg], opts)
  execFileSync(process.execPath, [join(sdk, 'pack.mjs'), join(sdk, 'source/manifest.json'), join(sdk,'source/srcmath.eyc'), stage], opts)
  execFileSync(process.execPath, [cli, 'check-library', join(stage,'srcmath.yclib')], opts)
  const ready = join(directory, 'packages')
  mkdirSync(ready, { recursive: true })
  for (const name of ['democalc.yclib','srcmath.yclib']) copyFileSync(join(stage, name), join(ready, name))
  const zip = new AdmZip()
  for (const file of ['bridge.hpp', 'yc-sdk.hpp', 'README.md', 'pack.mjs', 'yclib.mjs']) zip.addLocalFile(join(sdk, file))
  for (const name of ['example','window','source']) {
    zip.addLocalFolder(join(sdk, name), name, path => /\.(cpp|json|epp|eyc|efw)$/.test(path))
  }
  zip.addLocalFile(cli)
  zip.addLocalFile(pkg, 'packages')
  zip.addLocalFile(join(stage,'srcmath.yclib'), 'packages')
  zip.writeZip(join(directory, 'ycIDE-native-sdk-v1.zip'))
} finally {
  rmSync(stage, { recursive: true, force: true, maxRetries: 5 })
}
