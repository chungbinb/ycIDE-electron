import { useRef, memo } from 'react'
import './Toolbar.css'
import Icon from '../Icon/Icon'
import '../Icon/Icon.css'
import { getPrimaryModifierLabel, getRedoShortcutLabel, type RuntimePlatform } from '../../utils/shortcuts'

import type { IconColorMode } from '../Icon/Icon'

function ToolbarIcon({ name, colorMode }: { name: string; colorMode?: IconColorMode }): React.JSX.Element {
  return <Icon name={name} className="toolbar-icon-sized" colorMode={colorMode} />
}

interface ToolbarButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  onAction?: () => void
}

function ToolbarButton({ onAction, onMouseDown, disabled, children, ...rest }: ToolbarButtonProps): React.JSX.Element {
  const skipNextMouseClickRef = useRef(false)

  return (
    <button
      {...rest}
      disabled={disabled}
      onMouseDown={(event) => {
        onMouseDown?.(event)
        if (event.defaultPrevented || disabled || event.button !== 0 || !onAction) return
        // Mouse-down executes immediately so first click is not eaten by focus/context cleanup.
        skipNextMouseClickRef.current = true
        event.preventDefault()
        onAction()
      }}
      onClick={(event) => {
        if (!onAction || disabled) return
        if (skipNextMouseClickRef.current && event.detail > 0) {
          skipNextMouseClickRef.current = false
          return
        }
        skipNextMouseClickRef.current = false
        onAction()
      }}
    >
      {children}
    </button>
  )
}

export interface ToolbarProps {
  runtimePlatform?: RuntimePlatform
  actions: import('../../workbench/layout/controls').CommandState
  onCompile?: () => void
  onCompileRun?: () => void
  onStop?: () => void
  onDebugPause?: () => void
  onDebugStepOver?: () => void
  onDebugStepInto?: () => void
  onDebugStepOut?: () => void
  onDebugRunToCursor?: () => void
  hasProject?: boolean
  canCompileRun?: boolean
  isCompiling?: boolean
  /** 编译环境预热状态：未就绪时禁用运行/编译并在 tooltip 说明原因 */
  compilerWarmup?: { phase: string; message: string; elapsedMs?: number }
  isRunning?: boolean
  isDebugPaused?: boolean
  platform?: string
  arch?: string
  onPlatformChange?: (platform: string) => void
  onArchChange?: (arch: string) => void
  onNew?: () => void
  onOpen?: () => void
  onSave?: () => void
  onUndo?: () => void
  onRedo?: () => void
  preserveOriginalIconColors?: boolean
}

function getToolbarIconColorMode(preserve: boolean): IconColorMode {
  return preserve ? 'preserve-accent' : 'themed'
}

