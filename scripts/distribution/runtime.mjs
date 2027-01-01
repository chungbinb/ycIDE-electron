import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileHash, sha256 } from './archive.mjs'
import { json, root } from './build.mjs'
import { isolatedEnv } from './desktop.mjs'
import { inspectArchive, inspectPE, inspectStatic } from './pe.mjs'

const native = 'resources/native/'
const portable = 'lib/eui/portable/'
const architectures = ['x86','x64']
const systemFiles = new Map()

// 动态和静态索引与编译器使用同一来源。x86 接口与 x64 共用，摘要不能共用。
// resources/native/x86/catalog.json 只是增量构建缓存，不随 Git 或发行包交付。
export function runtimeContract() {
  const ref = file => json(join(root,native,file))
  const catalog = ref('catalog.json'), host = ref('core-host.json')
  const debug = ref('debug-view.json'), x86 = ref('x86/hashes.json')
  const x64 = Object.fromEntries(Object.values(catalog).map(c=>[c.dll,c.sha256]))
  x64['yc-iconv-v1.dll'] = ref('iconv.json').sha256
  x64['yc-com-v1.dll'] = fileHash(join(root,native,'yc-com-v1.dll'))
  if (!isDeepStrictEqual(Object.keys(x86).sort(), Object.keys(x64).sort())) throw Error('resources/native/x86/hashes.json 与正式库列表不一致')
  const runtime = {}
  for (const arch of architectures) {
    const prefix = arch==='x86' ? 'x86/' : ''
    const libs = ref(prefix+'static.json')
    const dlls = { ...(arch==='x86' ? x86 : x64), 'yc-debug-v1.dll':debug[arch] }
    const binaries = Object.entries(dlls).map(([dll,hash])=>{
      const symbols = dll==='yc-debug-v1.dll' ? ['yc_inspect'] :
        dll==='yc-iconv-v1.dll' ? ['yc_convert','yc_open','yc_run','yc_close'] : ['yc_invoke']
      if (dll==='yc-com-v1.dll' || libs[dll]?.register) symbols.push('yc_register')
      return { path:native+prefix+dll, arch, hash, symbols, dll:true }
    })
    const archives = Object.values(libs).map(v=>({
      path:native+prefix+v.file, arch, hash:v.sha256, symbols:[v.symbol,v.register].filter(Boolean)
    }))
    const sdk = ['eui_md4c','eui_neo','eui_zlib','freetype','glad','glfw3','png16'].map(lib=>({
      path:portable+(arch==='x86'?'sdk-x86':'sdk')+'/lib/lib'+lib+'.a', arch
    }))
    runtime[arch] = {prefix:native+prefix, binaries, archives, sdk}
  }
  return { catalog, runtime, host:{path:native+host.dll, arch:'x86', hash:host.sha256, dll:false} }
}

export function checkImports(inspection, file, issue, available = existsSync, host) {
  const deps = new Set()
  for (const {dll,symbols,delay} of inspection.imports) {
    deps.add(dll.toLowerCase())
    // API sets 由系统加载器重定向，公共控件由应用的 SxS 清单解析。真实加载另测。
    if (/^(?:api|ext)-ms-|^comctl32\.dll$/i.test(dll)) continue
    if (delay && /^node\.exe$/i.test(dll) && file.endsWith('.node') && host) {
      // Electron 为延迟加载的 Node 扩展提供宿主符号。
      const missing=symbols.filter(s=>!host.exports.has(s))
      if (missing.length) issue('dependency',dll,'ycIDE.exe 缺少 '+missing.join(', '))
      continue
    }
    const local = join(dirname(file),dll)
    const system = join(process.env.SystemRoot,inspection.arch==='x86'?'SysWOW64':'System32',dll)
    const candidate = available(local) ? local : system
    try {
      if (!available(candidate)) {
        issue('dependency',dll,(delay?'延迟导入':'直接导入')+'缺少 '+dll)
        continue
      }
      let dependency = candidate===system ? systemFiles.get(system) : null
      if (!dependency) {
        dependency=inspectPE(readFileSync(candidate))
        if (candidate===system) systemFiles.set(system,dependency)
      }
      if (dependency.arch!==inspection.arch) issue('dependency',dll,'依赖架构错误 '+dll+' '+dependency.arch)
      const missing = symbols.filter(s=>!dependency.exports.has(s))
      if (missing.length) issue('dependency',dll,'依赖缺少导出 '+dll+'!'+missing.join(', '))
    } catch(e) { issue('dependency',dll,dll+' '+e.message) }
  }
  return [...deps]
}

