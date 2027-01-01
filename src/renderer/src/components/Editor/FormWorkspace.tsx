import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import MonacoEditor, { type Monaco, type OnMount } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { findNodeAtLocation, findNodeAtOffset, getNodePath, parseTree } from 'jsonc-parser'
import { documentText } from '../../languages/eyc/formDocument'
import { EditorWindow } from './useTabWindows'
import type { EditorTab } from './Editor'
import './FormWorkspace.css'

const modes = [
  {id:'design', name:'设计', icon:'M2 3h14v12H2z M2 6h14 M5 9h4v3H5z'},
  {id:'source', name:'源码', icon:'M6 5 2 9l4 4 M12 5l4 4-4 4 M10.5 3l-3 12'},
  {id:'split', name:'分屏', icon:'M2 3h14v12H2z M9 3v12'},
] as const
export type FormView = typeof modes[number]['id']

interface Props {
  tab: EditorTab
  view: FormView
  canDesign: boolean
  selectedId?: string
  setView: (view: FormView) => void
  select: (index: number) => void
  update: (text: string) => void
  review: () => void
  restore: () => void
  undo: () => void
  redo: () => void
  save: () => void
  theme: string
  options: editor.IStandaloneEditorConstructionOptions
  beforeMount: (monaco: Monaco) => void
  onMount: OnMount
  children: ReactNode
}

function registerFormLanguage(monaco: Monaco) {
  if (monaco.languages.getLanguages().some((lang:{id:string})=>lang.id==='efw')) return
  monaco.languages.register({id:'efw',extensions:['.efw']})
  monaco.languages.setLanguageConfiguration('efw',{
    brackets:[['{','}'],['[',']']],
    autoClosingPairs:[{open:'{',close:'}'},{open:'[',close:']'},{open:'"',close:'"',notIn:['string']}],
  })
  monaco.languages.setMonarchTokensProvider('efw',{tokenizer:{root:[
    [/"(?:[^"\\]|\\.)*"(?=\s*:)/,'identifier'],
    [/"(?:[^"\\]|\\.)*"?/,'string'],
    [/-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/,'number'],
    [/\b(?:true|false|null)\b/,'keyword'],
    [/[{}[\]]/,'@brackets'],
    [/[,:]/,'delimiter'],
  ]}})
}

const clamp = (value: number) => Math.max(27,Math.min(73,Math.round(value)))

