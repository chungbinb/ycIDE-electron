import type { DesignForm, LibWindowUnit } from '../../components/Editor/VisualDesigner'
import { findWindowControlUnit } from '../../../../shared/plugin/windowControls'
import { eventPrefix, type RenameFile } from './projectRename'
import { codeNames, indexDocument } from './symbolIndex'

export interface RemovalHit {
  file: string
  line: number
  kind: '绑定事件' | '可能的事件' | '组件引用' | '可能的引用'
  text: string
}

const base = (name:string) => name.replace(/^.*[\\/]/, '').toLowerCase()
const linked = (form: DesignForm) => base(form.sourceFile || form.name+'.eyc')

// 复用 A4 的绑定规则和词法索引。只报告风险，保留 .eyc，尤其不自动清理用户编写的事件体。
export function inspectControlRemoval(form: DesignForm, ids: string[], files: RenameFile[], units: LibWindowUnit[]) {
  const targets = new Set(ids)
  const controls = form.controls.filter(c=>targets.has(c.id))
  if (!controls.length || controls.length !== targets.size) throw Error('选中的组件已经变化，请重新选择')
  const names = new Set(controls.map(c=>c.name))
  const bindings = controls.map(c=>({prefix:eventPrefix(c.name),unit:findWindowControlUnit(units,c)}))
  const otherForms = files.flatMap(f=>f.tab.formData && f.tab.formData.name!==form.name ? [f.tab.formData] : [])
  const events: RemovalHit[] = []
  const references: RemovalHit[] = []
  const warnings: string[] = []
  if (bindings.some(b=>!b.unit)) warnings.push('部分组件没有事件定义，已按名称前缀检查。')
  if (!files.some(f=>base(f.name)===linked(form))) warnings.push('未找到关联的 '+linked(form)+'，请手动核对事件。')
  for (const file of files) {
    if (file.tab.formData || file.tab.language==='efw') continue
    const local = base(file.name)===linked(form)
    const lines = file.tab.value.split('\n')
    const index = indexDocument(lines)
    for (const d of index.declarations) {
      if (d.kind!=='子程序') continue
      const match = bindings.find(b=>d.name.startsWith(b.prefix) && (!b.unit || b.unit.events.some(e=>d.name===b.prefix+e.name)))
      if (!match) continue
      if (!local && otherForms.some(f=>linked(f)===base(file.name) && f.controls.some(c=>eventPrefix(c.name)===match.prefix))) continue
      events.push({file:file.name,line:d.line+1,kind:local && match.unit ? '绑定事件' : '可能的事件',text:d.name})
    }
    lines.forEach((text,line)=>{
      for (const hit of codeNames(text,line,true)) {
        if (!names.has(hit.name)) continue
        const prefix = text.slice(0,hit.start)
        if (/#\s*$/.test(prefix)) continue
        const qualified = /[.。．]\s*$/.test(prefix)
        const owner = /([\p{L}_][\p{L}\p{N}_]*)\s*[.。．]\s*$/u.exec(prefix)?.[1]
        if (qualified ? owner!==form.name : index.resolve(hit.name,line).length) continue
        const same = otherForms.filter(f=>f.controls.some(c=>c.name===hit.name))
        if (!qualified && !local && same.some(f=>linked(f)===base(file.name))) continue
        const ambiguous = qualified ? index.resolve(form.name,line).length : !local && same.length
        references.push({file:file.name,line:line+1,kind:ambiguous ? '可能的引用' : '组件引用',text:text.trim()})
        break
      }
    })
  }
  return {controls,events,references,warnings}
}
