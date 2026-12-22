// Build the real importer and x64 backend together, without starting Electron.
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const emit = process.argv.includes('--emit')
const source = process.argv.slice(2).find(arg => arg !== '--emit') || process.env.YC_E_ROOT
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
const {parseNativeProjectSnapshot,writeImportedProject,buildNativeProject}=createRequire(import.meta.url)(bundle)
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
    const {warnings}=writeImportedProject({eFilePath,projectDir,projectName:basename(eFilePath).slice(0,-2),snapshot})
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
          pe.readUInt16LE(offset+4) !== 0x8664) throw Error('无效的 Windows x64 程序')
      row.exe = result.outputFile.slice(out.length+1)
    }
    row.stage='ok'
  }catch(e){row.error=e.message}
}
const passed = rows.filter(r=>r.stage==='ok').length
const heading = emit ? '已生成 x64 EXE' : '通过编译检查'
const report = [
  '# 易语言自带源码编译报告', '',
  `共 ${rows.length} 个工程，${passed} 个${heading}，其余 ${rows.length-passed} 个列出首个错误。此脚本不会运行生成的程序。`,
  '', '编号 | 源文件 | 源码支持库占位符数 | 未解析的控件类型或子程序 | 编译结果', '---:|---|---:|---|---',
  ...rows.map(r=>[r.id,r.file,r.placeholders??'—',[...new Set([...(r.missingControls??[]),...(r.missingMethods??[])])].join('、')||'—',r.error||heading]
    .map(v=>String(v).replaceAll('|','&#124;').replace(/[\r\n]+/g,' ')).join(' | ')),
]
writeFileSync(join(out,'report.md'),report.join('\n')+'\n')
writeFileSync(join(out,'report.json'),JSON.stringify(rows,null,2))
console.log(files.length,Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.stage)).map(([k,v])=>[k,v.length])))
