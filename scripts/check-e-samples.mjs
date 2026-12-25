// Build the real importer and native backend together, without starting Electron.
import { buildE8 } from './e8-project.mjs'
import { buildSync } from 'esbuild'
import childProcess from 'node:child_process'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const emit = process.argv.includes('--emit')
const arch=process.argv.includes('--x86')?'x86':'x64'
const machine=arch==='x86'?0x14c:0x8664
const staticLink=process.argv.includes('--static')
const mapPath=process.argv.find(arg=>arg.startsWith('--module-map='))?.slice('--module-map='.length)
const moduleMap=mapPath?JSON.parse(readFileSync(mapPath,'utf8')):{}
function expandConditions(source,vars,used){
  const stack=[]
  function test(key){
    if(!key)return true
    const [name,expected]=key.split('=')
    if(!Object.hasOwn(vars,name))throw Error('缺少条件变量 '+name)
    used.add(name)
    return expected===undefined?Boolean(vars[name]):String(vars[name])===expected
  }
  const output=[]
  for(const line of source.split(/\r?\n/)){
    const directive=/^\s*'\s*\$(如果|否则|结束)(?:\(([^()]+)\))?\s*$/.exec(line)
    const parent=stack.at(-1)
    if(directive){
      const [,kind,key]=directive
      if(kind==='如果'){
        if(!key)throw Error('缺少向导条件')
        const active=parent?.active!==false&&test(key)
        stack.push({active,matched:active})
      }else if(!parent)throw Error('向导条件不配对')
      else if(kind==='结束')stack.pop()
      else{
        parent.active=stack.at(-2)?.active!==false&&!parent.matched&&test(key)
        parent.matched||=parent.active
      }
      continue
    }
    if(parent?.active===false)continue
    const declaration=/^(\s*\.(?:局部变量|程序集变量|参数)\s+.*?,)\s*\$如果\(([^()]+)\)\s*$/.exec(line)
    if(!declaration)output.push(line)
    else if(test(declaration[2]))output.push(declaration[1])
  }
  if(stack.length)throw Error('向导条件未结束')
  return output.join(source.includes('\r\n')?'\r\n':'\n')
}

const templatePath=process.argv.find(arg=>arg.startsWith('--template-map='))?.slice('--template-map='.length)
const templateMap=templatePath?JSON.parse(readFileSync(templatePath,'utf8')):{}
const withSources=process.argv.includes('--with-module-sources')
const source = process.argv.slice(2).find(arg => !arg.startsWith('--')) || process.env.YC_E_ROOT
if (!source) throw Error('请指定易语言安装目录，例如 node scripts/check-e-samples.mjs "F:/Program Files (x86)/e" --emit')
const root = resolve(source)
const out = mkdtempSync(join(tmpdir(),'yc-samples-'))
console.log(out)
const bundle = join(out,'check.cjs')
buildSync({absWorkingDir:repo,stdin:{contents:[
  "export {parseNativeProjectSnapshot} from './src/main/eproject/sections'",
  "export {writeImportedProject} from './src/main/eproject/ycProjectWriter'",
  "export {buildNativeProject} from './src/main/compilers/native/build'",
].join('\n'),resolveDir:repo},outfile:bundle,bundle:true,platform:'node',format:'cjs',define:{__dirname:JSON.stringify(join(repo,'out/ycc0'))}})
// Bundle the TS driver first. From this point no child compiler/linker is permitted.
const attempted=[]
for(const key of ['spawn','exec','execFile','fork','spawnSync','execSync','execFileSync']){
  childProcess[key]=exe=>{ attempted.push(String(exe)); throw Error('禁止调用外部工具 '+exe) }
}
syncBuiltinESMExports()
const {parseNativeProjectSnapshot,writeImportedProject,buildNativeProject:compile}=createRequire(import.meta.url)(bundle)
const buildNativeProject=options=>compile({...options,arch,modulesEnabled:true,
  target:staticLink?{outputType:'Project',staticLink:true}:undefined})
const files=readdirSync(root,{recursive:true,withFileTypes:true})
  .filter(f=>f.isFile() && /\.e$/i.test(f.name)).map(f=>join(f.parentPath,f.name)).sort()
