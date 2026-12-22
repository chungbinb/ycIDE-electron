import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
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
writeFileSync('src/main/eproject/libraryIndex.json',JSON.stringify(index,null,1)+'\n')
