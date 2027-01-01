import { useEffect, useState } from 'react'
import { HISTORY_PAGE, type GitChange, type GitCommit, type GitRevision } from '../../../../shared/git'
import { gitError } from './gitUi'

interface Props {
  dir: string
  path?: string
  clearPath: () => void
  preview: (file: GitRevision) => void
}

function Files({dir, id, preview}: Pick<Props, 'dir'|'preview'> & {id: string}) {
  const [files, setFiles] = useState<GitChange[]>()
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(80)
  useEffect(() => {
    let live = true
    window.api.git(dir, { op:'files', commit:id }).then(next => { if (live) setFiles(next) })
      .catch(e => { if (live) setError(gitError(e)) })
    return () => { live = false }
  }, [dir, id])
  if (!files?.length) return <p>{error || (files ? '本次提交没有文件差异。' : '正在读取文件…')}</p>
  return <div className="git-history-files">
    {files.slice(0,limit).map(f => <button key={f.path} title={f.from ? f.from + ' → ' + f.path : f.path}
      onClick={() => preview({ view:'history', path:f.path, commit:id })}>
      <span className={'git-letter ' + f.index}>{f.index}</span><span>{f.path}</span>
    </button>)}
    {files.length > limit && <button onClick={() => setLimit(n => n+80)}>更多文件</button>}
  </div>
}

export function GitHistory({dir, path, clearPath, preview}: Props) {
  const [rows, setRows] = useState<GitCommit[]>([])
  const [skip, setSkip] = useState(0)
  const [busy, setBusy] = useState(true)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    window.api.git(dir, {op:'history', query:{path,skip}}).then(next => {
      if (!live) return
      setMore(next.length === HISTORY_PAGE)
      setRows(prev => skip ? [...prev, ...next] : next)
    }).catch(e => { if (live) setError(gitError(e)) }).finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [dir, path, skip])
  return <div className="git-history">
    {path && <button className="git-filter" title="清除文件筛选" aria-label="清除文件筛选" onClick={clearPath}><span>{path}</span> ×</button>}
    {rows.map(commit => <section key={commit.id} className={open === commit.id ? 'current' : ''}>
      <button className="git-commit" title={commit.subject + '\n' + commit.id} aria-expanded={open === commit.id}
        onClick={() => setOpen(open === commit.id ? '' : commit.id)}>
        <strong>{commit.subject || '（无标题）'}</strong>
        <span><code>{commit.id.slice(0,7)}</code> {commit.author} · {new Date(commit.time*1000).toLocaleDateString()}</span>
      </button>
      {open === commit.id && <Files dir={dir} id={commit.id} preview={preview}/>}
    </section>)}
    {error && <div role="alert">{error}</div>}
    {busy ? <p>正在读取提交…</p> : !rows.length ? <p>暂无提交记录。</p>
      : more && <button onClick={() => setSkip(rows.length)}>更早的提交</button>}
  </div>
}
