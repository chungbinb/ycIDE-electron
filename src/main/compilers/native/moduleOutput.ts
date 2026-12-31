import { withIndex, type ModuleArch } from '../../ycIndex'
import { writeBundle } from '../../ycBundle'
import { inspectModule, MAX_MODULE_BYTES } from '../../modules'
import { NativeDiagnosticError } from './diagnostic'
import { lowerSources } from './frontend'
import { parseSourceVersion } from '../../../shared/languageVersion'
import type { ModuleInfo } from '../../../shared/modules'

export function buildSourceModule(sources: ReadonlyMap<string,string>, format: 'ycm'|'yec'='ycm',
  metadata?: ModuleInfo['metadata'], arch='x64') {
  const routines: string[] = []
  let language: 2|3|undefined
  for (const [file, text] of sources) {
    if (!/\.eyc$/i.test(file)) continue
    const version = parseSourceVersion(text)
    if (!version.version || version.diagnostics.length) throw Error(file+'：'+version.diagnostics[0].message)
    const chunks = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/^(?=\.子程序\s)/m)
    const header = chunks.shift() ?? ''
    for (const chunk of chunks) {
      const [name, , visibility] = chunk.split('\n',1)[0].slice(4).split(/[,，]/).map(value=>value.trim())
      if (visibility !== '公开' || name === '_启动子程序') continue
      if (/^\.程序集\s+[^,\n]+,\s*[^,\s]/m.test(header)) throw Error(file+'：只能导出普通程序集的公开子程序')
      if (language && language!==version.version) throw Error('同一模块的公开子程序请使用相同语言版本')
      language=version.version
      routines.push(chunk.trim())
    }
  }
  if (!routines.length) throw Error('导出模块需要至少一个公开子程序，请在子程序表中勾选“公开”')
  const body = routines.join('\n\n')+'\n'
  if(format==='yec'){
    const key='模块导出.eyc'
    const files=new Map([[key,'.版本 '+language+'\n.程序集 模块导出\n'+body]])
    return buildModuleBundle(files,new Map(),new Set([key]),format,metadata??
      {name:'模块导出',author:'',description:'',version:'1.0.0'},arch,[])
  }
  const header = metadata || language===3
    ? '.模块版本 2\n.版本 '+language+'\n.模块信息 '+JSON.stringify(metadata??{})
    : '.模块版本 1'
  const validate = (content:string) => lowerSources([['模块导出.eyc','.版本 '+language+'\n.程序集 模块导出\n'+content]],
    false,undefined,undefined,false,false,undefined,false,undefined,{pointerSize:arch==='x86'?4:8})
  validate(body)
  const image = Buffer.from(header+'\n'+body)
  if (image.length > MAX_MODULE_BYTES) throw Error('导出的模块不能超过 32 MB')
  const {info} = inspectModule('输出.'+format,image)
  return {image,count:info.symbols.length}
}

export function buildModuleBundle(sources: Map<string,string>,resources: Map<string,Buffer>,own:Set<string>,
  format:'ycm'|'yec',metadata:NonNullable<ModuleInfo['metadata']>,arch:string,refs:string[]) {
  const validate=(files:Map<string,string>,target=arch)=>lowerSources(files,false,undefined,resources,false,false,undefined,false,undefined,
    {pointerSize:target==='x86'?4:8})
  for(const [file,text] of sources) {
    if (/^\.子程序\s+_启动子程序(?:[,，\s]|$)/m.test(text)) throw Error(file+'：请将启动入口移到模块测试.eyc')
  }
  validate(sources)
  const image=writeBundle(sources,resources,own,format,metadata,refs.map(ref=>ref.split('/').pop()!))
  const {info,bundle}=inspectModule('输出.'+format,image)
  if(!bundle)throw Error('模块封装失败')
  if(format==='ycm')return {image,count:info.symbols.length}
  const decoded=new Map(Object.entries(bundle.files).filter(([name])=>!name.endsWith('.bin')))
  validate(decoded)
  const architectures:ModuleArch[]=[]
  const limits:string[]=[]
  for(const target of ['x86','x64'] as const){
    if(target!==arch){
      try { validate(sources,target); validate(decoded,target) }
      catch(error) {
        if(!(error instanceof NativeDiagnosticError)) throw error
        limits.push(target+' 校验未通过：'+error.message)
        continue
      }
    }
    architectures.push(target)
  }
  const indexed=withIndex(image,info,architectures)
  if(indexed.length>MAX_MODULE_BYTES)throw Error('导出的模块不能超过 32 MB')
  return {image:indexed,count:info.symbols.length,architectures,limits}
}
