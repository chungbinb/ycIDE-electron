// node scripts/compiler-bench40-report.mjs [benchmark output folder]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const base=resolve('examples/性能对比')
const raw=join(base,'实测数据')
const dir=process.argv[2] ? resolve(process.argv[2]) : raw
const arches=['x86','x64'], names=['自研','Zig','LLVM']
const labels=[...readFileSync(join(base,'测试程序集.eyc'),'utf8').matchAll(/^记下 \(“([^”]+)”/gm)].map(m=>m[1])
if(labels.length!==40) throw Error('测试项数已变更')
const sum=x=>x.reduce((a,b)=>a+b,0)
const checks=rows=>rows.reduce((n,r)=>(n*31+(r.result&65535))%1000003,0)
const path=join(dir,'rounds.json')
const history=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):undefined
function load(arch,tool) {
  if(history){
    const {rounds,samples}=history
    const group=samples.filter(s=>s.arch===arch&&s.tool===(tool==='自研'?'native':tool.toLowerCase()))
    if(rounds<3||rounds%2!==1||group.length!==rounds)throw Error('轮次不完整')
    for(let i=1;i<=rounds;i++){
      const rows=group.find(s=>s.round===i)?.rows
      if(rows?.length!==40||checks(rows)!==648563)throw Error(arch+tool+' 第 '+i+' 轮校验失败')
    }
    return labels.map((_,i)=>{
      const values=group.map(s=>s.rows[i])
      if(new Set(values.map(x=>x.result)).size!==1||values.some(x=>!Number.isSafeInteger(x.ticks)||x.ticks<0))throw Error('各轮结果不同或耗时无效')
      const timings=values.map(row=>row.ticks)
      return {...values.sort((a,b)=>a.ticks-b.ticks)[Math.floor(rounds/2)],timings}
    })
  }
  const native=tool==='自研'
  const file=join(native?raw:dir, native?'自研'+arch+'.txt':tool.toLowerCase()+arch+'.tsv')
  const lines=readFileSync(file,'utf8').trim().split(/\r?\n/).map(line=>line.split('\t'))
  if(lines.length!==(native?43:40))throw Error('项目数错误 '+file)
  const rows=(native?lines.slice(1,41):lines).map((cells,i)=>{
    const [id,t,v]=native?[i+1,...cells]:cells
    if(cells.length!==3 || +id!==i+1 || (native&&cells[2]!==labels[i]) ||
      !/^\d+(\.\d+)?$/.test(t)||!/^-?\d+$/.test(v))throw Error(file+' 第 '+(i+1)+' 项格式错误')
    return {ticks:Math.round(+t*10000),result:+v}
  })
  if(checks(rows)!==648563)throw Error(file+' 校验值错误 '+checks(rows))
  if(native && (Number(lines[42][1])!==checks(rows)|| Math.abs(Number(lines[41][1])*10000-sum(rows.map(x=>x.ticks)))>20))
    throw Error(file+' 合计或校验值错误')
  return rows
}
const columns=arches.flatMap(arch=>names.map(tool=>load(arch,tool)))
const wins=Array(6).fill(0)
function highlight(values, count=true) {
  return values.map((value,i)=>{
    const offset=i<3?0:3
    const best=value===Math.min(...values.slice(offset,offset+3))
    if(best && count)wins[i]++
    const text=(value/10000).toFixed(4)
    return best?'**'+text+'**':text
  })
}
const rows=labels.map((label,i)=>{
  const actual=columns.map(c=>c[i].result)
  if(new Set(actual).size!==1)throw Error('第 '+(i+1)+' 项结果不同 '+actual.join('/'))
  return '| '+[i+1,label,...highlight(columns.map(c=>c[i].ticks)),actual[0]].join(' | ')+' |'
})
const totals=columns.map(col=>sum(col.map(row=>row.ticks)))
const output=[
  '# 40 项性能对比 · Windows 完整模式','',
  '自研、Zig、LLVM 在 x86 和 x64 下共得到 240 个读数。六组的 40 个结果逐项相同，校验值均为 **648563**。','',
  '单位为毫秒，越小越好。每行在 x86、x64 各自的三列中**加粗耗时最短者**，同值并列。合计按显示的 40 个耗时相加，不计入胜场。','',
  '| 架构 | 自研胜出 | Zig 胜出 | LLVM 胜出 | 自研合计 | Zig 合计 | LLVM 合计 |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...arches.map((arch,i)=>'| '+[arch,...wins.slice(i*3,i*3+3),...highlight(totals,false).slice(i*3,i*3+3)].join(' | ')+' |'),
  '','## 逐项读数','',
  '| 序号 | 项目和完整次数 | 自研 x86 | Zig x86 | LLVM x86 | 自研 x64 | Zig x64 | LLVM x64 | 计算结果 |',
  '|---:|---|---:|---:|---:|---:|---:|---:|---:|',
  ...rows,
  '| | 合计 | '+highlight(totals,false).join(' | ')+' | |',
  '| | 胜出项数 | '+wins.join(' | ')+' | |',
  '','## 测量范围','',
  '- 本轮六个程序按自研 x86、自研 x64、 Zig x86、LLVM x86、Zig x64、LLVM x64 顺序单独运行，每项一轮。使用 Windows 高精度计时器，合计不包含启动、输出和准备数据。接近的数值可能随负载而变化。',
  '- IDE 直接转换原工程时不支持点型、变体型数组等语法。两个外部工具链使用同一份经适配的 IDE 生成 C++。适配了计时、控制台输出、数组类型与一基索引（6、40 项），按物类源码补充 C++ 类（32–34 项）。变体沿用项目运行库。未更改原工程和计次上限。',
  '- Zig 0.17.0-dev.1417+20befa4e6 使用 zig c++ -O2 和 Windows GNU 目标。LLVM 使用 Clang 22.1.0 /O2、MSVC SDK、LLD。两者共享 C++ 前端产物，但标准库、运行库和 ABI 有差异。测试包含转换、复制和分配的成本，不能单独归因于 CPU 指令优化。',
  '- 整数数组与字节集的逐个读写反复访问 1000 个元素。自研后端可用 SSE2 批量处理连续元素。取文本中间的计时还包含取代码和校验累加。',
  '- 固定输入允许编译器优化掉重复工作。结果一致表示本次输出一致，不能证明每个循环都逐次执行，也不能证明未适配的 IDE 能直接编译原工程。',
  '','[原始数据](实测数据) · [构建及运行脚本](../../scripts/compiler-bench40.mjs) · [校验及报告脚本](../../scripts/compiler-bench40-report.mjs)',''
]
const outDir=process.argv[2]?dir:base
if(history){
  output[0]+=' · '+history.rounds+' 轮中位数'
  output[2]=output[2].replace('240',String(history.rounds*240))
  output[output.findIndex(line=>line.startsWith('- 本轮六个'))]='- '+history.cpu+'，Windows '+history.windows+'。六个程序串行执行，每轮轮换起始编译器和架构。每项取 '+history.rounds+' 轮中位数，合计为逐项中位数之和。计时不含启动、输出和数据准备。'
  output[output.findIndex(line=>line.startsWith('- Zig '))]='- Zig '+history.zig+'，'+history.clang+'。均启用 O2。两者适配后的 C++ 摘要为 '+history.cpp+'。'
  const warnings=[]
  columns.forEach((column,k)=>column.forEach(({timings},i)=>{
    if(Math.max(...timings)>Math.min(...timings)*2){
      warnings.push('- 第 '+(i+1)+' 项，'+names[k%3]+' '+arches[Math.floor(k/3)]+'，各轮用时 '+timings.map(t=>(t/10000).toFixed(4)).join('、')+' ms。')
    }
  }))
  if(warnings.length)output.splice(output.length-2,0,'## 轮次波动','', '以下各项的最大值超过最小值的两倍，全部读数均保留。','',...warnings,'')
  output[output.length-2]='[逐轮原始数据](rounds.json) · [语义报告](matrix.json) · [运行脚本](../../../scripts/bench40-rounds.mjs)'
}
writeFileSync(join(outDir,'三路完整对比.md'),output.join('\n'))
console.log(output.slice(7,10).join('\n'))

