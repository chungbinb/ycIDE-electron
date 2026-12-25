// Isolated compilation only. Do not invoke any of the supplied module's code.
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'

const file=process.argv[2]
if(!file || !/\.ec?$/i.test(file))throw Error('请指定 .e 或 .ec 模块路径')
const repo=dirname(dirname(fileURLToPath(import.meta.url)))
const dir=mkdtempSync(join(tmpdir(),'yc-module-'))
const bundle=join(dir,'check.cjs')
buildSync({
  stdin:{contents:`
    export {inspectModule} from './src/main/modules'
    export {sourceModule} from './src/main/sourceModule'
    export {lowerSources} from './src/main/compilers/native/frontend'
    export {writePeImage} from './src/main/compilers/native/pe'
    export {encodeI386} from './src/main/compilers/native/i386'
    export {lowerNativeIntrinsics} from './src/main/compilers/native/nativeIntrinsics'
    export {encodeX64} from './src/main/compilers/native/x64'
  `,resolveDir:repo},
  platform:'node',bundle:true,outfile:bundle,
  define:{__dirname:JSON.stringify(resolve(repo,'out/ycc0'))}
})
const {inspectModule,sourceModule,lowerSources,encodeX64,encodeI386,lowerNativeIntrinsics,writePeImage}=createRequire(import.meta.url)(bundle)
const module=inspectModule(basename(file),readFileSync(file))
const staticLink=process.argv.includes('--static')
const prefix='_ycModule1_'
const index=sourceModule(module.source,prefix,module.bodies)
const arch=process.argv.includes('--x86')?'x86':'x64'
const baseline=process.argv.find(a=>a.startsWith('--failed-from='))
const key=r=>JSON.stringify([r.category,r.ownerTypeName,r.name])
const selected=baseline?new Set(JSON.parse(readFileSync(baseline.slice('--failed-from='.length),'utf8')).filter(r=>r.error).map(key)):null
const results=[]
for(const {name,category,ownerTypeName} of module.info.symbols){
  if(selected&&!selected.has(key({category,ownerTypeName,name})))continue
  const method=category==='类方法'
  if(category!=='子程序'&&!(method&&process.argv.includes('--classes')))continue
  const sources=new Map([['main.eyc','.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n返回 ()']])
  const resources=new Map()
  const row={arch,staticLink,name,category,ownerTypeName,compat:!method&&module.bodies.has(name)}
  try{
    if(method){
      if(!index.has(ownerTypeName))throw Error('未找到类实现')
      sources.set('main.eyc','.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n.局部变量 实例, '+ownerTypeName+'\n返回 ()')
      index.select(ownerTypeName)
      index.useMethod(name)
    }else{
      if(!index.has(name))throw Error('未找到子程序实现')
      index.select(name)
    }
    const legacyFiles=new Set()
    index.emit(sources,resources,legacyFiles)
    const ir=lowerSources(sources,true,undefined,resources,false,false,legacyFiles)
    if(!ir.functions.some(f=>method?/^_ycClass\d+_/.test(f.name)&&f.name.replace(/^_ycClass\d+_/,'')===name:f.name===prefix+name||f.name.startsWith(prefix+name+'$')))
      throw Error('未实例化子程序，需要提供具体实参类型')
    const missing=new Set()
    lowerNativeIntrinsics(ir,missing,staticLink,arch==='x86')
    if(missing.size)row.coreOps=[...missing]
    const encode=()=>arch==='x86'?encodeI386(ir,false,dir):encodeX64(ir)
    let program=encode()
    const external=[...new Set(program.imports.map(i=>i.dll).filter(d=>/^yc-.*\.dll$/i.test(d)))]
    const objects=new Map()
    if(staticLink&&external.length){
      for(const name of external){
        if(!/^yc-[a-z0-9]+-v1\.dll$/.test(name))throw Error('未知支持库 '+name)
        objects.set(name,readFileSync(join(repo,'resources/native',arch==='x86'?'x86':'',name)))
      }
      ir.runtimeInitializers=external
      program=encode()
    }
    const pe=writePeImage(program,objects)
    if(pe.readUInt16LE(pe.readUInt32LE(60)+4)!==(arch==='x86'?0x14c:0x8664))throw Error('生成架构错误')
  }catch(e){
    row.error=e.message
    const match=/^([^:]+):(\d+)/.exec(row.error)
    if(match)row.owner=sources.get(match[1])?.split('\n').slice(0,+match[2]).reverse().find(s=>s.startsWith('.子程序 '))?.split(',')[0]
  }
  results.push(row)
}
const report=join(dir,'report.json')
writeFileSync(report,JSON.stringify(results,null,2))
console.log(report)
for(const category of new Set(results.map(r=>r.category))){
  const group=results.filter(r=>r.category===category)
  const ok=group.filter(x=>!x.error).length
  console.log({category,total:group.length,ok,failed:group.length-ok})
  if(ok!==group.length)process.exitCode=1
}
