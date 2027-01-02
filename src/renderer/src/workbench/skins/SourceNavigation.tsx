import { useModules } from '../../modules'
import { PublicInfoView } from '../../components/Sidebar/ModulePublicInfo'
import { tryPopup } from '../layout/popupMemory'
import { RECALL_WINDOWS } from '../layout/controls'
import type { ModuleInfo, ModuleSymbol } from '../../../../shared/modules'
import { useMemo, useState, useEffect } from 'react'
import { parseLines } from '../../components/Editor/eycBlocks'
import { eycToYiFormat } from '../../components/Editor/eycFormat'
import type { EditorTab } from '../../components/Editor/Editor'
import { isEycSourceLanguage } from '../../languages/eyc/projectSymbols'
import { useCursorPos } from '../../stores/cursorPosStore'

export interface Navigation {
  openCount?: number
  projectDir?: string
  tabs: EditorTab[]
  activeId?: string | null
  onNavigate: (tab: EditorTab, line: number) => void
}
type Entry = { name: string; line: number }
type Assembly = Entry & { tab: EditorTab; methods: Entry[] }
// 未修改的标签共享已解析的声明。关闭标签后不额外保留源码。
const index = new WeakMap<EditorTab, { value: string; label: string; groups: Assembly[] }>()
// 与表格共用源码行解析器。不重读磁盘，不在光标每次移动时重新分析源码。
export function openAssemblies(tabs: EditorTab[]) {
  const entries: Assembly[] = []
  for (const tab of tabs) {
    if (!isEycSourceLanguage(tab.language)) continue
    const prior = index.get(tab)
    if (prior && prior.value === tab.value && prior.label === tab.label) {
      entries.push(...prior.groups)
      continue
    }
    const groups: Assembly[] = []
    const lines = parseLines(eycToYiFormat(tab.value))
    let assembly: Assembly | undefined
    for (let i = 0; i < lines.length; i++) {
      const row = lines[i]
      if (row.type !== 'assembly' && row.type !== 'sub') continue
      const name = row.fields[0]?.trim() || (row.type === 'assembly' ? tab.label : '')
      if (!name) continue
      if (row.type === 'assembly') {
        assembly = { tab, name, line: i + 1, methods: [] }
        groups.push(assembly)
      } else {
        if (!assembly) {
          assembly = { tab, name: tab.label, line: 1, methods: [] }
          groups.push(assembly)
        }
        assembly.methods.push({ name, line: i + 1 })
      }
    }
    index.set(tab, { value: tab.value, label: tab.label, groups })
    entries.push(...groups)
  }
  return entries
}

function isMethod(symbol: ModuleSymbol) {
  return ['子程序', '类方法', 'DLL命令'].includes(symbol.category)
}

export default function SourceNavigation({ tabs, activeId, onNavigate, projectDir }: Navigation) {
  const { modules } = useModules(projectDir)
  const [choice, choose] = useState<string>()
  const [viewer, setViewer] = useState<{ info: ModuleInfo; symbol: ModuleSymbol; popup: Window }>()
  const available = useMemo(() => modules.filter((m) => m.symbols.some(isMethod)), [modules])
  const module = available.find((m) => m.path === choice)
  const methods = module?.symbols.filter(isMethod)
  useEffect(() => {
    choose(undefined)
    setViewer(undefined)
  }, [projectDir, activeId])
  useEffect(() => {
    const popup = viewer?.popup
    if (!popup) return
    const close = () => {
      setViewer(undefined)
      choose(undefined)
    }
    const back = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        close()
        window.focus()
      }
    }
    popup.addEventListener('keydown', back)
    popup.addEventListener('beforeunload', close)
    window.addEventListener(RECALL_WINDOWS, close)
    return () => {
      popup.removeEventListener('keydown', back)
      popup.removeEventListener('beforeunload', close)
      window.removeEventListener(RECALL_WINDOWS, close)
      if (!popup.closed) popup.close()
    }
  }, [viewer])

  const groups = useMemo(() => openAssemblies(tabs), [tabs])
  const repeated = useMemo(() => {
    const names = new Set<string>(),
      duplicates = new Set<string>()
    for (const { name } of groups) {
      if (names.has(name)) duplicates.add(name)
      names.add(name)
    }
    return duplicates
  }, [groups])
  const cursor = useCursorPos()
  const line = cursor.sourceLine ?? cursor.line ?? 1
  const file = groups.filter((g) => g.tab.id === activeId)
  const active = file.filter((g) => g.line <= line).slice(-1)[0] ?? file[0]
  const method = active?.methods.filter((m) => m.line <= line).slice(-1)[0]
  return (
    <div className="skin-navigate" role="group" aria-label="源码导航">
      <select
        aria-label="程序集"
        title="切换工程程序集"
        disabled={!groups.length && !available.length}
        value={module ? 'module:' + module.path : active ? groups.indexOf(active) : ''}
        onChange={(e) => {
          if (e.target.value.startsWith('module:')) {
            choose(e.target.value.slice(7))
            return
          }
          choose(undefined)
          const g = groups[Number(e.target.value)]
          if (g) onNavigate(g.tab, g.line)
        }}
      >
        <option value="" disabled></option>
        {groups.map((g, i) => (
          <option key={i} value={i}>
            {g.name}
            {repeated.has(g.name) ? ' · ' + (g.tab.filePath || g.tab.label) + ':' + g.line : ''}
          </option>
        ))}
        {available.map((m) => (
          <option key={m.path} value={'module:' + m.path}>
            {m.name} · 只读模块 · {m.path}
          </option>
        ))}
      </select>
      {module ? (
        <select
          aria-label="子程序"
          title="查看模块源码或公开接口"
          value=""
          onChange={(e) => {
            const symbol = methods?.[Number(e.target.value)]
            if (!symbol) return
            const popup = tryPopup('ycIDE-editor-module-' + crypto.randomUUID())
            if (popup) {
              setViewer({ info: module, symbol, popup })
              popup.focus()
            }
          }}
        >
          <option value="" disabled>
            选择只读声明
          </option>
          {methods?.map((s, i) => (
            <option key={i} value={i}>
              {[s.ownerTypeName, s.name].filter(Boolean).join('.')}
            </option>
          ))}
        </select>
      ) : (
        <select
          aria-label="子程序"
          title="跳转到子程序"
          disabled={!active?.methods.length}
          value={method?.line ?? ''}
          onChange={(e) => {
            if (active) onNavigate(active.tab, Number(e.target.value))
          }}
        >
          <option value="" disabled></option>
          {active?.methods.map((m) => (
            <option key={m.line} value={m.line}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {viewer && (
        <PublicInfoView
          info={viewer.info}
          definition={viewer.symbol}
          path={viewer.info.path}
          popup={viewer.popup}
        />
      )}
    </div>
  )
}
