import { v3Item, v3Info } from '../v3Library'
import { DefinitionDetails, type ViewerActions } from './DefinitionDetails'
import { useTabWindows } from '../Editor/useTabWindows'
import { useEffect, useMemo, useState } from 'react'
import type { ModuleInfo, ModuleSymbol } from '../../../../shared/modules'
import { PublicInfoView } from '../Sidebar/ModulePublicInfo'
import type { LibraryInfo } from '../../../../main/libraryManager'
import { matchScore } from '../../utils/pinyin'
import './LibraryViewer.css'

type Request = { library?: string; name?: string; kind?: string; query?:string; resume?: {index:number;single:boolean;name?:string;category?:string} }
type Bookmark = Required<Pick<Request,'library'|'name'|'kind'>>
function useBookmarks(key: string) {
  const [items,setItems] = useState<Bookmark[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]')
      return Array.isArray(saved) ? saved.filter(x => x && typeof x.library === 'string' &&
        typeof x.name === 'string' && typeof x.kind === 'string') : []
    } catch { return [] }
  })
  function update(item: Bookmark, remove = false) {
    const rest = items.filter(x => x.library !== item.library || x.name !== item.name || x.kind !== item.kind)
    const next = remove ? rest : [item,...rest].slice(0,100)
    setItems(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Storage can be disabled. */ }
  }
  return [items,update] as const
}
type Library = { name: string; libName?: string; loaded: boolean }
export function openLibraryViewer(request: Request = {}) {
  window.dispatchEvent(new CustomEvent('ycide:library-viewer', { detail: request }))
}


const describe = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('\n')
function asPublicInfo(info: LibraryInfo, id: string): ModuleInfo {
  const symbols: ModuleSymbol[] = []
  const base = { ownerTypeName:'', returnType:'', params:[], callable:false }
  for (const c of info.commands) {
    if (c.isHidden) continue
    symbols.push({
      name:c.name, category:c.ownerTypeName ? '类方法' : '命令', ownerTypeName:c.ownerTypeName || '',
      description:describe(c.description, [c.englishName,c.category,c.supportedPlatforms?.join(' / ')].filter(Boolean).join(' · ')),
      returnType:c.returnType, callable:true,
      params:c.params.map(p => ({ ...p, description:(p.description || '').replace(/^\s*。\s*/, '') }))
    })
  }
  for (const u of info.windowUnits) {
    symbols.push({ ...base, name:u.name, category:'类', returnType:'窗口组件',
      description:describe(u.description,u.englishName),
      members:[
        ...u.properties.map(p => ({name:p.name,type:p.typeName,description:describe(p.isReadOnly ? '只读' : '',p.description)})),
        ...u.events.map(e => ({name:e.name,type:'事件',description:describe(e.description,
          e.args?.map(a => a.name+' ('+a.dataType+')').join('，'))}))
      ] })
  }
  for (const t of info.dataTypes) {
    if (t.isWindowUnit && info.windowUnits.some(u => u.name === t.name)) continue
    symbols.push({ ...base, name:t.name, category:'数据类型', returnType:t.isEnum ? '枚举' : '数据类型',
      description:describe(t.description,t.englishName), members:t.members })
  }
  for (const c of info.constants) symbols.push({ ...base, name:c.name, category:'常量', returnType:c.type,
    description:describe(c.value, c.description,c.englishName) })
  return { name:info.name, path:id, metadata:info, symbols, dependencies:[] }
}

function kindOf(s: ModuleSymbol) {
  return s.category === '类' ? '组件' : s.category === '数据类型' ? '类型' : s.category === '类方法' ? '命令' : s.category
}
function score(s: ModuleSymbol, text: string) {
  return matchScore(text,s.name,'')
}

