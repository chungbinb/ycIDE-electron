import { memo, useCallback, useState, useRef, useEffect } from 'react'
import type { Navigation } from '../../workbench/skins/SourceNavigation'
import { findLines, locateHit, type Hit } from '../../workbench/skins/projectNavigation'
import { sourcePathKey } from '../../languages/eyc/projectCallables'
import { useClipHistory } from '../../stores/clipHistory'
import './WorkspaceTools.css'

export type ToolsNavigation = Navigation & {
  read: (path: string) => Promise<string | null>
  paste: (text: string) => boolean
}
export type ToolView = 'search1' | 'search2' | 'clips'
const ResultRows = memo(function ResultRows({
  hits,
  selected,
  jump,
}: {
  hits?: Hit[]
  selected: number
  jump: (hit: Hit, i: number) => void
}) {
  return (
    <>
      {hits?.slice(0, 1000).map((hit, i) => (
        <button key={i} aria-pressed={selected === i} title={hit.tab.filePath} onClick={() => jump(hit, i)}>
          <b>
            {hit.tab.label}:{hit.line}
          </b>
          　{hit.text}
        </button>
      ))}
    </>
  )
})

function Search({ nav, visible }: { nav: ToolsNavigation; visible: boolean }) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('project')
  const [hits, setHits] = useState<Hit[]>()
  const [selected, setSelected] = useState(-1)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const latest = useRef(nav)
  latest.current = nav
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [visible]
  )
  function search() {
    request.current++
    const sources = nav.tabs.filter(
      (tab) =>
        scope === 'project' || (scope === 'open' ? !tab.id.startsWith('indexed:') : tab.id === nav.activeId)
    )
    setHits(findLines(sources, query, 1001))
    setError('')
    setSelected(-1)
    if (list.current) list.current.scrollTop = 0
  }
  const jump = useCallback(async (hit: Hit, i: number) => {
    const ticket = ++request.current
    setSelected(i)
    setError('')
    const path = hit.tab.filePath
    function current() {
      return latest.current.tabs.find((t) =>
        path && t.filePath ? sourcePathKey(path) === sourcePathKey(t.filePath) : t.id === hit.tab.id
      )
    }
    const disk =
      path && current()?.id.startsWith('indexed:') ? await latest.current.read(path).catch(() => null) : null
    if (ticket !== request.current) return
    const tab = current()
    const value = tab?.id.startsWith('indexed:') ? disk : tab?.value
    const line = value == null ? undefined : locateHit(hit, value)
    if (!tab || !line) {
      setError('文件已变化或无法读取，请重新搜索。')
      return
    }
    latest.current.onNavigate(tab, line)
  }, [])
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <input
          aria-label="查找内容"
          placeholder="输入要查找的文字"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="搜索范围" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="project">工程源码</option>
          <option value="open">已打开源码</option>
          <option value="current">当前源码</option>
        </select>
        <button disabled={!query}>查找</button>
        <span role="status">
          {error || (hits && (hits.length > 1000 ? '仅显示前 1000 行' : hits.length + ' 行匹配'))}
        </span>
      </form>
      <div className="workspace-list" ref={list}>
        <ResultRows hits={hits} selected={selected} jump={jump} />
      </div>
    </>
  )
}
function Clips({ nav }: { nav: ToolsNavigation }) {
  const { enabled, enable, entries, remove } = useClipHistory()
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('')
  return (
    <>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              enable(e.target.checked)
              setQuery('')
              setMessage('')
            }}
          />
          记录编辑器复制
        </label>
        {enabled && (
          <>
            <input
              aria-label="筛选剪辑"
              placeholder="筛选剪辑"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              onClick={() => {
                remove()
                setMessage('')
              }}
            >
              清空
            </button>
          </>
        )}
        <span role="status">{message || '仅保留本次会话最近 50 条，每条最多 8192 字符。关闭即清空。'}</span>
      </form>
      <div className="workspace-list">
        {enabled &&
          entries
            .filter((t) => t.includes(query))
            .map((text) => (
              <div key={text}>
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMessage(nav.paste(text) ? '已粘贴' : '请先定位到可编辑的源码。')}
                >
                  粘贴
                </button>
                <button onClick={() => remove(text)}>删除</button>
                <span title={text}>{text}</span>
              </div>
            ))}
      </div>
    </>
  )
}
export function WorkspaceTools({ nav, active }: { nav: ToolsNavigation; active: string }) {
  return (
    <>
      {(['search1', 'search2', 'clips'] as const).map((id) => (
        <section
          className="workspace-tool"
          key={id}
          id={'output-panel-' + id}
          role="tabpanel"
          aria-labelledby={'output-tab-' + id}
          hidden={active !== id}
        >
          {id === 'clips' ? <Clips nav={nav} /> : <Search nav={nav} visible={active === id} />}
        </section>
      ))}
    </>
  )
}
