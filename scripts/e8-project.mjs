import { readFileSync,writeFileSync,readdirSync,copyFileSync,mkdtempSync } from 'node:fs'
import { join,dirname,resolve,relative,isAbsolute } from 'node:path'

function readLegacy(path){
  return new TextDecoder('gbk').decode(readFileSync(path)).replace(/\r+\n/g,'\n')
}

export function readE8(path,root){
  const sources=[],constants=[]
  let section=''
  for(const raw of readLegacy(path).split('\n')){
    const line=raw.trim()
    if(!line||line.startsWith(';'))continue
    if(line.startsWith('[')){section=line.toLowerCase();continue}
    const pos=line.indexOf('=')
    if(pos<1)throw Error('无效 E8 配置行 '+line)
    const key=line.slice(0,pos).trim(),value=line.slice(pos+1).trim()
    if(section==='[settings]'&&key.toLowerCase()==='source'){
      const file=resolve(dirname(path),value.replace(/^"(.+)"$/,'$1'))
      const rel=relative(root,file)
      if(rel.startsWith('..')||isAbsolute(rel)||!/[.](e|txt)$/i.test(file))throw Error('E8 源文件必须为样例目录内的 .e 或 .txt')
      sources.push(file)
    }
    if(section==='[user_consts]'){
      const literal=value.replace(/^true$/i,'真').replace(/^false$/i,'假')
        .replace(/^\[(\d{4})\/(\d{1,2})\/(\d{1,2})\]$/,'[$1年$2月$3日]')
      constants.push('.常量 '+key+', '+literal)
    }
  }
  if(!sources.length||!/[.]e$/i.test(sources[0]))throw Error('E8 缺少主工程')
  return {sources,constants}
}

// Compile each configuration once, even when its input spans several .e files.
// The input projects remain untouched for standalone diagnostics.
export function buildE8(path,root,out,files,buildNativeProject,emit){
  const {sources,constants}=readE8(path,root)
  const ids=sources.filter(s=>/[.]e$/i.test(s)).map(s=>files.indexOf(s))
  if(ids.includes(-1))throw Error('E8 引用了未导入的工程')
  const projectDir=mkdtempSync(join(out,'e8-'))
  const sourceDir=join(out,String(ids[0]))
  for(const f of readdirSync(sourceDir))if(/\.(epp|eyc|egv|edt|ell|ecs|efw|erc|ers)$/i.test(f))
    copyFileSync(join(sourceDir,f),join(projectDir,f))
  const project=join(projectDir,readdirSync(projectDir).find(f=>f.endsWith('.epp')))
  const entries=[]
  function add(ext,text){
    const name='E8_'+entries.length+'.'+ext
    writeFileSync(join(projectDir,name),text)
    entries.push('File='+ext.toUpperCase()+'|'+name+'|1')
  }
  function assembly(text){
    // E8 inputs share project visibility while leaving external exports unchanged.
    add('eyc',text.replace(/^([.]子程序\s+[^,\r\n]+)(?:,([^,\r\n]*))?\s*$/gm,
      (_,name,type)=>name+', '+(type??'')+', 工程内'))
  }
  for(const source of sources.slice(1)){
    if(source.toLowerCase().endsWith('.txt')){
      const lines=readLegacy(source).split('\n')
      const index=lines.findIndex(l=>l.startsWith('.程序集 '))
      if(index<0)throw Error('文本源缺少程序集')
      for(const line of lines.slice(0,index)){
        if(/^\.(长文本常量|常量)\s/.test(line))constants.push(line)
        else if(line.trim()&&!line.startsWith('.版本'))throw Error('未支持的文本源声明 '+line)
      }
      assembly('.版本 2\n'+lines.slice(index).join('\n'))
    }else{
      const dir=join(out,String(files.indexOf(source)))
      for(const file of readdirSync(dir)){
        if(file.endsWith('.efw'))throw Error('附加工程含窗体，尚需合并窗体引用')
        if(!/\.(eyc|ecs|egv|edt|ell)$/.test(file))continue
        const text=readFileSync(join(dir,file),'utf8')
        if(file.endsWith('.eyc'))assembly(text)
        else add(file.slice(-3),text)
      }
    }
  }
  if(constants.length)add('ecs','.版本 2\n'+constants.join('\n'))
  writeFileSync(project,'\n'+entries.join('\n')+'\n',{flag:'a'})
  const result=buildNativeProject({projectDir,checkOnly:!emit})
  if(!result.success)throw Error(result.error)
  return {ids,exe:emit?relative(out,result.outputFile):undefined}
}
