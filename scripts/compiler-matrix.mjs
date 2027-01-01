import { readLibraryFile } from '../sdk/native/yclib.mjs'
import { build } from 'esbuild'
import { Worker } from 'node:worker_threads'
import { resolve, join, dirname } from 'node:path'
import { copyFileSync, readdirSync, rmSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { buildSdkPackage, clang, compareOutput, createProject, fixtureData, suite } from './compiler-fixtures.mjs'
import { spawnSync } from 'node:child_process'

const root = mkdtempSync(join(tmpdir(),'yc-matrix-'))
console.log(root)
const nativeFile = join(root,'native.cjs'), worker = join(root,'worker.cjs')
for (const [outfile, entry] of [[nativeFile,'compilers/native/build'],[worker,'compile-worker']]) {
  await build({entryPoints:['src/main/'+entry+'.ts'],outfile,platform:'node',bundle:true,
    define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))}})
}
function native(options) {
  const run=spawnSync(process.execPath,['-e',`
    const {buildNativeProject}=require(process.argv[1])
    const {success,error,outputFile}=buildNativeProject(JSON.parse(process.argv[2]))
    process.stdout.write(JSON.stringify({success,error,outputFile}))
  `,nativeFile,JSON.stringify(options)],{timeout:180000,encoding:'utf8',windowsHide:true})
  if(run.error?.code==='ETIMEDOUT') throw Error('compile timeout')
  if(run.error || run.status!==0) throw run.error || Error(run.stderr)
  return JSON.parse(run.stdout)
}
function zig(options) {
  return new Promise((done,fail)=>{
    const w = new Worker(worker,{workerData:{env:{appPath:process.cwd(),isPackaged:false,userDataPath:root,appVersion:'bench'},compilerSettings:{zigPath:'',optimizeLevel:'O2'}}})
    const errors = []
    const timer=setTimeout(()=>{w.terminate();fail(Error('compile timeout'))},180000)
    w.once('exit',code=>{clearTimeout(timer);fail(Error('编译进程提前退出 '+code))})
    w.on('error',fail).on('message',m=>{
      if(m.msg?.type==='error') errors.push(m.msg.text)
      if(m.result){done({...m.result,error:errors.join('\n')});w.terminate()}
    })
    w.postMessage({kind:'compile',nativeLibraries:{sdkLibraries:options.sdkLibraries||[]},reqId:1,options,editorFiles:{'测试.eyc':readFileSync(join(options.projectDir,'测试.eyc'),'utf8')}})
  })
}
const report=[]
const nativeOnly=process.argv.includes('--native-only')
const args=process.argv.slice(2).filter(x=>x!=='--native-only')
const backends=nativeOnly?['native']:['native','zig','llvm']
if(process.env.GITHUB_OUTPUT)writeFileSync(process.env.GITHUB_OUTPUT,'matrix_dir='+root+'\n',{flag:'a'})
const selected=args.length===1 && args[0]==='--all'?suite:args.length?args:['core']
if(selected.some(id=>!suite.includes(id)))throw Error('可选样例 '+suite.join(', '))
let sdk
async function prepareSdk(){
  const directory=join(root,'democalc')
  mkdirSync(directory)
  for(const [name,bytes] of readLibraryFile(await buildSdkPackage(root)).files) writeFileSync(join(directory,name),bytes)
  return [{directory}]
}
for(const id of new Set(selected)){
  const isSdk=id==='sdk'||id==='sdk-object'
  const {expected}=fixtureData(id)
  for(const arch of ['x86','x64']){
    const projectDir=join(root,id+'-'+arch)
    const projectFile=createProject(projectDir,id)
    for(const backend of backends){
      const options={projectDir,arch,mode:'compile',debug:false,projectFile}
      const row={id,arch,backend,status:'编译失败',expected}
      const start=performance.now()
      try {
        if(isSdk){
          options.sdkLibraries=await (sdk??=prepareSdk())
        }
        const result=backend==='native'?native(options):backend==='zig'?await zig(options):await clang(projectDir,arch)
        if(!result.success)throw Error(result.error||'无可执行文件')
        if(isSdk && backend==='llvm'){
          const folder=join(projectDir,'output','windows',arch)
          for(const file of readdirSync(folder).filter(f=>f.endsWith('.dll')))copyFileSync(join(folder,file),join(projectDir,file))
        }
        const exe=result.outputFile, pe=readFileSync(exe)
        if(pe.readUInt16LE(pe.readUInt32LE(60)+4)!==(arch==='x86'?332:34404))throw Error('PE 架构不匹配')
        row.status='运行失败'
        if(id==='window')rmSync(join(dirname(exe),'matrix-result.txt'),{force:true})
        const run=spawnSync(exe,[],{cwd:dirname(exe),windowsHide:true,timeout:15000,encoding:'utf8'})
        if(run.error?.code==='ETIMEDOUT')row.status='超时'
        if(run.error||run.status!==0) throw run.error||Error(run.stderr||String(run.status))
        // Only compare fixture output. The C++ console host prints its own banner.
        const output=id==='window'?readFileSync(join(dirname(exe),'matrix-result.txt'),'utf8').replaceAll('\0',''):run.stdout
        Object.assign(row,compareOutput(output,expected))
      }catch(e){row.error=e.message;if(e.killed||/timeout|超时/i.test(e.message))row.status='超时';else if(/^不支持：/.test(e.message))row.status='不支持'}
      row.elapsedMs=Math.round(performance.now()-start)
      report.push(row)
      writeFileSync(join(root,'report.json'),JSON.stringify(report,null,2))
      console.log(id,arch,backend,row.status,row.error?.slice(0,250)||row.diff)
      if(row.status!=='通过')process.exitCode=1
    }
  }
}

const columns=['x86','x64'].flatMap(arch=>backends.map(backend=>({arch,backend})))
const lines=['# Windows 同源语义检查','',
  nativeOnly?'| 样例 | 自研 x86 | 自研 x64 |':'| 样例 | 自研 x86 | Zig x86 | LLVM x86 | 自研 x64 | Zig x64 | LLVM x64 |',
  '| --- |'+' --- |'.repeat(columns.length)]
for(const id of new Set(selected)){
  const cells=columns.map(c=>report.find(r=>r.id===id && r.arch===c.arch && r.backend===c.backend)?.status)
  lines.push('| '+[id,...cells].join(' | ')+' |')
}
lines.push('', '通过 '+report.filter(r=>r.status==='通过').length+' / '+report.length+'。不支持项不计入通过。')
writeFileSync(join(root,'report.md'),lines.join('\n')+'\n')
if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n',{flag:'a'})
console.log(lines.join('\n'))