// Standalone, offline view. The summary always represents all 40 tests.
function display() {
  const {labels,columns,wins,totals,names}=JSON.parse(document.querySelector('#data').textContent)
  const $=id=>document.getElementById(id)
  const title=['x86','x64']
  const ms=t=>(t/10000).toFixed(4)
  const seconds=t=>(t/1e7).toFixed(2)
  function winner(i,k) {
    const j=k<3?0:3
    return columns[k][i].ticks===Math.min(...columns.slice(j,j+3).map(c=>c[i].ticks))
  }
  function draw(){
    const arch=$('arch').value
    const groups=arch==='all'?[0,1]:[+arch]
    const keys=groups.flatMap(a=>[a*3,a*3+1,a*3+2])
    const query=$('q').value.trim().toLowerCase()
    const pick=$('winner').value
    const list=labels.map((_,i)=>i).filter(i=>
      (labels[i].toLowerCase().includes(query)||String(i+1)===query)&&
      (pick==='all'||groups.some(a=>winner(i,a*3+Number(pick)))))
    if($('sort').value!=='id'){
      const score=i=>Math.max(...groups.map(a=>{
        const t=columns.slice(a*3,a*3+3).map(c=>c[i].ticks)
        return $('sort').value==='cost'?Math.max(...t):Math.max(...t)-Math.min(...t)
      }))
      list.sort((a,b)=>score(b)-score(a))
    }
    $('summary').innerHTML=groups.map(a=>{
      const ts=totals.slice(a*3,a*3+3)
      return '<section><h2>'+title[a]+' <span>全量合计 · 秒</span><span>胜出项数</span></h2>'+
        ts.map((t,k)=>'<div class="barrow '+(t===Math.min(...ts)?'best':'')+'"><b>'+names[k]+'</b><div class="track"><i style="width:'+100*t/Math.max(...ts)+'%"></i></div><strong>'+seconds(t)+'</strong><em>'+wins[a*3+k]+' / 40</em></div>').join('')+'</section>'
    }).join('')
    $('count').textContent=list.length+' / 40 项'
    $('head').innerHTML='<tr><th>序号</th><th>项目 · 完整次数</th>'+keys.map(k=>'<th class="'+(k%3===0?'sep':'')+'">'+title[Math.floor(k/3)]+' · '+names[k%3]+'</th>').join('')+'<th class="sep">结果</th></tr>'
    const body=$('rows')
    body.replaceChildren()
    for(const i of list) {
      const tr=body.insertRow()
      tr.insertCell().textContent=i+1
      tr.insertCell().textContent=labels[i]
      for(const k of keys){
        const cell=tr.insertCell()
        if(k%3===0) cell.classList.add('sep')
        const best=winner(i,k)
        if(best)cell.classList.add('win')
        const value=document.createElement(best?'strong':'span')
        value.textContent=ms(columns[k][i].ticks)
        const timings=columns[k][i].timings
        if(timings){
          cell.title='逐轮耗时（ms） '+timings.map(ms).join(' / ')
          if(Math.max(...timings)>Math.min(...timings)*2)cell.style.textDecoration='underline dotted #b07414'
        }
        cell.append(value)
      }
      const result=tr.insertCell()
      result.textContent=columns[0][i].result
      result.className='sep'
    }
    $('empty').hidden=!!list.length
  }
  for(const id of ['arch','winner','sort','q'])$(id).addEventListener('input',draw)
  draw()
}

