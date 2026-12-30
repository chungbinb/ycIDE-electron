import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../..', import.meta.url)))
const hashes = {}
for (const [arch, target, folder] of [['x86','x86','x86/'], ['x64','x86_64','']]) {
  const file = 'resources/native/' + folder + 'yc-debug-v1.dll'
  execFileSync('compiler/zig/zig.exe', ['cc','-target',target + '-windows-gnu','-shared','-Os','-s',
    'scripts/native/debug-view.c','-o', file], { stdio: 'inherit' })
  rmSync('resources/native/' + folder + 'debug-view.lib', { force: true })
  hashes[arch] = createHash('sha256').update(readFileSync(file)).digest('hex')
}
writeFileSync('resources/native/debug-view.json', JSON.stringify(hashes,null,2) + '\n')