export function TargetControls({
  platform = 'windows',
  arch = 'x64',
  onPlatformChange,
  onArchChange,
}: Pick<ToolbarProps, 'platform' | 'arch' | 'onPlatformChange' | 'onArchChange'>) {
  const archOptions =
    platform === 'macos' || platform === 'android' || platform === 'ios' || platform === 'harmony'
      ? [{ value: 'arm64', label: 'arm64' }]
      : [
          { value: 'x64', label: 'x64' },
          { value: 'x86', label: 'x86' },
          { value: 'arm64', label: 'arm64' },
        ]

  return (
    <>
      <div className="toolbar-group">
        <label className="toolbar-select-label" htmlFor="toolbar-platform-select">
          平台
        </label>
        <select
          id="toolbar-platform-select"
          className="toolbar-select"
          value={platform}
          onChange={(e) => onPlatformChange?.(e.target.value)}
          aria-label="目标平台"
          title="目标平台"
        >
          <option value="windows">Windows</option>
          <option value="macos">macOS</option>
          <option value="linux">Linux</option>
          <option value="android">Android</option>
          <option value="ios">iOS</option>
          <option value="harmony">HarmonyOS</option>
        </select>
      </div>

      <div className="toolbar-group">
        <label className="toolbar-select-label" htmlFor="toolbar-arch-select">
          架构
        </label>
        <select
          id="toolbar-arch-select"
          className="toolbar-select"
          value={arch}
          onChange={(e) => onArchChange?.(e.target.value)}
          aria-label="目标架构"
          title="目标架构"
        >
          {archOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </>
  )
}

function Toolbar({
  runtimePlatform = 'windows',
  actions,
  onCompile,
  onCompileRun,
  onStop,
  onDebugPause,
  onDebugStepOver,
  onDebugStepInto,
  onDebugStepOut,
  onDebugRunToCursor,
  hasProject = false,
  canCompileRun,
  isCompiling = false,
  compilerWarmup,
  isRunning = false,
  isDebugPaused = false,
  platform = 'windows',
  arch = 'x64',
  onPlatformChange,
  onArchChange,
  onNew,
  onOpen,
  onSave,
  onUndo,
  onRedo,
  preserveOriginalIconColors = false,
}: ToolbarProps): React.JSX.Element {
  const mod = getPrimaryModifierLabel(runtimePlatform)
  const redoShortcut = getRedoShortcutLabel(runtimePlatform)
  const runToCursorShortcut = `${mod}+F8`
  // 编译环境未就绪（首次使用要构建 zig 缓存，约一分钟）时禁用运行/编译，
  // 并把原因写进 tooltip——否则用户只看到按钮灰着不知为何。
  const warmupPhase = compilerWarmup?.phase
  const compilerBlocked = warmupPhase === 'checking' || warmupPhase === 'warming' || warmupPhase === 'failed' || warmupPhase === 'no-compiler'
  const blockedReason = compilerBlocked ? (compilerWarmup?.message || '编译环境未就绪') : ''
  const withReason = (base: string): string => (blockedReason ? `${base}（${blockedReason}）` : base)

  const canStartOrContinue = (canCompileRun ?? !!hasProject) && !isCompiling && !compilerBlocked && (!isRunning || isDebugPaused)
  const canStop = !!isRunning
  const canStep = !!hasProject && !!isDebugPaused
  const canRunToCursor = !!hasProject && !isCompiling && !compilerBlocked && !isRunning
  const iconMode = getToolbarIconColorMode(preserveOriginalIconColors)
  const runIconMode: IconColorMode = preserveOriginalIconColors && canStartOrContinue ? 'preserve-accent' : 'themed'
  const stopIconMode: IconColorMode = preserveOriginalIconColors && canStop ? 'preserve-accent' : 'themed'

  return (
    <div className="toolbar" role="toolbar" aria-label="工具栏">
      <div className="toolbar-group">
        <ToolbarButton className="toolbar-btn" aria-label="新建文件" title={`新建文件 (${mod}+N)`} onAction={onNew}>
          <ToolbarIcon name="new-document" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="打开文件" title={`打开文件 (${mod}+O)`} onAction={onOpen}>
          <ToolbarIcon name="open-folder" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="保存" disabled={!actions['file:save']} title={`保存 (${mod}+S)`} onAction={onSave}>
          <ToolbarIcon name="save" colorMode={iconMode} />
        </ToolbarButton>
      </div>

      <div className="toolbar-separator" aria-hidden="true" />

      <div className="toolbar-group">
        <ToolbarButton className="toolbar-btn" aria-label="撤销" title={`撤销 (${mod}+Z)`} onAction={onUndo}>
          <ToolbarIcon name="undo" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="重做" title={`重做 (${redoShortcut})`} onAction={onRedo}>
          <ToolbarIcon name="redo" colorMode={iconMode} />
        </ToolbarButton>
      </div>

      <div className="toolbar-separator" aria-hidden="true" />

      <TargetControls platform={platform} arch={arch} onPlatformChange={onPlatformChange} onArchChange={onArchChange} />

      <div className="toolbar-group">
        <ToolbarButton className="toolbar-btn" aria-label="普通编译" disabled={!actions['build:compile']}
          title={withReason(`普通编译 (${mod}+F7)`)} onAction={onCompile}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
            <path d="m8.5 6.5-7 7 1 1L10 7M5 4l2-2h3l4 4-2.5 2.5L8 5Z"/>
          </svg>
        </ToolbarButton>
        <ToolbarButton
          className="toolbar-btn toolbar-btn-run"
          aria-label={isDebugPaused ? '继续运行' : '编译运行'}
          title={withReason(isDebugPaused ? '继续运行 (F5)' : '编译运行 (F5)')}
          onAction={onCompileRun}
          disabled={!canStartOrContinue}
        >
          <ToolbarIcon name="run" colorMode={runIconMode} />
        </ToolbarButton>
        <ToolbarButton
          className="toolbar-btn toolbar-btn-stop"
          aria-label="停止"
          title="停止 (Shift+F5)"
          onAction={onStop}
          disabled={!canStop}
        >
          <ToolbarIcon name="stop" colorMode={stopIconMode} />
        </ToolbarButton>
      </div>

      <div className="toolbar-separator" aria-hidden="true" />

      <div className="toolbar-group">
        <ToolbarButton className="toolbar-btn" aria-label="暂停" title="在下一条可执行语句暂停" disabled={!isRunning || isDebugPaused} onAction={onDebugPause}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2h4v12H3zM9 2h4v12H9z" /></svg>
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="逐过程" title="逐过程 (F10)" disabled={!actions['debug:stepOver']} onAction={onDebugStepOver}>
          <ToolbarIcon name="step-over" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="逐语句" title="逐语句 (F11)" disabled={!canStep} onAction={onDebugStepInto}>
          <ToolbarIcon name="step-into" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="跳出" title="跳出 (Shift+F11)" disabled={!canStep} onAction={onDebugStepOut}>
          <ToolbarIcon name="step-out" colorMode={iconMode} />
        </ToolbarButton>
        <ToolbarButton className="toolbar-btn" aria-label="运行到光标处" title={`运行到光标处 (${runToCursorShortcut})`} disabled={!canRunToCursor} onAction={onDebugRunToCursor}>
          <ToolbarIcon name="run-to-cursor" colorMode={iconMode} />
        </ToolbarButton>
      </div>

    </div>
  )
}

// memo: App 重渲染时若 props 未变则跳过本组件渲染
export default memo(Toolbar)
