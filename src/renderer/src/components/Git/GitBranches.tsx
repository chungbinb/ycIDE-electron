import { useState } from 'react'
import type { GitRepository } from '../../../../shared/git'
import type { RunGit } from './gitUi'

interface Props {
  repo: GitRepository
  run: RunGit
  dirty: boolean
}

export function GitBranches({repo, run, dirty}: Props) {
  const [name, setName] = useState('')
  const [other, setOther] = useState('')
  const [from, setFrom] = useState('')
  const [local, setLocal] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState(false)
  const blocked = dirty || !!repo.operation || !!repo.changes.length || !repo.head
  const candidates = [...repo.branches.filter(n => n !== repo.branch), ...repo.tracking.filter(n => !repo.branches.includes(n))]
  return <div className="git-form">
    <section>
      <label>本地分支<select aria-label="本地分支" value={local} onChange={e => { setLocal(e.target.value); setNext('') }}>
        <option value="">选择分支…</option>
        {repo.branches.map(n => <option key={n} value={n}>{n === repo.branch ? n + '（当前）' : n}</option>)}
      </select></label>
      <button disabled={blocked || !local || local === repo.branch} onClick={() => run({kind:'switch',branch:local})}>切换分支</button>
      {local && <details>
        <summary>管理本地分支</summary>
        <input aria-label="新的分支名" value={next} placeholder="新的分支名" onChange={e => setNext(e.target.value)}/>
        <div className="git-buttons">
          <button disabled={blocked || !next.trim() || next.trim() === local}
            onClick={() => run({kind:'renameBranch',branch:local,next:next.trim()})}>改名</button>
          <button disabled={blocked || local === repo.branch}
            onClick={() => run({kind:'deleteBranch',branch:local})}>删除已合并分支…</button>
        </div>
      </details>}
    </section>
    <section>
      <label>新建分支<select aria-label="分支起点" value={from} onChange={e => setFrom(e.target.value)}>
        <option value="">从当前提交新建</option>
        {repo.tracking.map(n => <option key={n} value={n}>跟踪 {n}</option>)}
      </select></label>
      <input aria-label="分支名称" placeholder="分支名称" value={name} onChange={e => setName(e.target.value)}/>
      <button disabled={blocked || !name.trim()} onClick={() => run({kind:'create',branch:name.trim(),from})}>新建并切换</button>
    </section>
    <section>
      <label>合并到 {repo.branch || '（未选择分支）'}<select aria-label="合并来源" value={other} onChange={e => { setOther(e.target.value); setConfirm(false) }}>
        <option value="">选择本地或远程分支…</option>
        {candidates.map(n => <option key={n}>{n}</option>)}
      </select></label>
      {confirm && <p>将 {other} 合并到 {repo.branch}。能快进时直接更新，否则保留更改供检查和提交。</p>}
      <div className="git-buttons">
        {confirm && <button onClick={() => setConfirm(false)}>取消</button>}
        <button disabled={blocked || !repo.branch || !candidates.includes(other)}
          onClick={() => confirm ? run({kind:'merge',branch:other}) : setConfirm(true)}>{confirm ? '确认合并' : '合并分支'}</button>
      </div>
    </section>
    {blocked && <p>{!repo.head ? '请先创建首次提交。' : '切换或合并前，请先处理未保存、未提交和未跟踪的文件。'}</p>}
  </div>
}

export function GitSync({repo, run, dirty}: Props) {
  const preferred = repo.remotes.find(r => repo.upstream.startsWith(r.name + '/')) ?? repo.remotes.find(r => r.name === 'origin') ?? repo.remotes[0]
  const [name, setName] = useState(preferred?.name ?? '')
  const [branch, setBranch] = useState(repo.upstream.startsWith(name + '/') ? repo.upstream.slice(name.length + 1) : repo.branch)
  const remote = repo.remotes.find(r => r.name === name)
  const [alias,setAlias] = useState(repo.remotes.length ? '' : 'origin')
  const [address,setAddress] = useState('')
  const add = <section>
    <details open={!repo.remotes.length}>
      <summary>添加远程仓库</summary>
      <input aria-label="远程名称" placeholder="远程名称，例如 origin" value={alias} onChange={e => setAlias(e.target.value)} />
      <input aria-label="远程地址" placeholder="HTTPS、SSH 或本地绝对路径" value={address} onChange={e => setAddress(e.target.value)}/>
      <p>地址将写入本地 Git 配置，请勿填写口令或令牌。</p>
      <button disabled={!alias.trim() || !address.trim()}
        onClick={() => run({kind:'addRemote',remote:alias.trim(),address:address.trim()})}>添加远程</button>
    </details>
  </section>
  if (!repo.remotes.length) return <div className="git-form">{add}</div>
  const target = branch.trim()
  const blocked = !remote || !!remote.problem || !repo.branch || !target || !repo.head || !!repo.operation
  const unclean = dirty || !!repo.changes.length
  return <div className="git-form">
    <section>
      <label>远程仓库<select aria-label="远程仓库" value={name} onChange={e => { setName(e.target.value); setBranch(repo.branch) }}>
        {repo.remotes.map(r => <option key={r.name}>{r.name}</option>)}
      </select></label>
      <div className="git-url">{remote?.fetch}</div>
      {remote?.push !== remote?.fetch && <div className="git-url">推送地址　{remote?.push}</div>}
      {remote?.problem && <p role="alert">{remote.problem}</p>}
      <button disabled={!remote || !!remote.problem} onClick={() => run({kind:'fetch',remote:name})}>获取远程更新</button>
    </section>
    <section>
      <label>远程分支<input aria-label="远程分支" list="git-remote-branches" value={branch} onChange={e => setBranch(e.target.value)} /></label>
      <datalist id="git-remote-branches">{repo.tracking.filter(t => t.startsWith(name + '/')).map(t =>
        <option key={t} value={t.slice(name.length + 1)} />)}</datalist>
      <div className="git-route"><b>拉取</b> {name}/{target} → {repo.branch}</div>
      <button disabled={blocked || unclean} onClick={() => run({kind:'pull',remote:name,branch:target})}>拉取（仅快进）</button>
      {unclean && <p>工作区有更改，暂不能拉取。</p>}
    </section>
    <section>
      <div className="git-route"><b>推送</b> {repo.branch} → {name}/{target}</div>
      <button className="primary" disabled={blocked} onClick={() => run({kind:'push',remote:name,branch:target})}>确认推送目标…</button>
      <p>仅推送当前分支已提交的内容。</p>
    </section>
    {add}
  </div>
}