const viewerTabs=[{id:'library',label:'支持库查看器'}]
const sessionKey='ycide.viewer.session.v1'
function restore():Request|undefined {
  try {
    const state=JSON.parse(localStorage.getItem(sessionKey)||'null')
    if (state && typeof state.library==='string' && typeof state.query==='string') return state
  } catch { /* 未保存会话 */ }
}
export function LibraryViewer(actions:ViewerActions) {
  const [request, setRequest] = useState<Request|undefined>(restore)
  const {floating,detach,dock}=useTabWindows(request?viewerTabs:[],'library',()=>{})
  const popup=floating.get('library')?.popup
  const [libs, setLibs] = useState<Library[]>([])
  const [id, setId] = useState('')
  const [info, setInfo] = useState<LibraryInfo | null>()
  const [error, setError] = useState('')
  const [favorites, favorite] = useBookmarks('ycide.viewer.favorites')
  const [history, remember] = useBookmarks('ycide.viewer.history')
  useEffect(() => {
    const open = (e: Event) => setRequest({ ...(e as CustomEvent<Request>).detail })
    window.addEventListener('ycide:library-viewer', open)
    return () => window.removeEventListener('ycide:library-viewer', open)
  }, [])
  useEffect(() => {
    if (!request) return
    let alive = true
    setError('')
    setId('')
    setInfo(undefined)
    window.api.library.getList().then((list: Library[]) => {
      if (!alive) return
      list = [...list, v3Item]
      setLibs(list)
      const target = list.find(l => request.library && (l.name === request.library || l.libName === request.library))
      setId((target || list.find(l => l.name === 'krnln') || list[0])?.name || '')
      if (!list.length) setError('未找到已安装的支持库')
    }).catch(() => { if (alive) setError('无法读取支持库列表') })
    return () => { alive = false }
  }, [request])
  useEffect(() => {
    setInfo(undefined)
    if (!id || !request) return
    let alive = true
    if (id === v3Item.name) {
      setInfo(v3Info)
      return
    }
    window.api.library.getInfo(id,true).then((data: LibraryInfo | null) => {
      if (alive) setInfo(data)
    }).catch(() => { if (alive) setInfo(null) })
    return () => { alive = false }
  }, [id,request])
  const data = useMemo(() => info && asPublicInfo(info,id), [info,id])
  if (!request) return null
  const close = () => {
    if(popup) dock('library')
    localStorage.removeItem(sessionKey)
    setRequest(undefined)
  }
  const bookmark = (s: ModuleSymbol): Bookmark => ({
    library:id, name:s.ownerTypeName ? s.ownerTypeName + '.' + s.name : s.name, kind:kindOf(s)
  })
  const listing: ModuleInfo = data || {
    name: '支持库查看器', path:id, symbols:[], dependencies:[],
    error: error || (info === null ? '支持库信息不可用' : '正在读取支持库…')
  }
  const initial = request.query ?? request.name ?? ''
  return <PublicInfoView key={JSON.stringify([id,!!data,request])} info={listing}
    popup={popup || window} path={listing.name} library={{
      initialQuery: data ? initial : '',
      resume: data ? request.resume : undefined,
      onState:(query,index,single,s)=>{
        if(!data || !id) return
        const name=s && bookmark(s).name
        localStorage.setItem(sessionKey,JSON.stringify({library:id,query,resume:{index,single,name,category:s?.category}}))
      },
      details: selected=>info && selected && <DefinitionDetails
        key={JSON.stringify([id,selected.category,selected.ownerTypeName,selected.name,actions.platform])}
        {...actions} id={id} info={info} symbol={selected} close={close}
        loaded={!!libs.find(l=>l.name===id)?.loaded}
        loadedNow={()=>setLibs(list=>list.map(l=>l.name===id?{...l,loaded:true}:l))} />,
      score: initial ? (s, text) => {
        const exact = text === initial.toLowerCase() && bookmark(s).name.toLowerCase() === text
        return exact && (!request.kind || request.kind === kindOf(s)) ? 120 : score(s,text)
      } : score,
      remember: s => remember(bookmark(s)),
      close,
      picker: <select aria-label="选择支持库" value={id} onChange={e => setRequest({library:e.target.value})}>
        {libs.map(l => <option key={l.name} value={l.name}>{l.libName || l.name}{l.loaded ? '' : ' · 未加载'}</option>)}
      </select>,
      actions: selected => {
        const item = selected && bookmark(selected)
        const saved = item && favorites.some(x => x.library === id && x.name === item.name && x.kind === item.kind)
        return <>
          {!item && <button disabled={!id} onClick={()=>{close();actions.manage(id)}}>管理此库</button>}
          <button disabled={!item} onClick={() => item && favorite(item,!!saved)}>{saved ? '取消收藏' : '收藏'}</button>
          <select aria-label="收藏和历史" value="" onChange={e => {
            if (e.target.value) setRequest(JSON.parse(e.target.value))
          }}>
            <option value="">收藏和历史</option>
            {[favorites,history].map((list,i) => <optgroup key={i} label={i ? '最近查看' : '我的收藏'}>
              {list.filter(x => libs.some(l => l.name === x.library)).map(x =>
                <option key={JSON.stringify(x)} value={JSON.stringify(x)}>{x.name} · {x.kind} · {x.library}</option>)}
            </optgroup>)}
          </select>
          <button onClick={() => popup ? dock('library') : detach('library')}>{popup ? '停靠到主窗口' : '独立窗口'}</button>
          <button onClick={close} aria-label="关闭查看器">×</button>
        </>
      }
    }}/>
}