export function auditBinary(folder, spec, issue, available, host) {
  const {path,arch,hash,symbols=[],dll} = spec
  const file = join(folder,path)
  if (!existsSync(file)) { issue('missing',path,'缺少运行文件'); return }
  try {
    const bytes = readFileSync(file)
    if (hash && hash!==sha256(bytes)) issue('digest',path,'与编译器记录的 SHA-256 不一致')
    const archive = path.endsWith('.lib.gz') ? inspectStatic(bytes) : path.endsWith('.a') ? inspectArchive(bytes) : null
    const data = archive || inspectPE(bytes)
    if (data.arch!==arch) issue('arch',path,'预期 '+arch+'，实际 '+data.arch)
    if (!archive && data.dll!==dll) issue('type',path,dll?'需要 DLL':'需要 EXE')
    for (const symbol of symbols) {
      if (!(archive ? archive.has(symbol) : data.exports.has(symbol))) issue('export',path,'缺少导出 '+symbol)
    }
    if (archive) return { objects:archive.objects }
    const dependencies = checkImports(data,file,(code,_dep,detail)=>issue(code,path,detail),available,host)
    return { dependencies, symbols:symbols.length }
  } catch(e) { issue('format',path,e.message) }
}

export function auditRuntime(folder, contract, issue, files) {
  const result = {}
  const catalogPath = native+'catalog.json'
  try {
    if (!isDeepStrictEqual(json(join(folder,catalogPath)),contract.catalog)) issue('catalog',catalogPath,'支持库 ABI 与发布源不符')
  } catch(e) { issue('catalog',catalogPath,e.message) }
  for (const arch of architectures) {
    const {prefix,binaries,archives,sdk} = contract.runtime[arch]
    const expected = new Set([...binaries,...archives].map(s=>s.path))
    const deps = new Set()
    let symbols=0, objects=0, sdkObjects=0
    for (const f of readdirSync(join(folder,prefix))) {
      if (/\.(dll|lib\.gz)$/i.test(f) && !expected.has(prefix+f)) issue('unexpected',prefix+f,'额外运行库')
    }
    for (const spec of binaries) {
      const row = auditBinary(folder,spec,issue)
      if (!row) continue
      symbols+=row.symbols
      for (const name of row.dependencies) deps.add(name)
    }
    for (const spec of archives) objects+=auditBinary(folder,spec,issue)?.objects || 0
    for (const spec of sdk) sdkObjects+=auditBinary(folder,spec,issue)?.objects || 0
    result[arch]={dlls:binaries.length, symbols, dependencies:[...deps].sort(), static:archives.length,
      objects, staticSymbols:archives.reduce((n,s)=>n+s.symbols.length,0), eui:sdk.length, euiObjects:sdkObjects}
  }
  // yc-core-host 是独立的 32 位兼容进程，由两种目标共同使用，不是进程内 DLL。
  auditBinary(folder,contract.host,issue)
  for (const path of ['ycIDE.exe','Updater.exe',...readdirSync(folder).filter(f=>/\.dll$/i.test(f))]) {
    auditBinary(folder,{path,arch:'x64',dll:/\.dll$/i.test(path)},issue)
  }
  if (files) {
    const host=inspectPE(readFileSync(join(folder,'ycIDE.exe')))
    const counts={x86:0,x64:0,arm64:0}
    for (const path of Object.keys(files)) {
      if (!/\.(node|exe|dll)$/i.test(path) || path.startsWith(native) || !path.includes('/')) continue
      const arch=path.includes('/i686-w64-mingw32/') ? 'x86' : /\/win(?:32|10)-arm64\//.test(path) ? 'arm64' : 'x64'
      // node-pty 同时携带 arm64 预构建件。x64 Windows 上只能核实其 PE 头与目录匹配。
      if (arch==='arm64') {
        if (inspectPE(readFileSync(join(folder,path))).arch!==arch) issue('arch',path,'扩展预构建件架构不符')
      } else auditBinary(folder,{path,arch,dll:!path.endsWith('.exe')},issue,undefined,host)
      counts[arch]++
    }
    result.additional=counts
  }
  return result
}

export function loadRuntimes(folder, work, tools, contract, issue) {
  const env = isolatedEnv(join(work,'loader'))
  const counts = {}
  for (const arch of architectures) {
    const helper = join(work,'loader','loader-'+arch+'.exe')
    execFileSync(resolve(tools,'zig/zig.exe'),['cc','-target',(arch==='x86'?'x86':'x86_64')+'-windows-gnu',
      '-municode','-Os','-s',join(root,'scripts/distribution/load-dll.c'),'-o',helper],{windowsHide:true,timeout:180000})
    if (inspectPE(readFileSync(helper)).arch!==arch) throw Error('加载器位数错误 '+helper)
    counts[arch]=0
    for (const {path,symbols} of contract.runtime[arch].binaries) {
      const proc = spawnSync(helper,[join(root,'scripts/distribution/controls.manifest'),resolve(folder,path),...symbols],{
        env,cwd:env.TEMP,windowsHide:true,encoding:'utf8',timeout:15000
      })
      if (proc.error || proc.status!==0) issue('load',path,proc.error?.message || proc.stderr || String(proc.status))
      else counts[arch]++
    }
  }
  return counts
}
