import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import {read, string, fields, tables} from './migration/interface-tables.mjs'
import {excludedLibraries} from './migration/eyuyan-scope.mjs'
const index = {}
for (const id of readdirSync('lib').sort()) {
  if(id==='krnln') continue
  const load = type => {
    const path='lib/'+id+'/'+id+'.'+type+'.json'
    return existsSync(path) ? JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')) : {}
  }
  const types=load('library').dataTypes??[]
  const units=load('window-units').windowUnits??[]
  const constants=load('constants').constants??[]
  const commands={}
  for(const cmd of load('commands.ycmd').commands??[]){
    if(Number.isInteger(cmd.commandIndex))commands[cmd.commandIndex]=cmd.displayName
  }
  if(!types.length&&!constants.length&&!Object.keys(commands).length)continue
  index[id.toLowerCase()]={types:types.map(t=>({name:t.name,members:(units.find(u=>u.name===t.name)?.properties??t.members??[]).map(m=>m.name)})),constants:constants.map(c=>c.name.replace(/^#/,'')),commands}
}
// Binary .e references count hidden entries. Never derive their positions from
// the filtered designer/completion catalogs when original tables are available.
for (const group of ['易语言的功能库','易语言的界面库','支持库源码']) {
  const root='易语言的支持库源码/'+group
  if(!existsSync(root))throw Error('缺少原始接口目录，已保留现有二进制导入索引。请提供 '+root)
  for(const id of readdirSync(root)){
    const path=root+'/'+id+'/'+id+'_'
    if(excludedLibraries.has(id)||id==='krnln'||!existsSync(path+'cmd_typedef.h'))continue
    const dt=read(path+'dtType.cpp'), constants=read(path+'const.cpp')
    const table=tables([dt,constants].join('\n'))
    const rows=table('g_DataType_'+id+'_global_var',/g_DataType_\w+_count\s*=\s*0;/.test(dt)?'0':undefined)
    const types=rows.map(row=>{
      const unit=row[5].includes('LDT_WIN_UNIT')
      const members=table(row[unit?10:13]).map(m=>string(m[unit?0:2]))
      return {name:string(row[0]),members}
    })
    const names=table('g_ConstInfo_'+id+'_global_var',/g_ConstInfo_\w+_count\s*=\s*0;/.test(constants)?'0':undefined)
      .map(c=>string(c[0]).replace(/^#/,''))
    const commands={}
    for(const [,line] of read(path+'cmd_typedef.h').matchAll(/^\s*_MAKE\((.*)\)\\?\s*$/gm)){
      const row=fields(line,13)
      commands[Number(row[0])]=string(row[1])
    }
    index[id.toLowerCase()]={types,constants:names,commands}
  }
}
writeFileSync('src/main/eproject/libraryIndex.json',JSON.stringify(index,null,1)+'\n')
