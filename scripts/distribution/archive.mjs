import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { extractFile, listPackage } from '@electron/asar'
import AdmZip from 'adm-zip'
import { isPersonalPath } from './release-paths.mjs'
import { pkg, root, sevenZip } from './build.mjs'

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
export const fileHash = file => sha256(readFileSync(file))
export const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')

export function packagePath(name) {
  const path = name.replaceAll('\\', '/').replace(/\/$/, '')
  const bad = path.split('/').some(part => !part || /[:\0-\x1f<>*?|"]|[. ]$/.test(part) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))
  if (bad) throw Error('不合法的包内路径 ' + name)
  return path
}

// 从压缩前的构建目录生成独立基线，不能用待验解压目录生成自己的期望值。
export function inventory(folder, excludeCompiler = false) {
  const files = {}
  const seen = new Set()
  function visit(prefix) {
    for (const f of readdirSync(join(folder, prefix), { withFileTypes:true })) {
      if (excludeCompiler && !prefix && f.name === 'compiler') continue
      const key = packagePath(prefix + f.name)
      if (seen.has(key.toLowerCase())) throw Error('重复路径 ' + key)
      seen.add(key.toLowerCase())
      if (f.isDirectory()) visit(key + '/')
      else if (f.isFile()) {
        const path = join(folder, key)
        Object.defineProperty(files, key, { enumerable:true, value:{ size:statSync(path).size, sha256:fileHash(path) } })
      } else throw Error('包内存在非普通文件 ' + key)
    }
  }
  visit('')
  return files
}

export function compareFiles(expected, actual, issue) {
  for (const [path, entry] of Object.entries(expected)) {
    if (!Object.hasOwn(actual, path)) issue('missing', path, '缺少发行文件')
    else if (actual[path].size !== entry.size || actual[path].sha256 !== entry.sha256) issue('digest', path, '大小或 SHA-256 与压缩前不一致')
  }
  for (const path of Object.keys(actual)) if (!Object.hasOwn(expected, path)) issue('unexpected', path, '发行清单外的文件')
}

export function baseline(archive, unpacked = join(dirname(archive), 'win-unpacked')) {
  return {
    version:pkg.version, file:basename(archive), sha256:fileHash(archive),
    files:inventory(unpacked, true)
  }
}

export function unpack(archive, folder, manifest) {
  if (manifest.version !== pkg.version || manifest.sha256 !== fileHash(archive)) throw Error('发行包版本或摘要不匹配 ' + archive)
  const opts = { windowsHide:true, encoding:'utf8', maxBuffer:32 * 1024 * 1024 }
  // Windows tar -tf 按系统代码页输出。同名长度的中文可能被错误解码为相同的替换字符。
  // ZIP 直接读归档目录，文件名核对和解压使用同一份记录。
  const zip = /\.zip$/i.test(archive) ? new AdmZip(archive,{noSort:true}) : null
  const tool = zip ? null : sevenZip()
  let names
  if (zip) {
    names=zip.getEntries().map(entry=>{
      if ((entry.header.attr >>> 16 & 0xf000)===0xa000) throw Error('不支持链接文件 '+entry.entryName)
      return entry.entryName
    })
  } else {
    const listing=execFileSync(tool,['l','-slt','-ba','-sccUTF-8',archive],opts)
    if (/^(?:Hard|Symbolic) Link = .+/m.test(listing)) throw Error('不支持链接文件 '+archive)
    names=[...listing.matchAll(/^Path = (.+)$/gm)].map(m=>m[1])
  }
  const seen = new Set()
  for (const name of names) {
    const key = packagePath(name).toLowerCase()
    if (seen.has(key)) throw Error('重复路径 ' + name)
    if (key.split('/')[0] === 'compiler') throw Error('禁止混入外置工具链 ' + name)
    seen.add(key)
  }
  if (!seen.has('ycide.exe')) throw Error('发行包缺少 ycIDE.exe')
  mkdirSync(folder)
  if (zip) zip.extractAllTo(folder,false)
  else execFileSync(tool,['x',archive,'-o'+folder,'-bso0','-y'],opts)
}

// 上游 cmake-4.3.1.zip 随附的公开 Windows 模板，在已固定摘要的归档中单独核过。
const cmakeTemplate='lib/eui/portable/cmake/share/cmake-4.3/Templates/Windows/Windows_TemporaryKey.pfx'
export function unexpectedCredential(path, hash) {
  if (path===cmakeTemplate && hash==='a957fb8c8a3e3e7b1b8d2c58e97e02759b61cd7cbecca409c0763c8d6d9691f4') return false
  return /\.(?:pfx|p12|key)$|(?:^|\/)\.env(?:\.local)?$/i.test(path)
}

// 这几类交付文件可能在打包时就被过滤掉，单纯核对压缩前后的文件列表无法发现。
export function checkSourceFiles(files, issue) {
  for (const path of Object.keys(files)) {
    if (isPersonalPath(path)) issue('unexpected',path,'包内包含个人配置或非发布主题')
  }
  for (const dir of ['plugins','themes','sdk/native']) {
    const base=join(root,dir)
    for (const entry of readdirSync(base,{recursive:true,withFileTypes:true})) {
      if (!entry.isFile()) continue
      const src=join(entry.parentPath,entry.name)
      const suffix=relative(base,src).replaceAll('\\','/')
      if (dir==='themes' && isPersonalPath('themes/'+suffix)) continue
      if (dir==='sdk/native' && suffix.split('/').includes('build')) continue
      const path=(dir==='sdk/native'?'resources/':'')+dir+'/'+suffix
      if (!Object.hasOwn(files,path)) issue('missing',path,'构建产物中缺少发布源文件')
      else if (files[path].sha256!==fileHash(src)) issue('digest',path,'与发布源文件不同')
    }
  }
}

export function auditArchive(folder, manifest, issue) {
  const files = inventory(folder)
  compareFiles(manifest.files, files, issue)
  checkSourceFiles(files, issue)
  for (const name of [
    'ycIDE.exe', 'Updater.exe', 'updater-licenses.txt', 'LICENSE', 'NOTICE', 'icudtl.dat', 'resources.pak',
    'resources/native/catalog.json', 'resources/native/yc-core-host.exe', 'resources/app.asar',
    ...['compile-worker.js','module-worker.js','plugin-host.js'].map(f=>'resources/app.asar.unpacked/out/main/'+f),
    ...['pack.mjs','yclib.mjs','example/manifest.json','example/demo.cpp','bridge.hpp','yc-sdk.hpp'].map(f => 'resources/sdk/native/'+f)
  ]) if (!files[name]?.size) issue('required', name, '缺少必需文件或文件为空')
  for (const name of Object.keys(files)) {
    if (unexpectedCredential(name,files[name].sha256)) issue('unexpected',name,'发现凭据或本地环境文件')
    if (/^compiler\/|^lib\/eui-poc\/|^lib\/eui\/sdk\/portable-build\//i.test(name)) issue('unexpected',name,'混入开发工具或缓存')
  }
  const asar = join(folder,'resources/app.asar')
  if (existsSync(asar)) {
    const entries = listPackage(asar).map(name => name.replaceAll('\\','/').replace(/^\//,''))
    for (const name of ['out/main/index.js','out/main/compile-worker.js','out/preload/index.js','out/renderer/index.html','package.json']) {
      if (!entries.includes(name)) issue('missing','resources/app.asar/'+name,'缺少应用入口')
    }
    for (const name of entries) {
      if (unexpectedCredential(name)) issue('unexpected','resources/app.asar/'+name,'发现凭据或本地环境文件')
      if (/^out\//.test(name) && !/^out\/(main|preload|renderer)(\/|$)/.test(name)) issue('unexpected','resources/app.asar/'+name,'开发产物进入应用')
    }
    const info = JSON.parse(extractFile(asar,'package.json').toString())
    if (info.version !== pkg.version) issue('version','resources/app.asar/package.json',info.version)
    if (!extractFile(asar,join('out','main','index.js')).includes('ycide-verify-distribution')) {
      issue('isolation', 'resources/app.asar/out/main/index.js', '此版本不支持隔离验收，不启动旧包')
    }
  }
  return { file:manifest.file, version:manifest.version, sha256:manifest.sha256, files:Object.keys(files).length,
    bytes:Object.values(files).reduce((sum,f) => sum+f.size,0) }
}
