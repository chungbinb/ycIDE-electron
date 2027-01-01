// Verify each built-in independently, using the project reader, native code generator and linker.
// Only static runs receive the EXE alone. Ordinary builds keep their runtime files.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { makeProbe, checkProbeOutput, probeIds } from './library-probes.mjs'

const catalog = JSON.parse(readFileSync('resources/native/catalog.json','utf8'))
const all = probeIds(catalog)
// EUI uses its own SDK integration suite. cnvpe has no static adapter.
const plugins = readdirSync('lib').filter(id => existsSync(join('lib', id, 'plugin.json')))
assert.deepEqual([...all, 'eui', 'cnvpe'].sort(), plugins.sort(), '请更新静态库验证清单')
const args=process.argv.slice(2)
const singleFile = !args.includes('--ordinary')
const isolated=args.includes('--isolated')
const ids=args.filter(a=>!a.startsWith('--'))
const archs=args.includes('--x86')?['x86']:args.includes('--x64')?['x64']:['x86','x64']
const directory = mkdtempSync(join(tmpdir(),'yc-single-test-'))
let passed=0, failed=0
function probe(compile,id,arch) {
  assert(all.includes(id),'未知库 '+id)
  const projectDir=join(directory,arch+'-'+id)
  makeProbe(projectDir,catalog,id)
  const messages=[]
  const result=compile({projectDir,arch,mode:'compile',target:singleFile ? {outputType:'Project',staticLink:true} : undefined},undefined,m=>messages.push(m.text))
  assert(result.success,result.error)
  if(singleFile && !['cncnv','xplib','spec'].includes(id)) assert(result.staticLibraries?.includes(id),messages.join(' '))
  if(singleFile) assert.deepEqual(readdirSync(dirname(result.outputFile)),[basename(result.outputFile)])
  const pe=readFileSync(result.outputFile)
  assert.equal(pe.readUInt16LE(pe.readUInt32LE(60)+4),arch==='x86'?0x14c:0x8664)
  if(isolated){
    // Start from the project inputs again. The child only sees ycc0 and
    // this sample, without a PATH, repository access or child processes.
    const original=dirname(result.outputFile)
    assert(original.startsWith(join(projectDir,'build')+sep))
    rmSync(original,{recursive:true,force:true})
    const compiler=join(directory,'ycc0.cjs')
    const child=spawnSync(process.execPath,[
      '--permission','--allow-fs-read='+compiler,'--allow-fs-read='+projectDir,'--allow-fs-write='+projectDir,
      compiler,'build','静态.epp','--arch',arch,'--json',...(singleFile?['--static']:[]),
    ],{cwd:projectDir,env:{SystemRoot:process.env.SystemRoot,TEMP:projectDir,TMP:projectDir,PATH:''},
       encoding:'utf8',windowsHide:true,timeout:30000})
    assert.ifError(child.error)
    assert.equal(child.status,0,child.stderr+child.stdout)
    const built=JSON.parse(child.stdout)
    assert(built.success,built.error)
    assert.equal(resolve(projectDir,built.outputFile),result.outputFile)
    assert(readFileSync(result.outputFile).equals(pe),'独立编译结果与直接调用后端不一致')
    if(singleFile)assert.deepEqual(readdirSync(original),[basename(result.outputFile)])
  }
  const standalone=join(directory,'run-'+arch+'-'+id)
  mkdirSync(standalone)
  const exe=join(standalone,'test.exe')
  copyFileSync(result.outputFile,exe)
  if (!singleFile) for (const name of readdirSync(dirname(result.outputFile))) {
    if (name!==basename(result.outputFile)) copyFileSync(join(dirname(result.outputFile),name),join(standalone,name))
  }
  rmSync(projectDir,{recursive:true,force:true})
  const run=spawnSync(exe,[],{cwd:standalone,encoding:'utf8',windowsHide:true,timeout:5000})
  assert.equal(run.status,0,JSON.stringify([run.status,run.error?.message,run.stderr,run.stdout]))
  checkProbeOutput(id,run.stdout)
  rmSync(standalone,{recursive:true,force:true})
}
try {
  if(isolated)copyFileSync('out/ycc0/ycc0.cjs',join(directory,'ycc0.cjs'))
  const module=join(directory,'compiler.cjs')
  await build({entryPoints:['src/main/compilers/native/build.ts'],outfile:module,bundle:true,platform:'node',
    define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))}})
  const require = createRequire(import.meta.url)
  const child = require('node:child_process')
  function compile(...args) {
    const calls = ['exec','execSync','execFile','execFileSync','spawn','spawnSync','fork']
    const saved = calls.map(name=>child[name])
    try {
      for (const name of calls) child[name] = () => { throw Error('禁止调用外部编译工具') }
      return require(module).buildNativeProject(...args)
    } finally { calls.forEach((name,i)=>child[name]=saved[i]) }
  }
  for (const arch of archs) for (const id of ids.length?ids:all) {
    try {probe(compile,id,arch);passed++;console.log('PASS',arch,id)}
    catch(e){failed++;console.error('FAIL',arch,id,JSON.stringify(e.message));process.exitCode=1}
  }
  console.log({passed,failed})
} finally {rmSync(directory,{recursive:true,force:true,maxRetries:5})}
