import { indexSourceFiles, sourceModule } from './sourceModule'
import { inspectModule, moduleBytes, modulePath } from './modules'

interface Entry {
  path: string
  alias: string
  name: string
  internal: string
  native?: ReturnType<typeof sourceModule>
  body?: string
}

// 跳过文本、注释和对象方法。只有直接调用或明确写出的模块前缀可以引入依赖。
const calls = /“[^”\n]*”|"[^"\n]*"|'[^\n]*|(?<![.\p{L}\d_。．])(?:([\p{L}_][\p{L}\d_]*)[.。．])?([\p{L}_][\p{L}\d_]*)(?=\s*[(（])/gu

export function linkModules(root: string, refs: string[], sources: Map<string, string>, resources=new Map<string,Buffer>(), legacyFiles=new Set<string>(),arch?:string): void {
  const modules=new Set<ReturnType<typeof sourceModule>>()
  const exported=new Map<string,Set<ReturnType<typeof sourceModule>>>()
  const languages = new Map<string,number>()
  const available = new Map<string, Entry[]>()
  const seen = new Set<string>()
  for (const path of refs) {
    if (seen.has(path.toLowerCase())) throw Error('重复引用模块 ' + path)
    seen.add(path.toLowerCase())
    try {
      const { info, bodies, source, bundle } = inspectModule(path, moduleBytes(modulePath(root, path)))
      if(arch && info.architectures && !info.architectures.some(a=>a===arch)) throw Error('模块仅支持 '+info.architectures.join('/')+'，当前目标为 '+arch)
      languages.set(path,info.language ?? 2)
      const native=bundle?indexSourceFiles(bundle.files,bundle.classes,'_ycModule'+seen.size+'_',new Map(),false,true):source?sourceModule(source,'_ycModule'+seen.size+'_',bodies):undefined
      if(native)modules.add(native)
      const alias = info.name.replace(/-[a-f0-9]{12}$/, '').replace(/ v[\d.]+$/, '')
      for (const item of info.symbols) {
        if(native&&['类','数据类型','常量','资源','全局变量'].includes(item.category)){
          const key=(['类','数据类型'].includes(item.category)?'type:':item.category==='全局变量'?'var:':'#')+item.name
          if(!exported.has(key))exported.set(key,new Set())
          exported.get(key)!.add(native)
        }
        if (!['子程序', 'DLL命令'].includes(item.category)) continue
        const entries = available.get(item.name) ?? []
        entries.push({ path, alias, native, name: item.name, body: bodies.get(item.name),
          internal: '_ycModule' + seen.size + '_' + item.name })
        available.set(item.name, entries)
      }
    } catch (err) { throw Error('模块 ' + path + ' 加载失败，' + String(err)) }
  }
  const locals = new Set([...sources.values()].flatMap(s => Array.from(s.matchAll(/^\s*\.子程序\s+([^,\s]+)/gm), m => m[1])))
  if(modules.size){
    const localNames=new Set<string>()
    for(const text of sources.values())for(const m of text.matchAll(/^\.(常量|长文本常量|数据类型|程序集|全局变量|DLL命令)\s+([^,\s]+)/gm)){
      if(m[1]==='DLL命令')locals.add(m[2])
      else localNames.add((m[1].endsWith('常量')?'#':m[1]==='全局变量'?'var:':'type:')+m[2])
    }
    function use(kind:string,name:string){
      const candidates=exported.get(kind+name)
      if(!candidates||localNames.has(kind+name)||kind==='#'&&resources.has(name))return
      if(candidates.size>1)throw Error('引用模块存在同名声明「'+name+'」')
      for(const candidate of candidates)candidate.select(name)
    }
    for(const [file,text] of sources){
      if(!/\.(eyc|ecc|edt|egv|ell)$/i.test(file))continue
      const shadowed=new Set<string>()
      for(const line of text.split(/\r?\n/)){
        const decl=/^\.(参数|局部变量|程序集变量|全局变量|子程序|DLL命令|成员)\s+([^,\s]+)\s*,\s*([^,\s]*)/.exec(line)
        if(line.startsWith('.子程序 '))shadowed.clear()
        if(decl){
          if(decl[1]==='参数'||decl[1]==='局部变量')shadowed.add(decl[2])
          use('type:',decl[3])
          continue
        }
        if(!file.endsWith('.eyc'))continue
        const code=line.replace(/“[^”\n]*”|"[^"\n]*"|'[^\n]*/g,'')
        for(const m of code.matchAll(/([#.。．]?)([\p{L}_][\p{L}\d_]*)/gu)){
          if(m[1]==='#')use('#',m[2])
          else if(m[1]){
            if(/^\s*[(（]/.test(code.slice(m.index!+m[0].length)))
              for(const module of modules)module.useMethod(m[2])
          }else if(!shadowed.has(m[2]))use('var:',m[2])
        }
      }
    }
  }
  const selected = new Map<string, string[]>()
  const queue = new Set<Entry>()
  function rewrite(text: string, origin?: string): string {
    return text.replace(calls, (raw, alias: string | undefined, name: string | undefined) => {
      if (!name || !available.has(name)) return raw
      const candidates = available.get(name)!
      const scoped = candidates.filter(e => alias ? e.alias === alias : e.path === origin)
      if (alias && !scoped.length) return raw
      if (!alias && !scoped.length && locals.has(name)) return raw
      const matches = scoped.length ? scoped : candidates
      if (matches.length > 1) throw Error('模块命令重名「' + name + '」，请用模块名限定或移除重复引用。' + matches.map(x => x.path).join('、'))
      const entry = matches[0]
      if (locals.has(entry.internal)) throw Error('工程使用了保留的模块名称 ' + entry.internal)
      if(entry.native?.has(name))return entry.native.select(name)
      if (!entry.body) throw Error(entry.path + ' 的「' + name + '」仅可浏览，尚无 Windows x64 实现')
      queue.add(entry)
      return entry.internal
    })
  }
  for (const [file, source] of sources) sources.set(file, rewrite(source))
  for (const entry of queue) {
    const list = selected.get(entry.path) ?? []
    const body = entry.body!.replace(/^\.子程序\s+[^,，\s]+/, '.子程序 ' + entry.internal)
    list.push(rewrite(body, entry.path))
    selected.set(entry.path, list)
  }
  for(const module of modules)module.emit(sources,resources,legacyFiles)
  for (const [path, bodies] of selected) {
    const file = path + '.eyc'
    if (sources.has(file)) throw Error('模块和源码路径冲突 ' + file)
    sources.set(file, ['.版本 '+languages.get(path), '.程序集 引用模块' + sources.size, ...bodies].join('\n'))
  }
}