if (!files.length) throw Error('目录中未找到 .e 文件')
const rows=[]
for (const eFilePath of files){
  const row={file:eFilePath.slice(root.length+1),id:rows.length,stage:'import'}
  rows.push(row)
  try{
    const projectDir=join(out,String(row.id))
    const snapshot=parseNativeProjectSnapshot(readFileSync(eFilePath))
    const mapped=moduleMap[row.file.replaceAll('\\','/')]
    const companion=mapped?resolve(root,[mapped].flat()[0]):withSources && /_例程\.e$/i.test(eFilePath) ? eFilePath.replace(/_例程\.e$/i,'_模块.e') : ''
    if(mapped&&!files.includes(companion))throw Error('指定的模块源码不在样例目录中')
    const moduleSource=companion && files.includes(companion) ? {name:basename(companion),snapshot:parseNativeProjectSnapshot(readFileSync(companion))}:undefined
    if(Array.isArray(mapped)){
      moduleSource.additional=mapped.slice(1).map(file=>{
        const source=resolve(root,file)
        if(!files.includes(source))throw Error('指定的模块源码不在样例目录中')
        return {name:basename(source),snapshot:parseNativeProjectSnapshot(readFileSync(source))}
      })
    }
    if(moduleSource)row.moduleSource=[moduleSource,...(moduleSource.additional??[])].map(m=>m.name).join('、')
    const {warnings}=writeImportedProject({eFilePath,moduleSource,compatibilityEnabled:withSources,projectDir,projectName:basename(eFilePath).slice(0,-2),snapshot})
    if(!moduleSource)row.moduleSource=warnings.filter(w=>w.startsWith('已按公开签名链接模块源码 ')).map(w=>w.split(' ').pop()).join('、')||undefined
    const vars=templateMap[row.file.replaceAll('\\','/')]
    if(vars){
      const used=new Set()
      for(const name of readdirSync(projectDir).filter(n=>n.endsWith('.eyc'))){
        const path=join(projectDir,name),original=readFileSync(path,'utf8')
        const expanded=(vars.$conditions?expandConditions(original,vars,used):original).replace(/“\$\(([^()\r\n]+)\)”/g,(_,key)=>{
          if(!Object.hasOwn(vars,key))throw Error('缺少模板变量 '+key)
          const value=vars[key]
          used.add(key)
          if(Number.isSafeInteger(value))return String(value)
          if(typeof value==='string'&&!/[“”"\r\n\0]/.test(value))return '“'+value+'”'
          throw Error('无效的模板变量 '+key)
        })
        if(expanded!==original)writeFileSync(path,expanded)
      }
      if(vars.$constants){
        for(const name of readdirSync(projectDir).filter(n=>n.endsWith('.ecs'))){
          const path=join(projectDir,name)
          const text=readFileSync(path,'utf8').replace(/^(\.常量\s+([^,\r\n]+)),?[ \t]*(?=,|\r?$)/gm,(line,prefix,key)=>{
            if(!Object.hasOwn(vars.$constants,key))return line
            const value=vars.$constants[key]
            used.add(key)
            if(Number.isSafeInteger(value))return prefix+', '+value
            if(typeof value==='string'&&!/[“”"\r\n\0]/.test(value))return prefix+', “'+value+'”'
            throw Error('无效的向导常量 '+key)
          })
          writeFileSync(path,text)
        }
      }
      if(!used.size)throw Error('未匹配到模板占位符')
      row.templateVariables=[...used]
    }
    row.warnings=warnings
    if(warnings.some(w=>w.includes('已生成导入说明')))throw Error('无源码结构')
    const code=readdirSync(projectDir).filter(n=>/\.(eyc|ell|edt|egv)$/i.test(n)).map(n=>readFileSync(join(projectDir,n),'utf8')).join('\n')
    row.placeholders=code.match(/_Lib\d+(?:Cmd|Type|Const)\d+/g)?.length||0
    const forms=readdirSync(projectDir).filter(n=>/\.efw$/i.test(n)).map(n=>JSON.parse(readFileSync(join(projectDir,n),'utf8')))
    row.missingControls=forms.flatMap(f=>(f.controls??[]).filter(c=>/^_Lib\d+Type\d+$/.test(c.type)).map(c=>c.type))
    row.missingMethods=[...new Set(code.match(/_Sub_0x[0-9a-f]+/gi)??[])]
    row.stage='compile'
    const result=buildNativeProject({projectDir,checkOnly:!emit})
    if(!result.success)throw Error(result.error)
    if (emit) {
      const pe = readFileSync(result.outputFile)
      const offset = pe.readUInt32LE(0x3c)
      if (pe.readUInt16LE(0) !== 0x5a4d || pe.readUInt32LE(offset) !== 0x4550 ||
          pe.readUInt16LE(offset+4) !== machine) throw Error('无效的 Windows '+arch+' 程序')
      const dll = /\.dll$/i.test(result.outputFile)
      if (!!(pe.readUInt16LE(offset+22)&0x2000) !== dll) throw Error('PE 输出类型与扩展名不一致')
      row[dll?'dll':'exe'] = result.outputFile.slice(out.length+1)
    }
    row.stage='ok'
  }catch(e){row.error=e.message}
}
if(process.argv.includes('--with-e8')){
  const builds=[]
  const groups=new Map()
  for(const f of readdirSync(root,{recursive:true,withFileTypes:true})){
    if(!f.isFile()||!/[.]e8$/i.test(f.name))continue
    const path=join(f.parentPath,f.name)
    const item={file:path.slice(root.length+1)}
    builds.push(item)
    try{
      Object.assign(item,buildE8(path,root,out,files,buildNativeProject,emit))
      if(emit){
        const pe=readFileSync(join(out,item.exe))
        const offset=pe.readUInt32LE(0x3c)
        if(pe.readUInt16LE(0)!==0x5a4d||pe.readUInt32LE(offset)!==0x4550||pe.readUInt16LE(offset+4)!==machine)
          throw Error('E8 产物不是 '+arch+' PE')
      }
      for(const id of item.ids){
        if(!groups.has(id))groups.set(id,[])
        groups.get(id).push(item)
      }
    }catch(error){item.error=error.message}
  }
  writeFileSync(join(out,'e8.json'),JSON.stringify(builds,null,2))
  for(const [id,items] of groups){
    const row=rows[id]
    if(row.stage!=='compile'||!row.error)continue
    row.standaloneError=row.error
    delete row.error
    row.e8=items.map(i=>i.file)
    row.exe=items[0].exe
    row.stage='ok'
  }
}
if(attempted.length)throw Error('检测到外部工具调用 '+attempted.join('、'))
writeFileSync(join(out,'target.json'),JSON.stringify({arch,staticLink,emit,attempted}))
const passed = rows.filter(r=>r.stage==='ok').length
const heading = emit ? '已生成 '+arch+' EXE' : '通过编译检查'
const report = [
  '# 易语言自带源码编译报告', '',
  `共 ${rows.length} 个工程，${passed} 个${emit?`已生成 ${arch} ${staticLink?'静态':'普通'}文件（其中 DLL ${rows.filter(r=>r.dll).length} 个）`:heading}，其余 ${rows.length-passed} 个列出首个错误。此脚本不会运行生成的程序。`,
  '', '编号 | 源文件 | 源码支持库占位符数 | 未解析的控件类型或子程序 | 编译结果', '---:|---|---:|---|---',
  ...rows.map(r=>[r.id,r.file,r.placeholders??'—',[...new Set([...(r.missingControls??[]),...(r.missingMethods??[])])].join('、')||'—',r.error||(r.dll?'已生成 '+arch+' DLL':r.e8?heading+'（E8 联编 '+r.e8.join('、')+'）':r.templateVariables?heading+'（已实例化模板）':r.moduleSource?heading+'（链接 '+r.moduleSource+'）':heading)]
    .map(v=>String(v).replaceAll('|','&#124;').replace(/[\r\n]+/g,' ')).join(' | ')),
]
writeFileSync(join(out,'report.md'),report.join('\n')+'\n')
writeFileSync(join(out,'report.json'),JSON.stringify(rows,null,2))
console.log(files.length,Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.stage)).map(([k,v])=>[k,v.length])))
