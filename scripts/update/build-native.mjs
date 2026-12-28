import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

const cache = resolve('.local-build-cache/updater')
const bin = resolve('lib/eui/portable/toolchain/bin')
const channel = process.env.YCIDE_RELEASE_CHANNEL ?? 'internal'
if (!['internal', 'stable'].includes(channel)) throw Error('无效的构建通道')
const run = (cmd, args) => execFileSync(cmd, args, { cwd: cache, stdio: 'inherit' })
mkdirSync(cache, { recursive: true })
function dependency(name, source, hash, folder, dirs) {
  const file = join(cache, name + '.tar.gz')
  if (!existsSync(file) || digest(file) !== hash)
    run('curl.exe', ['-fsSL','--retry','3','--proto','=https','--proto-redir','=https',
      'https://codeload.github.com/' + source, '-o',file])
  if (digest(file) !== hash) throw Error('依赖校验失败 ' + name)
  run('tar.exe', ['-xf',file,...dirs.map(dir => folder + '/' + dir)])
  return join(cache,folder)
}
function digest(file) { return createHash('sha256').update(readFileSync(file)).digest('hex') }
const zstd = dependency('zstd','facebook/zstd/tar.gz/refs/tags/v1.5.7',
  '37d7284556b20954e56e1ca85b80226768902e2edabd3b649e9e72c0c9012ee3','zstd-1.5.7',
  ['lib','build/single_file_libs/zstddeclib-in.c','LICENSE'])
const mono = dependency('Monocypher','LoupVaillant/Monocypher/tar.gz/refs/tags/4.0.2',
  'bc1ca30b1b2654e4e7daf2492c0d204200e55137f23fda6b7142fd7d523bd6b4','Monocypher-4.0.2',['src'])
const inc = ['-I'+join(zstd,'lib'),'-I'+join(mono,'src'),'-I'+resolve('e-packager/thirdparty')]
run(join(bin,'x86_64-w64-mingw32-clang.exe'),['-O2','-c',...inc,
  join(zstd,'build/single_file_libs/zstddeclib-in.c'),join(mono,'src/monocypher.c'),join(mono,'src/optional/monocypher-ed25519.c')])
writeFileSync(join(cache,'updater.rc'), '101 ICON "' + resolve('resources/icon.ico').replaceAll('\\','/') + '"\n')
run(join(bin,'x86_64-w64-mingw32-windres.exe'),['-i','updater.rc','-O','coff','-o','icon.o'])
const test = process.argv.includes('--test')
run(join(bin,'x86_64-w64-mingw32-clang++.exe'),['-O2','-std=c++17','-static','-municode','-s',
  ...(channel === 'internal' ? ['-DYCIDE_INTERNAL'] : []),
  ...(test ? ['-DUPDATER_TEST'] : ['-mwindows']),...inc,resolve('scripts/update/native/main.cpp'),
  'zstddeclib-in.o','monocypher.o','monocypher-ed25519.o','-lwinhttp','-lbcrypt','-lcrypt32','-lversion','icon.o','-lgdi32','-lmsimg32',
  '-o',test ? 'UpdaterTest.exe' : 'Updater.exe'])
if (test) run(join(cache,'UpdaterTest.exe'),[])
else {
  writeFileSync(join(cache,'updater-licenses.txt'),[
    readFileSync(join(zstd,'LICENSE'),'utf8'),
    readFileSync(join(mono,'src/monocypher.c'),'utf8').split('#include')[0],
    readFileSync(join(mono,'src/optional/monocypher-ed25519.c'),'utf8').split('#include')[0],
    readFileSync('scripts/update/native/json-license.txt','utf8')
  ].join('\n'))
}
