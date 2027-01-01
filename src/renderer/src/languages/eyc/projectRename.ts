import type { EditorTab } from '../../components/Editor/Editor'
import type { LibWindowUnit } from '../../components/Editor/VisualDesigner'
import { findWindowControlUnit } from '../../../../shared/plugin/windowControls'
import { codeNames, indexDocument } from './symbolIndex'
import { applyDesign, createFormTab, formSnapshot, type FormDraft } from './formDocument'
import { sourcePathKey } from './projectCallables'

export interface RenameRequest {
  path: string
  name: string
  owner?: string
  assembly?: boolean
  controlId?: string
  initial?: string
  formSource?: string
}
export type RenameFile = { name: string; writable: boolean; tab: EditorTab }
export type RenameChange = { draft?: FormDraft; before: EditorTab; after: EditorTab; file: string; rows: {line: number; before: string; after: string}[] }
export type RenameBatch = { kind: 'batch'; changes: RenameChange[] }
const key = (s: string) => sourcePathKey(s)
const label = (s: string) => key(s).split(/[\\/]/).pop()?.toLowerCase()
export const eventPrefix = (name: string) => '_' + name.replace(/^_+/, '') + '_'
const dynamicCalls = new Set(['执行子程序','调用子程序','按名调用','查找组件','取组件','取子程序地址'])
const identifier = /^[\p{L}_][\p{L}\p{N}_]*$/u