const payload=JSON.stringify({labels,columns,wins,totals,names}).replaceAll('<','\\u003c')
const html=`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>40 项性能对比 · ycIDE</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#162538;font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1440px;margin:auto;padding:32px 3vw}header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap}
h1{font-size:28px;margin:4px 0}p{color:#516377;margin:4px 0 16px}small{letter-spacing:1.5px;color:#45607a;font-weight:700}
#check{color:#006a53;background:#dcf4eb;border-radius:8px;padding:8px 14px;font-weight:600}
#summary{display:flex;gap:16px;flex-wrap:wrap;margin:14px 0 22px}
section,article{background:white;border:1px solid #dbe2eb;border-radius:12px;overflow:hidden}
section{flex:1 1 365px;padding:14px 22px 16px}h2{display:flex;align-items:center;font-size:19px;margin:0 0 10px}
h2 span{font-size:13px;color:#52667b;margin-left:14px;font-weight:400}h2 span:last-child{margin-left:auto}
.barrow{display:grid;grid-template-columns:50px 1fr 64px 62px;align-items:center;margin:6px 0;gap:8px}
.track{height:8px;border-radius:3px;background:#edf2f6}i{display:block;height:100%;background:#8aa6c9;border-radius:3px}
em,.barrow strong{font-style:normal;font-weight:500;text-align:right}.best i{background:#00896c}.best strong,.best b{font-weight:750;color:#007158}
nav{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
input,select{font:inherit;color:inherit;background:white;border:1px solid #c8d4e0;padding:7px 10px;border-radius:7px}input{width:195px}
#count{margin-left:auto;color:#52667b}article{overflow:auto;max-height:70vh}table{width:100%;border-spacing:0;white-space:nowrap}
td,th{text-align:right;padding:9px 12px;border-bottom:1px solid #e7ecf2}th{background:#203653;color:white;position:sticky;top:0;font-size:13px;z-index:2}
td:first-child{color:#65778c}td:nth-child(2),th:nth-child(2){text-align:left;position:sticky;left:0}
td:nth-child(2){background:white}th:nth-child(2){z-index:3}td.sep{border-left:1px solid #d9e2ea}
td.win{background:#e3f6ef;color:#006449}td.win strong{font-weight:750}tbody tr:hover td{background:#eff5ff}tbody tr:hover td.win{background:#cdf0e3}
#empty{padding:18px;text-align:center}details{padding:14px 0;color:#42546b}summary{cursor:pointer;font-weight:600}
@media(max-width:600px){main{padding:15px 10px}h1{font-size:22px}td,th{padding:8px}td:nth-child(2),th:nth-child(2){white-space:normal;min-width:125px;max-width:140px}section{padding:12px}}
@media print{article{max-height:none;overflow:visible}nav{display:none}td,th{padding:3px;font-size:10px}th{position:static;color:black}main{padding:0}}
</style>
<main><header><div><small>ycIDE · WINDOWS · 完整模式</small><h1>40 项性能对比</h1></div>
<div id="check">✓ 六组结果逐项一致　校验值 648563</div></header>
<p>表格单位为毫秒。各架构耗时最短的数值以<strong style="color:#006449">绿色粗体</strong>标出。每项一轮，较小差距可能来自运行波动。</p>
<div id="summary"></div>
<nav>
<select id="arch" aria-label="架构"><option value="all">双架构</option><option value="0">x86</option><option value="1">x64</option></select>
<select id="winner" aria-label="胜出者"><option value="all">全部胜出者</option><option value="0">自研胜出</option><option value="1">Zig 胜出</option><option value="2">LLVM 胜出</option></select>
<select id="sort" aria-label="排序"><option value="id">原始顺序</option><option value="cost">最耗时优先</option><option value="gap">耗时差最大优先</option></select>
<input type="search" placeholder="查找项目或序号" aria-label="查找项目或序号" id="q"><span id="count"></span></nav>
<article><table><thead id="head"></thead><tbody id="rows"></tbody></table><div id="empty" hidden>没有匹配的项目</div></article>
<details open><summary>如何解读结果</summary>
六组在同机串行实测，每项一轮。Zig C++ 和 LLVM Clang 均使用 O2，对 IDE 生成代码中的类型数组、物类、计时及输出做了兼容处理。所有测试均含各自运行库的开销。固定输入允许编译优化。双架构视图筛选时，任一架构胜出就会显示该项。上方合计始终包含 40 项。</details>
</main><script type="application/json" id="data">${payload}</script><script>(${display.toString()})();</script></html>`
writeFileSync(join(outDir,'三路完整对比.html'),history?html.replaceAll('每项一轮','每项取 '+history.rounds+' 轮中位数，合计为中位数之和。悬停可看每轮读数，点线表示最大值超过最小值两倍'):html)
