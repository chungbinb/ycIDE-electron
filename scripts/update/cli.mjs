import { execFileSync } from 'node:child_process'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const [mode, target] = process.argv.slice(2)
const channel = ['internal', 'stable'].includes(mode) ? mode : target ?? 'internal'
if (!['internal','stable'].includes(channel) || !['setup','check','preview','upload','verify','internal','stable'].includes(mode))
  throw Error('无效的命令或通道')
const account = process.env.YCIDE_FTP_USER || 'update_ycide'
function credential(action) {
  return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File',
    'scripts/update/credential.ps1', action, account], {
    stdio: action === 'get' ? ['ignore','pipe','inherit'] : 'inherit'
  })?.toString('utf16le')
}
if (mode === 'setup') {
  credential('save')
  process.exit(0)
}
if (process.platform !== 'win32' || Number(process.versions.node.split('.')[0]) < 24)
  throw Error('需要 Windows 和 Node.js 24+')
const run = (file, args, env = process.env) => execFileSync(file, args, { stdio: 'inherit', env })
const npm = (...args) => run(process.execPath, [process.env.npm_execpath, ...args])
if (!existsSync('scripts/update/node_modules/basic-ftp') || !existsSync('scripts/update/node_modules/semver'))
  npm('ci', '--prefix', 'scripts/update', '--ignore-scripts')
const { createStore } = await import('./ftps.mjs')
const { decodeLatest, publish, publishLegacyTransition, sha } = await import('./publish.mjs')
const { buildArchive, extractArchive, publishArchive } = await import('./archive.mjs')
const read = path => readFileSync(path, 'utf8')
let dir = process.env.YCIDE_SIGNING_DIR
if (!dir) {
  const parent = join(homedir(), 'ycIDE-signing')
  const keys = readdirSync(parent).filter(name => name.startsWith('keys-'))
  if (keys.length !== 1) throw Error('请设置 YCIDE_SIGNING_DIR')
  dir = join(parent, keys[0])
}
// 内测沿用测试签名密钥，正式版的密钥与服务器目录均独立。
const keyName = channel === 'internal' ? 'beta' : 'stable'
const pub = createPublicKey(read(join(dir, keyName + '-public.pem')))
if (mode === 'verify') {
  const { verifyOnline } = await import('./verify.mjs')
  await verifyOnline(channel, pub)
  process.exit(0)
}
function signingKey() {
  const key = createPrivateKey(read(join(dir, keyName + '-private.pem')))
  if (key.asymmetricKeyType !== 'ed25519' || !pub.equals(createPublicKey(key))) throw Error('签名密钥不匹配')
  return key
}
const connect = () => createStore(account, credential('get'))
const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + process.cwd().replaceAll('\\','/'), ...args], { encoding:'utf8' }).trim()
const version = JSON.parse(read('package.json')).version
const branch = channel === 'internal' ? 'dev' : 'main'
if (git('branch','--show-current') !== branch || !/^\d+\.\d+\.\d+$/.test(version))
  throw Error('请检查分支和版本，目标为 ' + branch + ' ' + channel)
const notes = read('版本更新说明.md').split(/^## /m).slice(1).find(s => s.includes('v' + version + '('))?.trim()
if (!notes) throw Error('缺少本版本更新说明')
const commit = git('rev-parse','HEAD')
function guard() {
  if (git('status','--porcelain') || git('rev-parse','HEAD') !== commit) throw Error('代码有变动，请先提交再发布')
}
signingKey()
const probe = connect()
try {
  const bytes = await probe.readLatest(channel + '/latest.json')
  console.log('FTPS 和密钥检查通过，线上版本', bytes ? decodeLatest(bytes,pub,channel).version : '未发布')
} finally { probe.close() }
if (mode === 'check') process.exit(0)
guard()
const cache = resolve('.local-build-cache')
mkdirSync(cache, {recursive:true})
const stamp = join(cache, channel + '.json')
const base = resolve('dist','ycIDE-win-unpacked-v' + version)
const installer = resolve('node_modules/electron-winstaller')
const vendor = join(installer,'vendor')
const sevenZip = join(vendor,'7z.exe')
if (mode === channel || (mode === 'preview' && !existsSync(stamp))) {
  if (!existsSync('node_modules/.bin/electron-builder.cmd')) npm('ci')
  mkdirSync('compiler', {recursive:true})
  if (!existsSync(sevenZip) && existsSync(join(installer,'script/select-7z-arch.js')))
    execFileSync(process.execPath,['script/select-7z-arch.js'],{cwd:installer,stdio:'inherit'})
  const env = {...process.env, YCIDE_RELEASE_CHANNEL: channel, ELECTRON_CACHE: join(cache,'electron')}
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path')
  env[pathKey] = vendor + ';' + env[pathKey]
  const ext = buildArchive(base, () => run(process.execPath,[process.env.npm_execpath,'run','package:win:zip'],env))
  guard()
  writeFileSync(stamp, JSON.stringify({commit, version, ext, digest:sha(readFileSync(base + ext))}))
}
const saved = JSON.parse(read(stamp))
if (saved.commit !== commit || saved.version !== version || !['.7z','.zip'].includes(saved.ext) ||
    saved.digest !== sha(readFileSync(base + saved.ext))) throw Error('完整包与当前提交不匹配，请重新打包')
const root = mkdtempSync(join(cache,'release-'))
try {
  extractArchive(base + saved.ext, root, sevenZip)
  guard()
  const store = connect()
  try {
    const preview = mode === 'preview'
    await publish({root,channel,version,notes,key:signingKey(),store,preview})
    await publishArchive({store, channel, version, pub, local: base + saved.ext, digest: saved.digest, preview})
    if (channel === 'internal' && version === '0.1.0')
      await publishLegacyTransition({store, key: signingKey(), preview})
    console.log(mode === 'preview' ? '预览结束，未写入服务器' : '发布完成', version, commit)
  } finally { store.close() }
} finally { rmSync(root,{recursive:true,force:true}) }
