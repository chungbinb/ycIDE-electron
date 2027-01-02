import { useEffect, useId, useRef, useState } from 'react'
import { COMMUNITY_ORIGIN, type CommunityAccountState, type CommunityAction, type CommunityProfile } from '../../../../shared/communityAccount'
import ycideLogo from '../../assets/peach/app/avatar.svg'
import { ActivityIcon } from '../../workbench/skins/WorkbenchIcon'
import { Quota, showAccount } from './Quota'
import './CommunityAccount.css'

function Avatar({ profile }: { profile: CommunityProfile }) {
  const [failed, setFailed] = useState('')
  return profile.avatar && profile.avatar !== failed
    ? <img className="community-avatar" alt="" referrerPolicy="no-referrer" src={profile.avatar} onError={() => setFailed(profile.avatar)} />
    : <span className="community-avatar community-initial" aria-hidden="true">{Array.from(profile.username)[0]}</span>
}

export default function CommunityAccount({ iconSize }: { iconSize: number }) {
  const [state, setState] = useState<CommunityAccountState>({ phase: 'checking' })
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const anchor = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    let active = true
    let changed = false
    const unsubscribe = window.api.account.onChange(next => {
      changed = true
      setState(next)
      setError('')
    })
    void window.api.account.run('status').then(next => {
      if (active && !changed) setState(next)
    }).catch(() => {
      if (active && !changed) setState({ phase: 'unavailable' })
    })
    const show = (): void => setOpen(true)
    window.addEventListener(showAccount, show)
    return () => { active = false; unsubscribe(); window.removeEventListener(showAccount, show) }
  }, [])

  useEffect(() => {
    if (!open) return
    panel.current?.focus()
    const outside = (event: Event): void => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      toggle.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  const run = (action: CommunityAction): void => {
    setError('')
    void window.api.account.run(action).catch(() => setError(
      action === 'devices' ? '无法打开浏览器，请检查默认浏览器设置。' : '账号操作失败，请重试。'
    ))
  }
  const profile = 'profile' in state ? state.profile : undefined
  const title = profile ? `${profile.username} · ${state.phase === 'offline' ? '离线' : 'ycIDE 社区'}` : '社区账号'
  const busy = state.phase === 'starting' || state.phase === 'pending' || state.phase === 'finishing'
  const notice = error || ('message' in state ? state.message : '')

  return (
    <div className="activity-button-bottom community-anchor" ref={anchor} onContextMenu={event => event.stopPropagation()}>
      <button
        ref={toggle} type="button" className={`activity-button community-toggle${open ? ' active' : ''}`}
        aria-label="社区账号" title={title} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => {
          if (!open && state.phase === 'signedIn') run('refresh')
          setOpen(!open)
        }}
      >
        {profile ? <Avatar profile={profile} /> : <ActivityIcon preserveOriginalColors className="activity-icon-original" name="account" size={iconSize} />}
        {(profile || busy) && <span className={`community-dot ${state.phase}`} />}
      </button>
      {open && (
        <div ref={panel} id={id} className="community-panel" role="dialog" aria-label="ycIDE 社区账号" tabIndex={-1}>
          <header>
            <strong>社区账号</strong>
            <button type="button" aria-label="关闭账号面板" className="community-close"
              onClick={() => { setOpen(false); toggle.current?.focus() }}>
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.3" /></svg>
            </button>
          </header>
          <div className="community-body" aria-live="polite">
            <div className="community-identity">
              {profile ? <Avatar profile={profile} /> : <img alt="" className="community-avatar" src={ycideLogo} />}
              <div>
                <strong>{profile?.username ?? 'ycIDE 社区'}</strong>
                <span>{profile ? `UID ${profile.uid}` : 'bbs.ycide.dev'}</span>
              </div>
              {state.phase === 'signedIn' && <span className="community-status">已登录</span>}
              {state.phase === 'offline' && <span className="community-status offline">离线</span>}
            </div>
            {state.phase === 'unavailable' && <p>请在 ycIDE 桌面版中登录社区账号。</p>}
            {state.phase === 'signedOut' && !notice && <p>使用已有社区账号，在系统浏览器中确认登录。</p>}
            {state.phase === 'starting' && <p>正在连接社区…</p>}
            {state.phase === 'checking' && <p>正在验证登录状态…</p>}
            {state.phase === 'pending' && (
              <>
                <p>请在浏览器中核对下方验证码，一致后确认登录。</p>
                <div className="community-match" aria-label="登录验证码">{state.match}</div>
              </>
            )}
            {state.phase === 'finishing' && <p>正在完成授权…</p>}
            {state.phase === 'signingOut' && <p>正在退出当前设备…</p>}
            {state.phase === 'signedIn' && (
              <p>{state.persistent
                ? `登录有效期至 ${new Date(state.profile.expiresAt * 1000).toLocaleDateString('zh-CN')}`
                : '系统凭据存储不可用，关闭 ycIDE 后需要重新登录。'}</p>
            )}
            {state.phase === 'signedIn' && window.api.account.supportsAI &&
              <Quota key={state.profile.uid} uid={state.profile.uid} />}
            {notice && <p className="community-notice">{notice}</p>}
            {state.phase === 'signedOut' && (
              <button type="button" className="community-primary" onClick={() => run('login')}>使用社区账号登录</button>
            )}
            {(state.phase === 'starting' || state.phase === 'pending') && (
              <button type="button" className="community-secondary" onClick={() => run('cancel')}>取消登录</button>
            )}
            {state.phase === 'offline' && (
              <button type="button" className="community-primary" onClick={() => run('refresh')}>重新连接</button>
            )}
          </div>
          <footer>
            <button type="button" onClick={() => void window.api.about.openExternal(COMMUNITY_ORIGIN + '/')}>访问社区 ↗</button>
            {(state.phase === 'signedIn' || state.phase === 'offline' || state.phase === 'signedOut') &&
              <button type="button" onClick={() => run('devices')}>授权设备 ↗</button>}
            {(state.phase === 'signedIn' || state.phase === 'offline') &&
              <button type="button" className="community-logout" onClick={() => run('logout')}>退出登录</button>}
          </footer>
        </div>
      )}
    </div>
  )
}
