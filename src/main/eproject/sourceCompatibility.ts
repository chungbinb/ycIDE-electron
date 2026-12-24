import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import ogre from '../../../plugins/ycide.modules/ogre.json'
import eskin from '../../../plugins/ycide.modules/eskin.json'
import { parseNativeProjectSnapshot } from './sections'

// Recipes contain no third-party source or executable code. Resolve only the
// companion sources installed with the project and verified by the recipe.
type Recipe = {
  name:string
  entries: Record<string,{sources:string[];skins:string[];projectHash?:string}>
  sha256:Record<string,string>
}
const recipes:Recipe[] = [eskin,ogre]
export function sourceCompatibility(file: string) {
  const full = resolve(file).replace(/\\/g,'/')
  for (const recipe of recipes) {
    for (const [name, entry] of Object.entries(recipe.entries)) {
      if (!full.toLowerCase().endsWith('/'+name.toLowerCase())) continue
      if(entry.projectHash && (!existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex')!==entry.projectHash))return
      const root = full.slice(0,-name.length)
      const sources = []
      for (const relative of entry.sources) {
        const path = join(root,relative)
        if (!existsSync(path) || !lstatSync(path).isFile()) return
        const bytes = readFileSync(path)
        if (createHash('sha256').update(bytes).digest('hex') !== recipe.sha256[relative as keyof typeof recipe.sha256]) return
        sources.push({name:basename(path), snapshot:parseNativeProjectSnapshot(bytes)})
      }
      return { classBundle:recipe===ogre, runtimeDir:recipe===ogre?resolve(root,'../lib/OgreDll'):undefined, moduleSource:{...sources[0],additional:sources.slice(1)}, assets:recipe===ogre?ogre.assets:entry.skins, marker:{module:recipe.name,entry:name} }
    }
  }
}

export function copyCompatibilityAssets(from:string, to:string, assets:readonly string[]) {
  for(const asset of assets){
    const parts=asset.split('/')
    const file=parts.pop()!
    let source=from, target=to
    for(const part of parts){
      source=join(source,part)
      target=join(target,part)
      if(!existsSync(source)||!lstatSync(source).isDirectory())throw Error('找不到模块资源目录 '+source)
      if(!existsSync(target))mkdirSync(target)
      if(!lstatSync(target).isDirectory())throw Error('模块资源输出目录无效 '+target)
    }
    const src=join(source,file), dest=join(target,file)
    if(!lstatSync(src).isFile())throw Error('模块资源文件无效 '+src)
    if(!existsSync(dest))copyFileSync(src,dest,constants.COPYFILE_EXCL)
  }
}

// Plain XML settings used by the legacy Scintilla example are not embedded
// resources. Preserve any configuration already saved by the running program.
export function editorSettingsAssets(from:string,sources:Iterable<string>){
  const files=[...sources]
  if(!files.some(s=>/^\.支持库\s+codestyleedit\s*$/im.test(s)))return []
  return ['config.xml','langs.xml','stylers.xml'].filter(file=>
    files.some(s=>s.includes('“'+file+'”')||s.includes('"'+file+'"')) &&
    existsSync(join(from,file)) && lstatSync(join(from,file)).isFile())
}

export function copyEditorSettings(from:string,to:string,sources:Iterable<string>){
  copyCompatibilityAssets(from,to,editorSettingsAssets(from,sources))
}

export function copyOgreRuntime(from:string,to:string){
  const files=Object.entries(ogre.x86)
  for(const [name,digest] of files){
    const src=join(from,name)
    if(!existsSync(src)||!lstatSync(src).isFile()||createHash('sha256').update(readFileSync(src)).digest('hex')!==digest)
      throw Error('Ogre x86 依赖缺失或版本不匹配 '+name)
  }
  if(!existsSync(to))mkdirSync(to)
  if(!lstatSync(to).isDirectory())throw Error('Ogre 输出目录无效')
  copyCompatibilityAssets(from,to,Object.keys(ogre.x86))
}

export function stageCompatibilityAssets(projectDir:string, outputDir:string | undefined, enabled?:boolean,arch?:string,singleFile=false) {
  const marker=join(projectDir,'.yc-source-module.json')
  if(!existsSync(marker))return
  if(enabled===false)throw Error('此工程依赖第三方源码模块，请启用模块引用表插件')
  const {module,entry}=JSON.parse(readFileSync(marker,'utf8'))
  const recipe=recipes.find(r=>r.name===module)
  if(!recipe || typeof entry!=='string'||!Object.prototype.hasOwnProperty.call(recipe.entries,entry))throw Error('未知的第三方源码模块')
  if(singleFile && (recipe===ogre || recipe.entries[entry].skins.length))
    throw Error('静态编译无法合并 '+module+' 的外部运行文件，请使用普通编译')
  if(!outputDir)return
  if(recipe===ogre){
    // The sample ships a hardware selection for a specific Intel 82845G.
    // Let OGRE choose the current device on first run and preserve later user choices.
    const config=join(outputDir,'ogre.cfg')
    if(!existsSync(config)){
      const source=join(projectDir,'ogre.cfg')
      if(!lstatSync(source).isFile())throw Error('Ogre 配置文件无效')
      const settings=readFileSync(source,'latin1').replace(/^Rendering Device[ \t]+Intel\(R\) 82845G[^\n]*\n/m,'')
      writeFileSync(config,settings,{encoding:'latin1',flag:'wx'})
    }
    copyCompatibilityAssets(projectDir,outputDir,ogre.assets.filter(file=>file!=='ogre.cfg'))
    if(arch==='x86')copyOgreRuntime(join(projectDir,'.yc-ogre-x86'),outputDir)
    else return '原版 Ogre5eDll.dll 仅支持 x86。运行此工程请选择 Windows x86，或提供兼容的 x64 引擎。'
  }else copyCompatibilityAssets(projectDir,outputDir,recipe.entries[entry].skins)
}
