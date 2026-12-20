// 从 Node ICU 中国历逐月提取首日，运行时不依赖 Node 或系统语言。
import { writeFileSync } from 'node:fs'
const calendar = new Intl.DateTimeFormat('en-u-ca-chinese',{ year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC' })
const lunar = day => Object.fromEntries(calendar.formatToParts((day-25569)*86400000).map(p=>[p.type,p.value]))
const rows = ['// 农历年首日（OLE）、闰月、每月是否为 30 天（最低位为正月）。']
let day=Date.UTC(1880,0,1)/86400000+25569
while(lunar(day).month!=='1'||lunar(day).day!=='1') day++
for(let y=1880;y<=2100;y++){
  const start=day
  let leap=0,mask=0
  for(let m=0;m<13;m++){
    const p=lunar(day)
    if(Number(p.relatedYear)!==y) break
    if(p.day!=='1') throw Error('月首错误 '+day)
    if(p.month.endsWith('bis')) leap=parseInt(p.month)
    day+=29
    if(lunar(day).day==='30') {mask|=1<<m;day++}
  }
  if(Number(lunar(day).relatedYear)!==y+1) throw Error('年首错误 '+y)
  rows.push('    {'+start+', '+leap+', '+mask+'}, // '+y)
}
writeFileSync(new URL('../../lib/cncalendar/impl/years.inc',import.meta.url),rows.join('\n')+'\n')
