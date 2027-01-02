// node scripts/bench40-rounds.mjs <matrix report.json> [odd round count]
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, copyFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname, resolve } from 'node:path'
import { cpus, release } from 'node:os'

const [gate,count='3']=process.argv.slice(2)
const rounds=Number(count)
if(!gate || !Number.isInteger(rounds)||rounds<3||rounds%2!==1) throw Error('需要通过的语义矩阵报告和至少三轮的奇数轮次')
const matrix=JSON.parse(readFileSync(gate,'utf8'))
const arches=['x86','x64'],tools=['native','zig','llvm']
const cases=['core','flow','canvas','dll','variant','object','sdk','window']
if(matrix.some(r=>r.id==='sdk-object'))cases.push('sdk-object')
if(matrix.length!==cases.length*6)throw Error('语义矩阵不完整或有重复结果')
for(const id of cases)
  for(const arch of arches)for(const backend of tools){
    const row=matrix.find(r=>r.id===id && r.arch===arch && r.backend===backend)
    const expected=readFileSync(join('tests/fixtures/compiler-matrix',id==='core'?'':id,'expected.txt'),'utf8').trim().split(/\r?\n/)
    if(row?.status!=='通过'||row.diff?.length!==0||JSON.stringify(row.actual)!==JSON.stringify(expected))
      throw Error([id,arch,backend,'缺少正确性证据'].join(' '))
  }
const base=resolve('examples/性能对比')
const labels=[...readFileSync(join(base,'测试程序集.eyc'),'utf8').matchAll(/^记下 \(“([^”]+)”/gm)].map(m=>m[1])
if(labels.length!==40)throw Error('测试项目已变化')
const dir=execFileSync(process.execPath,['scripts/compiler-bench40.mjs','--build-only'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','inherit']}).split(/\r?\n/)[0]
console.log(dir)
const out=join(dir,'history')
mkdirSync(out)
copyFileSync(gate,join(out,'matrix.json'))
const outfile=join(dir,'native.cjs')
await build({entryPoints:['src/main/compilers/native/build.ts'],outfile,platform:'node',bundle:true,
  define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))}})
const {buildNativeProject}=createRequire(import.meta.url)(outfile)
const runs=[],samples=[]
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
for(const arch of arches){
  const projectDir=join(dir,'native'+arch)
  mkdirSync(projectDir)
  for(const file of readdirSync(base).filter(f=>/\.(epp|eyc|ell|edt)$/.test(f)))copyFileSync(join(base,file),join(projectDir,file))
  const built=buildNativeProject({projectDir,arch,mode:'compile',projectFile:'性能对比.epp'})
  if(!built.success)throw Error(built.error)
  for(const flag of ['静默.txt','完整.txt'])writeFileSync(join(dirname(built.outputFile),flag),'1')
  for(const tool of tools){
    const exe=tool==='native'?built.outputFile:join(dir,tool+arch+'.exe')
    const pe=readFileSync(exe)
    if(pe.readUInt16LE(pe.readUInt32LE(60)+4)!==(arch==='x86'?332:34404))throw Error('架构不符 '+exe)
    runs.push({arch,tool,exe,sha256:hash(exe)})
  }
}
const info={rounds,started:new Date().toISOString(),cpu:cpus()[0].model,windows:release(),cpp:hash(join(dir,'bench.cpp')),
  zig:execFileSync('compiler/zig/zig.exe',['version'],{encoding:'utf8'}).trim(),
  clang:execFileSync('compiler/llvm/bin/clang.exe',['--version'],{encoding:'utf8'}).split(/\r?\n/)[0],
  binaries:runs.map(({arch,tool,sha256})=>({arch,tool,sha256})),samples}
const reference=readFileSync(join(base,'实测数据','自研x86.txt'),'utf8').trim().split(/\r?\n/).slice(1,41).map(row=>Number(row.split('\t')[1]))
for(let round=0;round<rounds;round++){
  for(let k=0;k<runs.length;k++){
    // Rotate the starting backend; alternate architectures between rounds.
    const {exe,tool,arch}=runs[((k%2+round)%2)*3+(Math.floor(k/2)+round)%3]
    const native=tool==='native', cwd=dirname(exe)
    const saved=()=>readdirSync(cwd).filter(f=>f.endsWith('完整结果.txt'))
    if(native)for(const file of saved())unlinkSync(join(cwd,file))
    console.log(new Date().toISOString(),'start',round+1,arch,tool)
    const stdout=execFileSync(exe,[],{cwd,timeout:1200000,windowsHide:true})
    let raw=stdout.toString()
    if(native){
      if(saved().length!==1)throw Error('未生成完整模式结果 '+cwd)
      const data=readFileSync(join(cwd,saved()[0]))
      raw=data.toString()
      if(!raw.includes('毫秒'))raw=new TextDecoder('gb18030').decode(data)
    }
    const lines=raw.trim().split(/\r?\n/).map(line=>line.split('\t'))
    const rows=(native?lines.slice(1,41):lines).map((cells,i)=>{
      const [id,ms,value]=native?[i+1,...cells]:cells
      if(+id!==i+1||cells.length!==3||!/^\d+(\.\d+)?$/.test(ms)||!/^-?\d+$/.test(value)||+value!==reference[i]||native&&cells[2]!==labels[i])
        throw Error('第 '+(i+1)+' 项不一致 '+cells.join(' / '))
      return {ticks:Math.round(+ms*10000),result:+value}
    })
    const check=rows.reduce((n,r)=>(n*31+(r.result&65535))%1000003,0)
    if(rows.length!==40||check!==648563||native&&Number(lines[42]?.[1])!==check)throw Error('校验错误 '+check)
    samples.push({round:round+1,arch,tool,check,rows})
    writeFileSync(join(out,'rounds.json'),JSON.stringify(info,null,2)+'\n')
    console.log('OK',samples.length,'/',6*rounds,check,rows.reduce((a,r)=>a+r.ticks,0)/10000)
  }
}
execFileSync(process.execPath,['scripts/compiler-bench40-report.mjs',out],{stdio:'inherit'})
if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,readFileSync(join(out,'三路完整对比.md')),{flag:'a'})
if(process.env.GITHUB_OUTPUT)writeFileSync(process.env.GITHUB_OUTPUT,'benchmark_dir='+out+'\n',{flag:'a'})
console.log(out)
