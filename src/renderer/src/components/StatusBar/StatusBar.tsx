import { useEffect, useRef, useState, memo } from 'react'
import { useCursorPos } from '../../stores/cursorPosStore'
import { releaseLabel } from '../../../../shared/releaseChannel'
import './StatusBar.css'

const faces = import.meta.glob<string>('../../assets/peach/status/*.svg', { eager: true, import: 'default' })

interface StatusBarProps {
  onToggleOutput: () => void
  activity?: 'idle' | 'debug' | 'running' | 'compiling' | 'ready'
  errorCount?: number
  warningCount?: number
  docType?: string
  workspaceModeLabel?: string
  fileEncodingLabel?: string
  encodingOptions?: string[]
  onReopenWithEncoding?: (encoding: string) => void
  /** 编译环境预热状态（checking/warming 显示进度，failed/no-compiler 显示告警） */
  compilerWarmup?: { phase: string; message: string; elapsedMs?: number }
}

// 光标行列独立小组件：只订阅 cursorPosStore，光标移动时仅本组件重渲染，
// 不触动状态栏其余部分，更不会回涨到 App。
function CursorPositionIndicator(): React.JSX.Element | null {
  const { line, column } = useCursorPos()
  if (line === undefined || column === undefined) return null
  return <span className="statusbar-item">行 {line}, 列 {column}</span>
}

function UpdateStatus(): React.JSX.Element | null {
  const [text, setText] = useState('')
  useEffect(() => window.api?.about?.onUpdateStatus?.(setText), [])
  return text ? <span className="statusbar-item" role="status">{text}</span> : null
}

function StatusBar({
  onToggleOutput,
  activity = 'ready',
  errorCount = 0,
  warningCount = 0,
  docType,
  workspaceModeLabel,
  fileEncodingLabel,
  encodingOptions = [],
  onReopenWithEncoding,
  compilerWarmup,
}: StatusBarProps): React.JSX.Element {
  const label = { idle: '就绪', debug: '调试暂停', running: '运行中', compiling: '编译中', ready: '就绪' }[activity]
  const face = activity === 'debug' ? 'debug'
    : activity === 'compiling' || activity === 'running' ? 'ready'
    : errorCount || compilerWarmup?.phase === 'failed' ? 'error'
    : warningCount || compilerWarmup?.phase === 'no-compiler' ? 'warning'
    : activity === 'idle' ? 'idle' : 'success'
  const [showEncodingMenu, setShowEncodingMenu] = useState(false)
  const encodingMenuRef = useRef<HTMLDivElement | null>(null)
  const canReopenWithEncoding = !!fileEncodingLabel && !!onReopenWithEncoding && encodingOptions.length > 0

  useEffect(() => {
    if (!showEncodingMenu) return

    const handlePointerDown = (event: MouseEvent): void => {
      if (!encodingMenuRef.current?.contains(event.target as Node)) {
        setShowEncodingMenu(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setShowEncodingMenu(false)
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showEncodingMenu])

  return (
    <footer className="statusbar" role="contentinfo" aria-label="状态栏">
      <div className="statusbar-left">
        <UpdateStatus />
        <button className="statusbar-item" onClick={onToggleOutput}>
          <img width="20" height="20" src={faces['../../assets/peach/status/' + face + '.svg']} alt="" draggable={false} />
          {label}
        </button>
        {/* 编译环境预热：首次使用要构建 zig 缓存（约一分钟），期间运行/编译按钮禁用，这里显示进度 */}
        {compilerWarmup && (compilerWarmup.phase === 'checking' || compilerWarmup.phase === 'warming') && (
          <span className="statusbar-item statusbar-warmup" title={compilerWarmup.message}>
            <span aria-hidden="true">⏳</span> {compilerWarmup.message}
            {compilerWarmup.phase === 'warming' && compilerWarmup.elapsedMs
              ? ` ${Math.floor(compilerWarmup.elapsedMs / 1000)}s`
              : ''}
          </span>
        )}
        {compilerWarmup && (compilerWarmup.phase === 'failed' || compilerWarmup.phase === 'no-compiler') && (
          <span className="statusbar-item statusbar-error" title={compilerWarmup.message}>
            <span aria-hidden="true">⚠</span> {compilerWarmup.message}
          </span>
        )}
        <span className={`statusbar-item${errorCount > 0 ? ' statusbar-error' : ''}`}>
          <span aria-hidden="true">⚠</span> {errorCount} 错误, {warningCount} 警告
        </span>
      </div>
      <div className="statusbar-right">
        {workspaceModeLabel && <span className="statusbar-item statusbar-mode">{workspaceModeLabel}</span>}
        {fileEncodingLabel && (
          <div className="statusbar-encoding" ref={encodingMenuRef}>
            <button
              type="button"
              className="statusbar-item statusbar-encoding-button"
              title={canReopenWithEncoding ? '点击使用其它编码重新打开当前文件' : '当前活动文件编码'}
              aria-label={`当前文件编码 ${fileEncodingLabel}`}
              onClick={() => {
                if (!canReopenWithEncoding) return
                setShowEncodingMenu(prev => !prev)
              }}
            >
              {fileEncodingLabel}
            </button>
            {canReopenWithEncoding && showEncodingMenu && (
              <div className="statusbar-encoding-menu" role="menu" aria-label="选择编码重新打开">
                {encodingOptions.map((encoding) => {
                  const active = encoding.toLowerCase() === fileEncodingLabel.toLowerCase()
                  return (
                    <button
                      key={encoding}
                      type="button"
                      role="menuitem"
                      className={`statusbar-encoding-option${active ? ' is-active' : ''}`}
                      onClick={() => {
                        onReopenWithEncoding?.(encoding)
                        setShowEncodingMenu(false)
                      }}
                    >
                      {encoding}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
        <CursorPositionIndicator />
        {docType && <span className="statusbar-item">{docType}</span>}
        <span className="statusbar-item">ycIDE v{__APP_VERSION__} · {releaseLabel}</span>
      </div>
    </footer>
  )
}

// memo: App 重渲染时若 props 未变则跳过本组件渲染
export default memo(StatusBar)
