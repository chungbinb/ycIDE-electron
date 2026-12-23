// Developer installation. Never add licensed controls or example databases to Git.
import { execFileSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const here=dirname(fileURLToPath(import.meta.url))
const out=process.env.YCIDE_COM_HOME||resolve(here,'../../.ycide-com')
if(!process.argv[2])throw Error('请指定易语言安装目录')
const root=resolve(process.argv[2],'samples/行业控件')
const installed=existsSync(join(out,'installed.json'))?JSON.parse(readFileSync(join(out,'installed.json'),'utf8')):{}
function install(id,dir,entries,assets) {
  const target=join(out,id)
  const args=entries.flat().map(f=>join(dir,f))
  execFileSync(process.execPath,[join(here,'convert-com.mjs'),target,...args],{stdio:'inherit',windowsHide:true})
  const manifest=join(target,'com-package.json')
  const pkg=JSON.parse(readFileSync(manifest,'utf8'))
  pkg.examples=[]
  for(const entry of readdirSync(dir,{recursive:true,withFileTypes:true})){
    if(!entry.isFile())continue
    const full=join(entry.parentPath,entry.name)
    if(assets && /\.e$/i.test(entry.name))pkg.examples.push(basename(entry.name).slice(0,-2))
    const rel=full.slice(dir.length+1)
    if(!assets || !assets.test(rel.replaceAll('\\','/')))continue
    const dst=join(target,'examples',rel)
    mkdirSync(dirname(dst),{recursive:true})
    if(/\.grf$/i.test(full)){
      // The templates are ANSI. Replace ASCII path fragments only in the installed copies.
      const text=readFileSync(full,'latin1')
      writeFileSync(dst,text.replace(/(Data Source=)(?:\.\.\\\\){1,2}(?=Data\\\\Northwind\.mdb)/gi,'$1.\\\\'),'latin1')
    }else copyFileSync(full,dst)
  }
  writeFileSync(manifest,JSON.stringify(pkg))
  for(const [,npk] of entries)installed[basename(npk).toLowerCase()]=id
  console.log(id,pkg.examples.length)
}
if(process.argv.includes('--communications')){
  const base=resolve(process.argv[2],'samples/硬件控制/通讯类')
  for(const [folder,name] of [
    ['创天短信猫','TransoftSMSControl30'],
    ['华腾通宇','alasunsmscon'],
    ['威尔西短信猫','SMSOCX308'],
    ['方寸异步型','fcwwwsms']
  ]){
    const dir=join(base,folder)
    const ocx=readdirSync(dir).find(n=>n.toLowerCase()===name.toLowerCase()+'.ocx')
    if(!ocx)throw Error('未找到配套控件 '+name)
    install(name.toLowerCase(),dir,[[ocx,name+'.npk']],null)
  }
}else{
  execFileSync(process.execPath,[join(here,'convert-com.mjs'),join(out,'ycjet'),'--jet'],{stdio:'inherit',windowsHide:true})
  installed['ycjet.npk']='ycjet'
  const wmp=join(process.env.SystemRoot,'SysWOW64','wmp.dll')
  const descriptor=resolve(process.argv[2],'lib/wmp9.npk')
  if(existsSync(wmp)&&existsSync(descriptor)){
    execFileSync(process.execPath,[join(here,'convert-com.mjs'),join(out,'wmp9'),wmp,descriptor],{stdio:'inherit',windowsHide:true})
    installed['wmp9.npk']='wmp9'
  }
  install('didagrid',join(root,'滴答表格'),[['DiDaGrid/DiDaGrid.ocx','DiDaGrid/DiDaGrid.npk']],/^(?:List\.txt|Northwind\.mdb|注册码申请表\.doc)$/i)
  install('gridreport',join(root,'Grid++report报表控件'),['gregn45','grdes45'].map(f=>[f+'.dll','例程/NPK/'+f+'.npk']),/^(?:Data|Reports)\/.*\.(?:txt|mdb|bmp|jpg|ico|grf)$/i)
}
writeFileSync(join(out,'installed.json'),JSON.stringify(installed))
