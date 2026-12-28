import { useEffect, useState } from 'react'
import type { CommunityAccountState, CommunityQuotaResult } from '../../../../shared/communityAccount'
import './Quota.css'

export const showAccount = 'ycide:show-community-account'

function description(result: CommunityQuotaResult | undefined, pro: boolean): string {
  if (!result) return '正在读取社区额度…'
  if (!result.ok) return result.error
  const q = result.quota
  const status = q.blocked ? '已暂停' : !q.enabled ? '暂未开放' : pro && !q.pro ? 'Pro 未开放' : ''
  return [status, '可用 ' + q.available.toLocaleString('zh-CN') + ' Token',
    q.held ? '预留 ' + q.held.toLocaleString('zh-CN') : ''].filter(Boolean).join(' · ')
}

export function Quota({ uid, busy = false, pro = false }: { uid: number; busy?: boolean; pro?: boolean }) {
  const [result, setResult] = useState<CommunityQuotaResult>()
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (busy) return
    let alive = true
    let running = false
    const load = async (): Promise<void> => {
      if (running) return
      running = true
      try {
        const next = await window.api.account.quota()
        if (alive && (!next.ok || next.quota.uid === uid)) setResult(next)
      } catch {
        if (alive) setResult({ ok: false, error: '无法读取社区额度' })
      } finally { running = false }
    }
    void load()
    window.addEventListener('focus', load)
    return () => { alive = false; window.removeEventListener('focus', load) }
  }, [uid, busy, refresh])

  return (
    <div className="ycide-quota" aria-label="社区 AI 额度">
      <span aria-live="polite">{error ? '无法打开浏览器' : description(result, pro)}</span>
      <button type="button" disabled={busy} title="刷新额度" aria-label="刷新额度"
        onClick={() => { setError(false); setRefresh(n => n + 1) }}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M13.2 6a5.5 5.5 0 1 0 0 4M13.2 2v4h-4" />
        </svg>
      </button>
      <button type="button" onClick={() => {
        setError(false)
        void window.api.account.run('quotaCenter').catch(() => setError(true))
      }}>额度中心 ↗</button>
    </div>
  )
}

export function ComposerQuota({ busy, pro }: { busy: boolean; pro: boolean }) {
  const [account, setAccount] = useState<CommunityAccountState>()
  useEffect(() => {
    let pending = true
    const stop = window.api.account.onChange(value => { pending = false; setAccount(value) })
    void window.api.account.run('status').then(value => {
      if (pending) setAccount(value)
    }).catch(() => { if (pending) setAccount({ phase: 'unavailable' }) })
    return () => { pending = false; stop() }
  }, [])
  if (account?.phase === 'signedIn') {
    return <Quota key={account.profile.uid} uid={account.profile.uid} busy={busy} pro={pro} />
  }
  return (
    <div className="ycide-quota">
      <span>{account?.phase === 'offline' ? '社区账号离线' : '使用社区额度需先登录'}</span>
      <button type="button" onClick={() => window.dispatchEvent(new Event(showAccount))}>社区账号</button>
    </div>
  )
}
