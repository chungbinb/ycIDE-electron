import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../..', import.meta.url)))
mkdirSync('resources/native', { recursive: true })
const file = 'resources/native/yc-iconv-v1.dll'
execFileSync('compiler/zig/zig.exe', [
  'c++', '-std=c++17', '-target', 'x86_64-windows-gnu', '-shared', '-O2', '-s',
  'scripts/native/iconv.cpp', '-o', file,
], { stdio: 'inherit' })
rmSync('resources/native/iconv.lib', { force: true })
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
writeFileSync('resources/native/iconv.json', JSON.stringify({ sha256 }) + '\n')
