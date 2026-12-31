import AdmZip from 'adm-zip'
import {readFileSync,mkdirSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const zip=new AdmZip()
const add=(file,name=file)=>zip.addFile(name,readFileSync(join(root,file)))
for(const file of ['ycide-mcp.cjs','compiler.cjs','catalog.json'])add('out/mcp/'+file)
for(const dir of ['resources/native/','resources/native/x86/']){
  for(const file of readdirSync(join(root,dir))){
    if(/^yc-[\w-]+\.dll$/i.test(file)||file==='yc-core-host.exe')add(dir+file)
  }
}
add('LICENSE')
add('docs/MCP-Standalone.md','README.md')
mkdirSync(join(root,'outputs'),{recursive:true})
zip.writeZip(join(root,'outputs','ycIDE-MCP-Windows.zip'))
