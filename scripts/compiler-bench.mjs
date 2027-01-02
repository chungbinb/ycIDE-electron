import {dynamicCases} from './compiler-bench-inputs.mjs'
import { build } from 'esbuild'
import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { resolve, join, dirname } from 'node:path'
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { execFile, spawnSync } from 'node:child_process'

const base = 'examples/compiler-bench'
const root = mkdtempSync(join(tmpdir(),'ycbench-'))
console.log(root)
const cases = {
  ...dynamicCases,
  文件读写: 600, 排序: 1288640, 类型转换: 50005000, 数学函数: 50005000,
  整数与分支: 2000000, 长整数: 50000000000, 双精度: 1000000, 递归调用: 927360,
  数组读写: 3906 * 32896 * 3 + 64 * 67 / 2 * 3,
  中文文本: 200000, 字节集边界: 120000, 指针与字节序: null
}
const nativeFile = join(root,'native.cjs'), worker = join(root,'worker.cjs')
for (const [outfile, entry] of [[nativeFile,'compilers/native/build'],[worker,'compile-worker']]) {
  await build({entryPoints:['src/main/'+entry+'.ts'],outfile,platform:'node',bundle:true,
    define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))}})
}
const {buildNativeProject} = createRequire(import.meta.url)(nativeFile)
function zig(options) {
  return new Promise((done,fail)=>{
    const w = new Worker(worker,{workerData:{env:{appPath:process.cwd(),isPackaged:false,userDataPath:root,appVersion:'bench'},compilerSettings:{zigPath:'',optimizeLevel:'O2'}}})
    const errors = []
    w.on('error',fail).on('message',m=>{
      if(m.msg?.type==='error') errors.push(m.msg.text)
      if(m.result){done({...m.result,error:errors.join('\n')});w.terminate()}
    })
    w.postMessage({kind:'compile',reqId:1,options,editorFiles:{'测试.eyc':readFileSync(join(options.projectDir,'测试.eyc'),'utf8')}})
  })
}
async function clang(dir,arch) {
  const sdk = resolve('compiler/MSVCSDK'), m = sdk+'/MSVC/14.44.35207', k = sdk+'/WindowsKits/10'
  const inc = k+'/Include/10.0.26100.0', lib = k+'/Lib/10.0.26100.0'
  const outputFile = join(dir,'llvm.exe')
  const libs = 'kernel32 user32 gdi32 comctl32 oleaut32 winmm advapi32 ole32 gdiplus comdlg32 winspool msimg32 ws2_32 shlwapi shell32'.split(' ')
  const args = ['--driver-mode=cl','--target='+(arch==='x86'?'i686':'x86_64')+'-pc-windows-msvc',
    '/DNOMINMAX','/FIemmintrin.h','/FIarray','/std:c++17','/utf-8','/EHsc','/O2','/MT','/Gy','/w','-fuse-ld=lld',
    ...[m+'/include',inc+'/ucrt',inc+'/um',inc+'/shared',resolve('lib/krnln/include')].map(x=>'/imsvc'+x),
    'temp/main.cpp','temp/测试.cpp',resolve('lib/krnln/impl/windows.cpp'),'/Fe:llvm.exe','/link','/OPT:REF',
    ...[m+'/lib',lib+'/um',lib+'/ucrt'].map(x=>'/libpath:'+x+'/'+arch),...libs.map(x=>x+'.lib')]
  try {
    await promisify(execFile)(resolve('compiler/llvm/bin/clang.exe'),args,{cwd:dir,timeout:120000,windowsHide:true})
    return {success:true,outputFile}
  } catch(e) {return {success:false,error:e.stderr||e.stdout||e.message}}
}
const jobs = Object.keys(cases).flatMap(name=>['x86','x64'].map(arch=>({name,arch})))
const rows = []
async function compile({name,arch}) {
  const folder = join(root,name,arch)
  for(const backend of backends){
    const projectDir = join(folder,backend==='llvm'?'zig':backend)
    mkdirSync(projectDir,{recursive:true})
    const projectFile = name+'.epp'
    for(const f of [projectFile,'测试.eyc'])copyFileSync(join(base,name,f),join(projectDir,f))
    const options = {projectDir,arch,mode:'compile',debug:false,projectFile}
    const start = performance.now()
    const result = backend==='native'?buildNativeProject(options):backend==='zig'?await zig(options):await clang(projectDir,arch)
    const row = {name,arch,backend,ms:Math.round(performance.now()-start),exe:result.outputFile}
    if(!result.success)row.error = result.error||'build failed'
    rows.push(row)
    console.log(name,arch,backend,row.ms,row.error?.slice(0,160)||'OK')
  }
}
const backends = process.argv.includes('--native-only') ? ['native'] : ['native','zig','llvm']
const selected = process.argv.slice(2).filter(x=>x!=='--native-only')
for(const name of selected)if(!(Object.hasOwn(cases,name)))throw Error('未知测试项目 '+name)
const queue = jobs.filter(job=>!selected.length || selected.includes(job.name))
await Promise.all(Array.from({length:4},async()=>{while(queue.length)await compile(queue.shift())}))
for(const row of rows){
  const {name,arch,exe} = row
  if(row.error)continue
  const b = readFileSync(exe)
  row.bytes = b.length
  row.bundle = bundleSize(exe)
  if(b.readUInt16LE(b.readUInt32LE(60)+4)!==(arch==='x86'?332:34404)){row.error='PE mismatch';continue}
  const oracle = dynamicCases[name]
  const seeds = oracle ? [37,82] : [null]
  row.expected = oracle ? seeds.map(oracle).join('/') : String(cases[name]??((arch==='x86'?400000:800000)+'|16777216'))
  const samples = [], inner = []
  row.runs = []
  for(const seed of seeds){
    if(seed!==null)writeFileSync(join(dirname(exe),'seed.bin'),Buffer.alloc(seed))
    const expected = oracle ? String(oracle(seed)) : row.expected
    for(let i=0;i<6;i++){
      const start = performance.now()
      const r = spawnSync(exe,[],{cwd:resolve(exe,'..'),timeout:15000,encoding:'utf8',windowsHide:true})
      if(i)samples.push(performance.now()-start)
      row.actual = r.stdout?.match(/BEGIN\|([^\r\n]*?)\|END/)?.[1]
      const clock = r.stdout?.match(/TIME\|(\d+)\|(\d+)/)
      if(i && clock && +clock[2]>0)inner.push(1e6*Number(clock[1])/Number(clock[2]))
      if(!clock || !+clock[2] || r.status!==0||row.actual!==expected){row.error=JSON.stringify([r.status,r.error?.message,r.stdout?.slice(0,250),r.stderr?.slice(0,150)]);break}
      if(i)row.runs.push({seed,expected,actual:row.actual,us:inner.at(-1)})
    }
    if(row.error)break
  }
  if(!row.error){
    row.us = median(inner)
    row.median = median(samples)
  }
  console.log(name,arch,row.backend,row.actual,row.error||row.median)
}
writeFileSync(join(root,'results.json'),JSON.stringify(rows,null,2))
if(rows.some(r=>r.error))process.exitCode=1