export default function FormWorkspace(props: Props) {
  const host = useContext(EditorWindow)
  const {tab,selectedId,canDesign,setView,view,review,restore,update,children} = props
  const {formData:form,formDraft:draft} = tab
  const mode = !form || !canDesign ? 'source' : draft && view==='design' ? 'split' : view
  const split = mode==='split'
  const [ratio,setRatio] = useState(58)
  const [stacked,setStacked] = useState(false)
  const layout = useRef<HTMLDivElement>(null)
  const [mounted,setMounted] = useState<{instance:editor.IStandaloneCodeEditor;monaco:Monaco}>()
  const text = documentText(tab).replace(/^\uFEFF/,'')
  const selected = form?.controls.find(c=>c.id===selectedId)
  const tree = useMemo(()=>!draft && mode!=='design' ? parseTree(text) : undefined,[draft,text,mode])
  const latest = useRef({tree,select:props.select})
  latest.current = {tree,select:props.select}
  const errorOffset = draft ? Math.max(0,draft.offset-Number(draft.text.startsWith('\uFEFF'))) : 0
  const lines = draft && text.slice(0,errorOffset).split('\n')
  const location = lines ? '第 '+lines.length+' 行，第 '+(lines[lines.length-1].length+1)+' 列' : ''
  const issue = draft?.kind==='invalid' || draft?.kind==='blocked'

  useEffect(()=>{
    const node = layout.current
    if (!node) return
    const observer = new node.ownerDocument.defaultView!.ResizeObserver(([entry])=>setStacked(entry.contentRect.width<710))
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])

  const jump = useCallback((offset: number, focus: boolean) => {
    const instance = mounted?.instance
    const model = instance?.getModel()
    if (!instance || !model) return
    const pos = model.getPositionAt(offset)
    instance.revealPositionInCenterIfOutsideViewport(pos,0)
    if (focus) {
      instance.focus()
      instance.setPosition(pos)
    }
  },[mounted])

  useEffect(()=>{
    const model = mounted?.instance.getModel()
    if (!model || !mounted || mode==='design') return
    const {monaco,instance} = mounted
    const start = model.getPositionAt(errorOffset)
    monaco.editor.setModelMarkers(model,'ycide-window',draft ? [{
      severity:issue ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message:draft.message, startLineNumber:start.lineNumber,startColumn:start.column,
      endLineNumber:start.lineNumber,endColumn:start.column+1,
    }] : [])
    if (!tree || !form || !selected) return
    const node = findNodeAtLocation(tree,['controls',form.controls.indexOf(selected),'name'])
    if (!node) return
    const pos = model.getPositionAt(node.offset)
    const marks = instance.createDecorationsCollection([{
      range:new monaco.Range(pos.lineNumber,pos.column,pos.lineNumber,pos.column+node.length),
      options:{inlineClassName:'form-source-selected'}
    }])
    if (!instance.hasTextFocus()) jump(node.offset,false)
    return ()=>marks.clear()
  },[mounted,mode,draft,issue,errorOffset,form,tree,selected,jump])

  const onMount: OnMount = (instance,monaco) => {
    setMounted({instance,monaco})
    props.onMount(instance,monaco)
    instance.onMouseDown(e=>{
      const {tree,select} = latest.current
      const model = instance.getModel()
      if (!tree || !model || !e.target.position) return
      const node = findNodeAtOffset(tree,model.getOffsetAt(e.target.position),true)
      const path = node && getNodePath(node)
      if (path && path[0]==='controls' && typeof path[1]==='number') select(path[1])
      else if (path) select(-1)
    })
    if (mode==='source') instance.focus()
  }
  const resize = (event:React.PointerEvent<HTMLDivElement>)=>{
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const box = layout.current!.getBoundingClientRect()
    setRatio(clamp(100*(stacked ? (event.clientY-box.top)/box.height : (event.clientX-box.left)/box.width)))
  }

  return <div className="form-workspace" data-view={mode}>
    <div className="form-bar">
      <div className="form-modes" role="group" aria-label="窗口视图">
        {modes.map(item=><button type="button" key={item.id} aria-pressed={mode===item.id}
          disabled={item.id!=='source' && (!form || !canDesign || (item.id==='design' && !!draft))}
          onClick={()=>setView(item.id)}>
          <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true"><path d={item.icon}/></svg>{item.name}
        </button>)}
      </div>
      {form && <span className="form-context" title={selected?.name || form.name}>{selected?.name || form.name}</span>}
      {form && <span className="form-count">{form.controls.length} 个组件</span>}
    </div>
    {draft && <div className={'form-notice'+(issue?' invalid':'')} role={issue?'alert':'status'}>
      <button type="button" className="form-location" onClick={()=>jump(errorOffset,true)}>{location}</button>
      <span>{draft.message}{issue && form ? '。画面保留上次有效内容。' : ''}</span>
      {!issue && <button type="button" onClick={review}>{draft.kind==='rename' ? '预览重命名' : '检查删除'}</button>}
      {form && <button type="button" onClick={restore}>恢复上次有效内容</button>}
    </div>}
    <div ref={layout} className={'form-panes'+(stacked ? ' stacked' : '')}>
      {mode!=='source' && <div className="form-design" inert={!!draft} style={split ? {flexBasis:ratio+'%'} : undefined}>
        {children}
      </div>}
      {split && <div className="form-divider" role="separator" tabIndex={0} aria-label="调整分屏比例"
        aria-orientation={stacked?'horizontal':'vertical'} aria-valuenow={ratio} aria-valuemin={27} aria-valuemax={73}
        onPointerDown={e=>{if(e.button===0){e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId)}}}
        onPointerMove={resize} onDoubleClick={()=>setRatio(58)}
        onKeyDown={e=>{
          if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
            e.preventDefault()
            setRatio(e.key==='Home'?27:e.key==='End'?73:clamp(ratio+(['ArrowLeft','ArrowUp'].includes(e.key)?-3:3)))
          }
        }}/>}
      {mode!=='design' && <div className="form-source" onKeyDownCapture={e=>{
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.nativeEvent.isComposing) return
        const key = e.key.toLowerCase()
        if ((e.target as HTMLElement).closest('.find-widget')) return
        // 独立窗口不在 Monaco 的主文档焦点注册表中，显式选择当前模型，避免选到主窗口。
        if (host !== window && key==='a' && !e.shiftKey) {
          const model = mounted?.instance.getModel()
          if (model) {
            e.preventDefault()
            e.stopPropagation()
            mounted!.instance.setSelection(model.getFullModelRange())
          }
          return
        }
        const action = key==='z' ? e.shiftKey ? props.redo : props.undo : key==='y' ? props.redo : key==='s' && !e.shiftKey ? props.save : null
        if (action) {e.stopPropagation(); e.preventDefault(); action()}
      }}>
        <MonacoEditor language="efw" value={text} theme={props.theme}
          options={{...props.options,minimap:{enabled:false},automaticLayout:true,lineNumbersMinChars:3,
            ariaLabel:'窗口 JSON 源码',tabSize:2,scrollBeyondLastLine:false,padding:{top:6}}}
          beforeMount={monaco=>{registerFormLanguage(monaco);props.beforeMount(monaco)}}
          onMount={onMount} onChange={next=>{if (next!==undefined) update(next)}}
          loading={<span className="editor-loading">正在加载窗口源码…</span>} />
      </div>}
    </div>
  </div>
}
