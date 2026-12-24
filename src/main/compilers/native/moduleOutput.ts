import { inspectModule, MAX_MODULE_BYTES } from '../../modules'
import { lowerSources } from './frontend'

// YCM v1 is linked into the referencing project. Re-check the extracted
// declarations alone so private functions, form controls and globals cannot
// silently become unresolved dependencies in the consumer.
export function buildSourceModule(sources: ReadonlyMap<string,string>) {
  const routines: string[] = []
  for (const [file, text] of sources) {
    if (!/\.eyc$/i.test(file)) continue
    const chunks = text.replace(/\r\n?/g,'\n').split(/^(?=\.子程序\s)/m)
    const header = chunks.shift() ?? ''
    for (const chunk of chunks) {
      const [name, , visibility] = chunk.split('\n',1)[0].slice(4).split(/[,，]/).map(value=>value.trim())
      if (visibility !== '公开' || name === '_启动子程序') continue
      if (/^\.版本\s+(?!2\b)/m.test(header) || /^\.程序集\s+[^,\n]+,\s*[^,\s]/m.test(header)) {
        throw Error(file+'：.ycm 仅支持版本 2 普通程序集的公开子程序')
      }
      routines.push(chunk.trim())
    }
  }
  if (!routines.length) throw Error('导出 .ycm 需要至少一个公开子程序，请在子程序表中勾选“公开”')
  const body = routines.join('\n\n')+'\n'
  const image = Buffer.from('.模块版本 1\n'+body)
  if (image.length > MAX_MODULE_BYTES) throw Error('导出的 .ycm 模块不能超过 32 MB')
  const {info} = inspectModule('输出.ycm',image)
  lowerSources([['模块导出.eyc','.版本 2\n.程序集 模块导出\n'+body]],false)
  return {image,count:info.symbols.length}
}
