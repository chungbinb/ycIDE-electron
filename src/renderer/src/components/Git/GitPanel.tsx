import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GitAction, GitChange, GitOutcome, GitPreview, GitRevision, GitState } from '../../../../shared/git'
import { ReviewDialog } from '../ChangeReview/ReviewDialog'
import Icon from '../Icon/Icon'
import { GitBranches, GitSync } from './GitBranches'
import { GitHistory } from './GitHistory'
import { gitError, pathKey, type RunGit } from './gitUi'
import './GitPanel.css'

const pages = ['更改','历史','分支','同步'] as const
type Page = typeof pages[number]
interface Props {
  target: HTMLElement | null
  dir: string
  activeFile?: string
  dirty: string[]
  locate: (file: string, line: number) => Promise<void>
  reload: (root: string, scope: NonNullable<GitOutcome['reload']>) => Promise<void>
}
const statuses: Record<string,string> = { 'M':'修改','A':'新增','D':'删除','R':'重命名','C':'复制','?':'未跟踪','U':'冲突','T':'类型变化' }

interface GroupProps {
  rows: GitChange[]
  title: string
  view: 'work'|'index'|'conflict'
  isUnsaved: (path: string) => boolean
  filter: string
  preview: (file: GitRevision) => void
  history: (path: string) => void
  run: RunGit
}

function ChangeGroup({rows,title,view,isUnsaved,filter,preview,history,run}: GroupProps) {
  const [limit,setLimit] = useState(120)
  const [open,setOpen] = useState(true)
  const matches = rows.filter(row => (row.path + ' ' + (row.from ?? '')).toLowerCase().includes(filter))
  if (!matches.length) return null
  return <section className="git-group">
    <button className="git-group-title" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{open ? '▾' : '▸'}</span>{title}<small>{matches.length}</small>
    </button>
    {open && matches.slice(0,limit).map(row => {
      const path = row.path
      const code = view === 'conflict' ? 'U' : row[view]
      const isDirty = isUnsaved(path) || !!(row.from && isUnsaved(row.from))
      const label = view === 'conflict' ? '标记已解决并暂存' : view === 'work' ? '暂存' : '取消暂存'
      const folder = path.slice(0, path.lastIndexOf('/') + 1)
      return <div className="git-row" key={path}>
        <button className="git-file" aria-label={'比较' + title + ' ' + path}
          title={(statuses[code] ?? code) + ' · ' + (row.from ? row.from + ' → ' : '') + path + (isDirty ? '（编辑器尚未保存）' : '')}
          onClick={() => preview({view,path})}>
          <span className={'git-letter ' + code}>{code}</span>
          <span>{path.slice(folder.length)}{isDirty && ' ●'}</span>
          {folder && <small>{folder.slice(0,-1)}</small>}
        </button>
        {code !== '?' && <button title="文件历史" aria-label={'文件历史 ' + path} onClick={() => history(path)}>
          <svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" strokeWidth="1.4" fill="none" aria-hidden="true">
            <path d="M2 2v4h4M2 6a6 6 0 1 1 0 4M8 4v4l3 2"/>
          </svg>
        </button>}
        <button title={label} aria-label={label + ' ' + path}
          disabled={(isDirty && view !== 'index') || row.submodule}
          onClick={() => run({kind:view === 'conflict' ? 'resolved' : view === 'work' ? 'stage' : 'unstage',path})}>
          {view === 'conflict' ? '✓' : view === 'work' ? '+' : '−'}
        </button>
      </div>
    })}
    {open && matches.length > limit && <button onClick={() => setLimit(n => n+120)}>更多文件</button>}
  </section>
}

function Comparison({preview,close,apply,dirty,locate}: {
  locate?: (line: number) => Promise<void>
  preview: GitPreview; close: () => void; dirty: boolean; apply: (action: GitAction) => Promise<void>
}) {
  const { file, token, from, before, after, workText, partial, note } = preview
  const { path, view, commit } = file
  const labels = {
    work: ['工作区更改','暂存区','磁盘文件'], index: ['已暂存更改','HEAD','暂存区'],
    history: ['提交差异','父提交',commit?.slice(0,8) ?? ''], conflict: ['合并冲突','当前版本','传入版本'],
  }[view]
  const title = from ? from + ' → ' + path : path
  const part = (kind:'stageParts'|'unstageParts'|'restoreParts') => (selected: number[], review: {blocks:unknown[]}) =>
    apply({kind,path,token,selected,count:review.blocks.length})
  const actions = !partial ? undefined : view === 'index' ? [{label:'取消暂存所选',run:part('unstageParts')}] :
    dirty ? undefined : [
      {label:'暂存所选',run:part('stageParts')},
      {label:'还原所选',confirm:'将用暂存区内容替换磁盘中的所选改动。',run:part('restoreParts')},
    ]
  return <ReviewDialog path={title} before={before} after={after} title={labels[0]} left={labels[1]} right={labels[2]}
    locate={locate} actions={actions} close={close} note={dirty && view !== 'history' ? '文件尚未保存。比较基于磁盘内容。' : note}
    conflict={workText === undefined || dirty ? undefined : { text:workText, apply:choices => apply({kind:'resolve',path,token,choices}) }} />
}