// 索引只针对预览时捕获的不可变快照。所有检查通过之前不改变任何标签页。
export function prepareRename(files: RenameFile[], request: RenameRequest, units: LibWindowUnit[], reserved: Set<string>) {
  const { name, owner, controlId } = request
  const origin = files.find(f => key(f.tab.filePath!) === key(request.path))
  if (!origin) throw Error('当前文件不在工程清单中')
  const draft = origin.tab.formDraft
  if (request.formSource !== undefined && (draft?.kind !== 'rename' || draft.text !== request.formSource ||
      draft.name !== name || draft.id !== controlId)) throw Error('窗口草稿已变化，请重新预览')
  const pending = files.find(f=>f.tab.formDraft && (f!==origin || request.formSource===undefined))
  if (pending) throw Error(pending.name+' 尚有待处理的窗口源码，请先修复或确认')
  const forms = files.filter(f=>f.tab.formData)
  const sources = files.filter(f=>!f.tab.formData).map(f=>{
    const lines = f.tab.value.split('\n')
    const index = indexDocument(lines)
    return { ...f, lines, index, byLine: new Map(index.declarations.map(d=>[d.line,d])) }
  })
  const declarations = sources.flatMap(source=>source.index.declarations.map(d=>({ source, d })))
  const subs = declarations.filter(({d})=>d.kind==='子程序')
  const assembly = !!request.assembly
  const definitions = (assembly ? declarations.filter(({d})=>d.kind==='程序集') : subs).filter(({d})=>d.name===name)
  const assemblyOf = ({source,d}:typeof subs[number])=>source.index.declarations
    .filter(item=>item.kind==='程序集' && item.line<d.line).pop()?.name
  const subAssembly = definitions.length===1 ? assemblyOf(definitions[0]) : undefined
  const linked = (f: RenameFile) => label(f.tab.formData!.sourceFile || f.name.replace(/\.efw$/i,'.eyc'))
  const holders = forms.filter(f=>f.tab.formData!.controls.some(c=>c.name===name))
  const local = holders.filter(f=>linked(f)===label(origin.name))
  const controls = assembly ? [] : controlId ? holders.filter(f=>f===origin) : owner
    ? holders.filter(f=>f.tab.formData!.name===owner)
    : local.length ? local : holders
  if (!controlId && !owner && definitions.length && holders.length) throw Error('组件和子程序同名，无法唯一确定目标')
  const formFile = controls.length === 1 ? controls[0] : undefined
  const form = formFile?.tab.formData
  const matches = form?.controls.filter(c=>c.name===name && (!controlId || c.id===controlId)) ?? []
  const control = matches[0]
  const eventNames = new Set<string>()
  const bindings = new Map<string,string | undefined>()
  const isHandler = (candidate: string) => forms.some(f=>{
    const data = f.tab.formData!
    if (candidate.startsWith(eventPrefix(data.name))) return true
    return data.controls.some(c=>{
      const prefix = eventPrefix(c.name)
      if (!candidate.startsWith(prefix)) return false
      const unit = findWindowControlUnit(units,c)
      return !unit || unit.events.some(e=>candidate===prefix+e.name)
    })
  })
  if (assembly) {
    if (definitions.length!==1 || definitions[0].source.tab.id!==origin.tab.id || !/\.eyc$/i.test(origin.name) ||
        forms.some(f=>f.tab.formData!.name===name)) throw Error('仅支持唯一的普通程序集名称')
  } else if (form && formFile && control && matches.length===1) {
    if (form.controls.filter(c=>c.name===name).length!==1 || definitions.length) throw Error('组件名称存在歧义')
    const unit = findWindowControlUnit(units,control)
    if (!unit) throw Error('无法确认组件的事件定义，请检查支持库')
    for (const event of unit.events) eventNames.add(eventPrefix(name)+event.name)
    for (const {source,d} of subs) {
      if (!eventNames.has(d.name)) continue
      if (label(source.name)!==linked(formFile) || subs.filter(s=>s.d.name===d.name).length!==1)
        throw Error('事件绑定存在歧义：'+d.name)
      bindings.set(d.name,assemblyOf({source,d}))
    }
  } else {
    if (controls.length || (owner && owner!==subAssembly) || controlId) throw Error('无法确定唯一组件，请指定窗口')
    if (definitions.length!==1 || /\.ecc$/i.test(definitions[0].source.name))
      throw Error('需要唯一的普通子程序声明，不能修改只读模块或类方法')
    if (name==='_启动子程序' || isHandler(name))
      throw Error('入口或绑定事件不可独立改名，请从组件发起')
  }

  function plan(next: string): RenameChange[] {
    if (!identifier.test(next) || ['真','假','空','_启动子程序',name].includes(next)) throw Error('请输入不同的有效名称')
    const mapping = new Map([[name,next]])
    for (const old of eventNames) {
      const renamed = eventPrefix(next)+old.slice(eventPrefix(name).length)
      if (renamed!==old) mapping.set(old,renamed)
    }
    const taken = new Set(mapping.values())
    for (const candidate of taken) {
      if (reserved.has(candidate) || declarations.some(({d})=>d.name===candidate) ||
          forms.some(f=>f.tab.formData!.name===candidate || f.tab.formData!.controls.some(c=>c.name===candidate)))
        throw Error('名称冲突：'+candidate)
    }
    if (!control && isHandler(next))
      throw Error('新名称可能成为组件事件')
    const changes: RenameChange[] = []
    function add(f: RenameFile, after: EditorTab, rows: RenameChange['rows']) {
      if (!f.writable) throw Error('只读文件不能改名：'+f.name)
      changes.push({before:f.tab.formDraft ? {...f.tab,formDraft:undefined} : f.tab,
        draft:f.tab.formDraft, after, file:f.name, rows})
    }
    if (form && formFile && control) {
      // 草稿可能还包含位置、颜色等修改。以它为底稿，仍用旧名称和原工程校验所有引用。
      const base = draft ? {...formFile.tab,...formSnapshot(createFormTab(formFile.tab.id,draft.text))} : formFile.tab
      const data = base.formData!
      const target = data.controls.find(c=>c.id===control.id) ?? (draft?.kind==='rename' ? data.controls.find(c=>c.name===draft.next) : undefined)
      if (!target || data.controls.some(c=>c!==target && c.name===next)) throw Error('草稿中的组件名称冲突')
      const controls = data.controls.map(c=>c===target ? {...c,name:next} : c)
      const after = applyDesign(base,{...data,controls})
      if (after.formDraft) throw Error(after.formDraft.message)
      add(formFile,{...after,aiModified:undefined,aiDiffBase:undefined},[{line:0,before:name,after:next}])
    }
    for (const source of sources) {
      const {lines,index,tab} = source
      const rows: RenameChange['rows'] = []
      const output = lines.map((text,line)=>{
        if (!text.includes(name) && !text.includes(next) && !/(?:执行子程序|调用子程序|按名调用|查找组件|取组件|取子程序地址)/.test(text) &&
            !(control && (text.includes(eventPrefix(name)) || text.includes(eventPrefix(next))))) return text
        const fail = (reason:string):never=>{throw Error(source.name+' 第 '+(line+1)+' 行：'+reason)}
        const declaration = source.byLine.get(line)
        let after = text
        if (declaration) {
          const replacement = mapping.get(declaration.name)
          if (replacement && declaration.kind===(assembly?'程序集':'子程序') && (!control || eventNames.has(declaration.name)))
            after = text.slice(0,declaration.start)+replacement+text.slice(declaration.end)
        } else {
          const tokens = codeNames(text,line,true)
          for (const hit of tokens) {
            if (!dynamicCalls.has(hit.name)) continue
            const tail = text.slice(hit.end)
            if (!/^\s*[(（]/.test(tail) || /^\s*[(（]\s*[&＆]/.test(tail)) continue
            const arg = /^\s*[(（]\s*(?:“([^”]*)”|"([^"]*)")\s*[,，)）]/.exec(tail)
            if (!arg || mapping.has(arg[1] ?? arg[2]) || taken.has(arg[1] ?? arg[2])) fail('存在动态名称引用，无法保证完整修改')
          }
          for (const hit of tokens.reverse()) {
            const prefix = text.slice(0,hit.start)
            if (/#\s*$/.test(prefix)) continue
            const qualified = /[.。．]\s*$/.test(prefix)
            const qualifier = /([\p{L}_][\p{L}\p{N}_]*)\s*[.。．]\s*$/u.exec(prefix)?.[1]
            if (taken.has(hit.name) && (!qualified || (qualifier && (qualifier===form?.name || qualifier===subAssembly)))) fail('新名称与已有引用冲突')
            const replacement = mapping.get(hit.name)
            if (!replacement) continue
            if (assembly) {
              if (qualified || index.resolve(name,line).some(d=>d.kind!=='程序集')) continue
              if (!/^\s*[.。．]/.test(text.slice(hit.end))) fail('无法确认程序集引用方式')
            } else if (control && hit.name===name) {
              if (qualified) {
                if (qualifier!==form?.name) continue
                if (index.resolve(qualifier!,line).length) fail('窗口名被遮蔽')
              } else {
                if (index.resolve(name,line).length) continue
                if (holders.length>1) {
                  const bound = holders.filter(f=>linked(f)===label(source.name))
                  if (bound.length!==1) fail('组件引用存在歧义')
                  if (bound[0]!==formFile) continue
                }
              }
            } else {
              const assemblyName = control ? bindings.get(hit.name) : subAssembly
              if (qualified && (!assemblyName || qualifier!==assemblyName)) continue
              if (qualified && qualifier && index.resolve(qualifier,line).some(d=>d.kind!=='程序集')) continue
              if (control && !bindings.has(hit.name)) continue
              if (!qualified && index.resolve(hit.name,line).some(d=>d.kind!=='子程序')) continue
              if (!/^\s*[(（]/.test(text.slice(hit.end)) && !/[&＆]\s*$/.test(prefix))
                fail('无法确定子程序引用方式')
            }
            after = after.slice(0,hit.start)+replacement+after.slice(hit.end)
          }
        }
        if (after!==text) rows.push({line:line+1,before:text,after})
        return after
      })
      if (rows.length) add(source,{...tab,value:output.join('\n'),label:assembly && tab.label===name ? next : tab.label},rows)
    }
    if (!changes.length) throw Error('没有可修改的声明')
    return changes
  }
  return { kind: assembly ? '程序集' : control ? '组件及绑定事件' : '子程序', plan }
}

// 在副本上验证并生成所有标签。失败时调用方保留原数组和撤销栈。
export function stageRename(tabs: EditorTab[], changes: RenameChange[], direction: 'apply'|'undo'|'redo') {
  const result = [...tabs]
  const undo = direction==='undo'
  for (const change of changes) {
    const expected = undo ? change.after : change.before
    const target = undo ? change.before : change.after
    const i = result.findIndex(t=>t.id===expected.id)
    if (i<0) {
      if (direction!=='apply') throw Error(change.file+' 已关闭，无法整体恢复')
      result.push(target)
      continue
    }
    const current = result[i]
    if (current.formDraft !== (direction==='apply' ? change.draft : expected.formDraft) ||
        current.value!==expected.value || JSON.stringify(current.formData)!==JSON.stringify(expected.formData))
      throw Error(change.file+' 已变化，请重新预览')
    result[i]={...current,label:target.label,value:target.value,formData:target.formData,formDraft:target.formDraft,aiModified:target.aiModified,aiDiffBase:target.aiDiffBase}
  }
  return result
}

// 发布与恢复均是一次完整快照交换，撤销记录只在成功后移动。
export function publishBatch(tabs: EditorTab[], changes: RenameChange[], direction: 'apply'|'undo'|'redo',
  publish: (tabs: EditorTab[])=>void) {
  const staged = stageRename(tabs,changes,direction)
  try {
    publish(staged)
  } catch (error) {
    publish(tabs)
    throw error
  }
}
