// 汇总本机已完成的验收。此命令不执行发行包，也不能生成或改写查看器证据。
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { json, pkg, root } from './build.mjs'
import { architectures } from './matrix.mjs'
import { assertEvidence, releaseEvidence } from './evidence.mjs'
import { writeReports } from './reports.mjs'

function load(dir) {
  const r=json(join(dir,'verification.json'))
  if (r.status!=='passed' || r.error || r.issues?.length!==0 || !r.faults?.length ||
      r.archive.version!==pkg.version || architectures.some(arch=>r.loaded[arch]!==r.runtime[arch].dlls)) {
    throw Error('验收未完整通过或版本不同 '+dir)
  }
  const manifest=json(join(dir,'files.json'))
  const files=Object.values(manifest.files)
  if (manifest.sha256!==r.archive.sha256 || manifest.file!==r.archive.file || manifest.version!==r.archive.version ||
      files.length!==r.archive.files || files.reduce((total,f)=>total+f.size,0)!==r.archive.bytes) {
    throw Error('发行清单与记录不匹配 '+dir)
  }
  const evidence=releaseEvidence(root,r)
  assertEvidence(evidence)
  if (r.viewer!==evidence.groups.flatMap(g=>g.commands).length) throw Error('查看器命令数量与证据不符 '+dir)
  // 保留原始运行耗时。对照时只忽略耗时、归档文件名、压缩摘要和运行时间戳。
  const comparable={ files:manifest.files, matrix:r.matrix.map(row=>({...row,elapsedMs:undefined})) }
  for (const key of ['host','system','tools','metadata','registered','viewer','runtime','loaded','faults','libraries','eui','zigLibrary']) {
    comparable[key]=r[key]
  }
  return {r,comparable}
}

const {positionals,values}=parseArgs({options:{output:{type:'string'}},allowPositionals:true})
if (!positionals.length || !values.output) throw Error('需要已通过验收的工作目录和 --output=报告目录')
const first=load(resolve(positionals[0]))
const archives=[first.r.archive]
for (const dir of positionals.slice(1)) {
  const {r,comparable}=load(resolve(dir))
  for (const key of Object.keys(first.comparable)) {
    if (!isDeepStrictEqual(first.comparable[key],comparable[key])) throw Error('两次验证的 '+key+' 结果不同 '+dir)
  }
  if (archives.some(a=>a.file===r.archive.file || a.sha256===r.archive.sha256)) throw Error('归档重复 '+r.archive.file)
  archives.push(r.archive)
}
const out=resolve(values.output)
mkdirSync(out,{recursive:true})
writeReports(out,first.r,archives)
console.log('已汇总 '+archives.length+' 个归档 '+join(out,'report.md'))