export function GitPanel({target,dir,activeFile,dirty,reload,locate}: Props) {
  const [state, setState] = useState<GitState>()
  const [page, setPage] = useState<Page>('更改')
  const [message, setMessage] = useState('')
  const [filter, setFilter] = useState('')
  const [historyPath, setHistoryPath] = useState<string>()
  const [preview, setPreview] = useState<GitPreview>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const sequence = useRef(0)
  const locked = useRef(false)
  const previewTrigger = useRef<HTMLElement | null>(null)
  const refreshButton = useRef<HTMLButtonElement>(null)
  const repo = state?.kind === 'repo' ? state : undefined
  const changed = useMemo(() => {
    if (!repo) return new Set<string>()
    const prefix = pathKey(repo.root) + '/'
    const files = dirty.filter(file => pathKey(file).startsWith(prefix))
    return new Set(files.map(pathKey))
  }, [repo,dirty])
  const activePath = activeFile && repo && pathKey(activeFile).startsWith(pathKey(repo.root) + '/')
    ? activeFile.replace(/\\/g,'/').slice(pathKey(repo.root).length+1) : undefined

  const refresh = useCallback(async (op:'status'|'init'|'allowParent' = 'status') => {
    if (!dir || locked.current) return
    const id = ++sequence.current
    setBusy('正在读取仓库…')
    setError('')
    setNotice('')
    try {
      const next = await window.api.git(dir, {op})
      if (id === sequence.current) setState(next)
    } catch (e) {
      if (id === sequence.current) { setError(gitError(e)); setState(undefined) }
    } finally { if (id === sequence.current) setBusy('') }
  },[dir])
  useEffect(() => {
    if (!target) { sequence.current++; previewTrigger.current = null; setPreview(undefined); return }
    void refresh()
    const focus = () => {
      if (!document.querySelector('.review-dialog[open]') && !locked.current) void refresh()
    }
    window.addEventListener('focus', focus)
    return () => { window.removeEventListener('focus', focus) }
  },[target,refresh])
  const dirtyCount = useRef(dirty.length)
  useEffect(() => {
    if (target && !preview && dirty.length < dirtyCount.current && !locked.current) void refresh()
    dirtyCount.current = dirty.length
  }, [target, preview, dirty.length, refresh])
  useEffect(() => {
    // Reading the diff temporarily disables the fieldset. The browser loses
    // the original trigger, so restore focus once the modal has closed.
    if (!target || preview || busy || !previewTrigger.current) return
    const trigger = previewTrigger.current
    previewTrigger.current = null
    if (document.activeElement === document.body) {
      const available = trigger.isConnected && !trigger.matches(':disabled')
      const focusTarget = available ? trigger : refreshButton.current
      focusTarget?.focus()
    }
  }, [target, preview, busy])

  async function apply(action: GitAction) {
    if (!repo || locked.current) throw Error('请等待当前操作完成。')
    locked.current = true
    sequence.current++
    setBusy('正在执行 Git 操作…')
    setNotice('')
    setError('')
    try {
      const outcome = await window.api.git(dir, {op:'act', action, version:repo.version})
      if (action.kind === 'commit') setMessage('')
      if (outcome.reload) {
        try { await reload(repo.root, outcome.reload) }
        catch (e) { setError('Git 已完成，刷新文件时遇到问题。' + gitError(e)) }
      }
      if (outcome.conflict || action.kind === 'merge') setPage('更改')
      setNotice(outcome.message)
    } catch (e) {
      throw Error(gitError(e))
    } finally {
      try { setState(await window.api.git(dir, {op:'status'})) }
      catch (e) { setState(undefined); setError(gitError(e)) }
      setBusy('')
      locked.current = false
    }
  }
  const run: RunGit = action => { void apply(action).catch(e => setError(gitError(e))) }
  async function compare(file: GitRevision) {
    const id = ++sequence.current
    previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setBusy('正在比较…')
    setError('')
    try {
      const next = await window.api.git(dir, {op:'preview', file})
      if (id === sequence.current) setPreview(next)
    } catch (e) { if (id === sequence.current) setError(gitError(e)) }
    finally { if (id === sequence.current) setBusy('') }
  }
  if (!target) return null
  const rows = repo?.changes ?? []
  const conflicts = rows.filter(r => r.conflict)
  const index = rows.filter(r => !r.conflict && r.index)
  const work = rows.filter(r => !r.conflict && r.work)
  const isUnsaved = (path: string) => !!repo && changed.has(pathKey(repo.root + '/' + path))
  const group = { isUnsaved, filter:filter.trim().toLowerCase(), preview:compare, run,
    history:(path:string) => { setHistoryPath(path); setPage('历史') } }
  const branch = repo?.branch || repo?.head.slice(0,8) || '尚无提交'
  const merging = repo?.operation === 'MERGE_HEAD'
  const stagedDirty = index.some(row => isUnsaved(row.path) || (!!row.from && isUnsaved(row.from)))
  const canCommit = !stagedDirty && !conflicts.length && (index.length || merging) && message.trim() && (!repo?.operation || merging)
  return createPortal(<div className="git-panel" role="region" aria-label="Git 源代码管理">
    {!dir ? <p>请先打开项目或工作区文件夹。</p> : <>
      <div className="git-heading">
        <Icon name="source-control" size={16}/>
        <strong title={state?.root}>{repo ? branch : 'Git'}</strong>
        {repo?.upstream && <small title={'上游 ' + repo.upstream}>↑{repo.ahead} ↓{repo.behind}</small>}
        <button ref={refreshButton} aria-label="刷新 Git" title="刷新 Git" disabled={!!busy} onClick={() => void refresh()}>
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M14 2v5H9M14 7a6 6 0 1 0-.75 4"/>
          </svg>
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      {(busy || notice) && <div role="status">{busy || notice}</div>}
      {state && state.kind !== 'repo' && <div className="git-welcome">
        <p>{state.kind === 'empty' ? '工作区还没有 Git 仓库。' : '当前项目是以下仓库的子目录。'}</p>
        <div className="git-url">{state.root}</div>
        <button disabled={!!busy} className="primary" onClick={() => void refresh(state.kind === 'empty' ? 'init' : 'allowParent')}>
          {state.kind === 'empty' ? '初始化仓库…' : '打开上级仓库…'}
        </button>
      </div>}
      {repo && <>
        <nav aria-label="源代码管理页面">
          {pages.map(label => <button key={label} aria-pressed={label === page} onClick={() => {
            if (label === '历史') setHistoryPath(undefined)
            setPage(label)
          }}>{label}</button>)}
        </nav>
        <fieldset disabled={!!busy}>
          {page === '更改' && <>
            {repo.operation && <p className="git-op">
              {merging ? conflicts.length ? '正在合并 · 解决冲突后提交' : '正在合并 · 检查后提交' : '进行中 ' + repo.operation}
              {repo.canAbortMerge && <button className="git-abort" disabled={!!changed.size}
                onClick={() => run({kind:'abortMerge'})}>中止合并…</button>}
            </p>}
            {changed.size > 0 && <p className="git-op">{stagedDirty ? '已暂存的文件还有未保存的编辑，请先保存或撤销。'
              : '有 ' + changed.size + ' 个文件未保存。Git 仅比较磁盘内容。'}</p>}
            {repo.undoPath && <button className="git-undo" title={repo.undoPath} onClick={() => run({kind:'undo',path:repo.undoPath!})}>撤销上次工作区写入</button>}
            <div className="git-compose">
              <textarea rows={2} value={message} onChange={e => setMessage(e.target.value)}
                aria-label="提交说明" placeholder="提交说明" maxLength={64000}/>
              <button className="primary" disabled={!canCommit} onClick={() => run({kind:'commit',message})}>
                {merging ? '提交合并' : '提交已暂存'}{index.length > 0 && ' (' + index.length + ')'}</button>
            </div>
            {!!rows.length && <input type="search" className="git-find" placeholder="筛选更改…" aria-label="筛选更改"
              value={filter} onChange={e => setFilter(e.target.value)} />}
            {!rows.length && !busy && !repo.operation && <p>{changed.size ? '磁盘上还没有待提交的更改。' : '工作区干净，没有待提交的更改。'}</p>}
            <ChangeGroup {...group} rows={conflicts} title="合并冲突" view="conflict"/>
            <ChangeGroup {...group} rows={index} title="已暂存" view="index"/>
            <ChangeGroup {...group} rows={work} title="更改" view="work"/>
          </>}
          {page === '历史' && <>
            {!historyPath && activePath && <button className="git-current-file" title={activePath}
              onClick={() => setHistoryPath(activePath)}>当前文件 · {activePath.split('/').pop()}</button>}
            <GitHistory key={repo.head + ':' + historyPath} dir={dir} path={historyPath}
              clearPath={() => setHistoryPath(undefined)} preview={compare}/>
          </>}
          {page === '分支' && <GitBranches key={repo.version} repo={repo} dirty={!!changed.size} run={run}/>}
          {page === '同步' && <GitSync key={repo.branch + ':' + repo.remotes.map(r => r.name).join(':')} repo={repo} dirty={!!changed.size} run={run}/>}
        </fieldset>
        {preview && <Comparison preview={preview} dirty={isUnsaved(preview.file.path)}
          locate={preview.file.view === 'work' && preview.after && !/\.(epp|e|ec)$/i.test(preview.file.path)
            ? line => locate(repo.root + '/' + preview.file.path, line) : undefined}
          close={() => setPreview(undefined)} apply={apply}/>}
      </>}
    </>}
  </div>, target)
}