if(backends.length===3)writeFileSync(join(root,'report.md'),report(rows))
function highlightBest(cells) {
  return [0, 3].flatMap(offset => {
    const group = cells.slice(offset, offset + 3)
    const min = Math.min(...group.map(Number).filter(Number.isFinite))
    return group.map(value => Number(value) === min ? '**' + value + '**' : value)
  })
}

function median(values){
  values.sort((a,b)=>a-b)
  const mid = Math.floor(values.length/2)
  return +((values[mid]+values[values.length-1-mid])/2).toFixed(2)
}

function report(rows) {
  const lines = [
    '# Windows 编译器对比测试','',
    '通过 ' + rows.filter(r=>!r.error).length + ' / ' + rows.length + '。每项检查 PE 架构、退出码、预期输出和计时字段。每个程序预热 1 次，每组输入串行测 5 次，动态项目合并两组样本取中位数。','',
    '自研直接编译工程。Zig 使用 IDE 的 C++ 生成器和 Zig C++ -O2。LLVM 使用同一份生成的 C++，通过 Clang /O2、MSVC SDK 与 LLD 构建。LLVM 列不含前端转换时间。最多四组任务并行构建，缓存和调度会影响编译耗时。','',
    '每行按 x86 和 x64 分组，**加粗**表示该架构下的最小值，显示值相同则并列。','',
    '固定输入允许编译器折叠常量或消除循环。接近 0 的读数可能低于计时器分辨率。文件测试受磁盘缓存影响。不要将这些结果外推为整个编译器的速度排名。',''
  ]
  const names = [...new Set(rows.map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
  for(const [title,key] of [['程序内部耗时（微秒）','us'],['进程总耗时（毫秒）','median'],['EXE 大小（KiB）','bytes'],['同目录 EXE 与 DLL 合计（KiB）','bundle'],['构建耗时（毫秒，单次）','ms']]){
    lines.push('## '+title,'','| 测试项目 | 自研 x86 | Zig x86 | LLVM x86 | 自研 x64 | Zig x64 | LLVM x64 |','|---|---:|---:|---:|---:|---:|---:|')
    for(const name of names){
      const cells = ['x86','x64'].flatMap(arch=>['native','zig','llvm'].map(backend=>{
        const r = rows.find(x=>x.name===name&&x.arch===arch&&x.backend===backend)
        if(!r||r.error)return '失败'
        return (key==='bytes'||key==='bundle')?(r[key]/1024).toFixed(1):r[key]
      }))
      lines.push('| '+[name,...highlightBest(cells)].join(' | ')+' |')
    }
    lines.push('')
  }
  lines.push('## 输出校验','', '| 项目 | x86 预期 | x64 预期 | 通过数 |','|---|---|---|---:|')
  for(const name of names){
    const group = rows.filter(r=>r.name===name)
    const expected = ['x86','x64'].map(a=>group.find(r=>r.arch===a)?.expected?.replaceAll('|','、')??'—')
    lines.push('| '+[name,...expected,group.filter(r=>!r.error).length+'/6'].join(' | ')+' |')
  }
  return lines.join('\n')+'\n'
}

function bundleSize(exe) {
  const dir = dirname(exe)
  return readdirSync(dir).filter(f=>/\.(exe|dll)$/i.test(f)).reduce((n,f)=>n+statSync(join(dir,f)).size,0)
}
