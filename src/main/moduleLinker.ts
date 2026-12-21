import { inspectModule, moduleBytes, modulePath } from './modules'

interface Entry {
  path: string
  alias: string
  name: string
  internal: string
  body?: string
}

// 跳过文本、注释和对象方法。只有直接调用或明确写出的模块前缀可以引入依赖。
const calls = /“[^”\n]*”|"[^"\n]*"|'[^\n]*|(?<![.\p{L}\d_。．])(?:([\p{L}_][\p{L}\d_]*)[.。．])?([\p{L}_][\p{L}\d_]*)(?=\s*[(（])/gu

export function linkModules(root: string, refs: string[], sources: Map<string, string>): void {
  const available = new Map<string, Entry[]>()
  const seen = new Set<string>()
  for (const path of refs) {
    if (seen.has(path.toLowerCase())) throw Error('重复引用模块 ' + path)
    seen.add(path.toLowerCase())
    try {
      const { info, bodies } = inspectModule(path, moduleBytes(modulePath(root, path)))
      const alias = info.name.replace(/-[a-f0-9]{12}$/, '').replace(/ v[\d.]+$/, '')
      for (const item of info.symbols) {
        if (!['子程序', 'DLL命令'].includes(item.category)) continue
        const entries = available.get(item.name) ?? []
        entries.push({ path, alias, name: item.name, body: bodies.get(item.name),
          internal: '_ycModule' + seen.size + '_' + item.name })
        available.set(item.name, entries)
      }
    } catch (err) { throw Error('模块 ' + path + ' 加载失败，' + String(err)) }
  }
  const locals = new Set([...sources.values()].flatMap(s => Array.from(s.matchAll(/^\s*\.子程序\s+([^,\s]+)/gm), m => m[1])))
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
      if (!entry.body) throw Error(entry.path + ' 的「' + name + '」仅可浏览，尚无 Windows x64 实现')
      if (locals.has(entry.internal)) throw Error('工程使用了保留的模块名称 ' + entry.internal)
      queue.add(entry)
      return entry.internal
    })
  }
  for (const [file, source] of sources) sources.set(file, rewrite(source))
  for (const entry of queue) {
    const list = selected.get(entry.path) ?? []
    const body = entry.body!.replace(/^\.子程序\s+[^,\s]+/, '.子程序 ' + entry.internal)
    list.push(rewrite(body, entry.path))
    selected.set(entry.path, list)
  }
  for (const [path, bodies] of selected) {
    const file = path + '.eyc'
    if (sources.has(file)) throw Error('模块和源码路径冲突 ' + file)
    sources.set(file, ['.版本 2', '.程序集 引用模块' + sources.size, ...bodies].join('\n'))
  }
}
