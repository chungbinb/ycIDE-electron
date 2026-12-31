import { defaultModuleOptions, type ModuleProjectOptions } from '../../../../shared/modules'
import { useState, useEffect, useId, useRef } from 'react'
import './NewProjectDialog.css'
import type { WindowUiProviderEntry } from '../../../../shared/plugin/windowUiProviders'

const icons = {
  project: 'M3 19V5a1 1 0 0 1 1-1h6l3 3h7a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM9 13.5h6M12 10.5v6',
  window: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM3 9h18M6 6.5h.1M9 6.5h.1',
  terminal: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM7 9l3 3-3 3M13 15h4',
  library: 'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 18.5h2',
  module: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  folder: 'M3 19V5h7l2 3h7v3M3 19l3-8h16l-3 8H3Z',
  close: 'M6 6l12 12M18 6 6 18',
}

function DialogIcon({ name, size = 18 }: { name: keyof typeof icons; size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  )
}

interface ProjectType {
  id: string
  name: string
  description: string
  icon: keyof typeof icons
}

const DESKTOP_PROJECT_TYPES: ProjectType[] = [
  { id: 'windows-app', name: '窗口程序', description: '使用可视化设计器构建界面', icon: 'window' },
  { id: 'console', name: '控制台程序', description: '在终端中运行的命令行应用', icon: 'terminal' },
  { id: 'dll', name: '动态链接库', description: '生成 .dll、.so 或 .dylib 文件', icon: 'library' },
  { id: 'module', name: 'yc 模块', description: '生成 .yec 编译模块或 .ycm 源码模块', icon: 'module' },
]

const MOBILE_PROJECT_TYPES: ProjectType[] = [
  { id: 'mobile-app', name: '移动应用', description: '面向移动设备的应用程序', icon: 'phone' },
  { id: 'mobile-native-module', name: '原生模块', description: '供移动应用调用的原生功能', icon: 'module' },
  { id: 'mobile-shared-library', name: '共享库', description: '在多个移动应用间复用代码', icon: 'library' },
]

const PLATFORM_GROUPS = [
  {
    label: '桌面平台',
    types: DESKTOP_PROJECT_TYPES,
    platforms: [
      { id: 'windows', name: 'Windows' },
      { id: 'linux', name: 'Linux' },
      { id: 'macos', name: 'macOS' },
    ],
  },
  {
    label: '移动平台',
    types: MOBILE_PROJECT_TYPES,
    platforms: [
      { id: 'android', name: 'Android' },
      { id: 'ios', name: 'iOS' },
      { id: 'harmony', name: 'HarmonyOS' },
    ],
  },
]

function getProjectTypes(platform: string): ProjectType[] {
  const types = PLATFORM_GROUPS.find(group => group.platforms.some(item => item.id === platform))?.types ?? DESKTOP_PROJECT_TYPES
  return platform === 'windows' ? types : types.filter(t => t.id !== 'module')
}

const PROJECT_TYPE_NAME_PART: Record<string, string> = {
  'windows-app': '窗口程序',
  console: '控制台程序',
  dll: '动态链接库',
  module: 'yc模块',
  'mobile-app': '移动应用',
  'mobile-native-module': '原生模块',
  'mobile-shared-library': '共享库',
}

function buildDefaultProjectNameBase(platform: string, type: string): string {
  return `${platform}${PROJECT_TYPE_NAME_PART[type] || '项目'}-新项目`
}

async function resolveDefaultProjectName(platform: string, type: string, path: string): Promise<string> {
  const baseName = buildDefaultProjectNameBase(platform, type)
  for (let index = 1; index <= 999; index++) {
    const candidate = `${baseName}${index}`
    if (!path || !window.api?.project?.checkCreateTarget) return candidate
    try {
      const target = await window.api.project.checkCreateTarget({ name: candidate, path })
      if (!target?.exists) return candidate
    } catch {
      return candidate
    }
  }
  return `${baseName}${Date.now()}`
}

interface NewProjectDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: (info: { name: string; path: string; type: string; platform: string; uiProvider?: string; module?: ModuleProjectOptions }) => void | boolean | Promise<void | boolean>
}

function NewProjectDialog({ open, onClose, onConfirm }: NewProjectDialogProps): React.JSX.Element | null {
  const [moduleOptions, setModuleOptions] = useState(defaultModuleOptions)
  const [projectName, setProjectName] = useState('')
  const [projectPath, setProjectPath] = useState('')
  const [selectedType, setSelectedType] = useState('windows-app')
  const [selectedPlatform, setSelectedPlatform] = useState('windows')
  const [providers, setProviders] = useState<WindowUiProviderEntry[]>([])
  const [providerId, setProviderId] = useState('')
  const [providerError, setProviderError] = useState('')
  const [providersLoading, setProvidersLoading] = useState(true)
  const [experimentalAccepted, setExperimentalAccepted] = useState(false)
  const selectedProvider = providers.find(provider => provider.id === providerId && provider.available)
  const needsProvider = selectedType === 'windows-app'
  const providerReady = !needsProvider || (!providersLoading && !!selectedProvider && (!selectedProvider.experimental || experimentalAccepted))
  const platformInputId = useId()
  const providerInputId = useId()
  useEffect(() => {
    if (!open || !needsProvider) return
    let cancelled = false
    setProvidersLoading(true)
    setProviderError('')
    setExperimentalAccepted(false)
    window.api.project.windowUiProviders(selectedPlatform).then(entries => {
      if (cancelled) return
      setProviders(entries)
      const available = entries.filter(entry => entry.available)
      setProviderId(previous => available.some(entry => entry.id === previous) ? previous : available.length === 1 ? available[0].id : '')
    }).catch(error => {
      if (!cancelled) {
        setProviders([])
        setProviderId('')
        setProviderError(error instanceof Error ? error.message : String(error))
      }
    }).finally(() => { if (!cancelled) setProvidersLoading(false) })
    return () => { cancelled = true }
  }, [open, needsProvider, selectedPlatform])
  const projectTypes = getProjectTypes(selectedPlatform)
  const dialogRef = useRef<HTMLDivElement>(null)
  const lastFocusedRef = useRef<HTMLElement | null>(null)
  const autoProjectNameRef = useRef(true)
  const defaultNameRequestRef = useRef(0)
  const wasOpenRef = useRef(false)
  const titleId = useId()
  const descriptionId = useId()
  const nameInputId = useId()
  const pathInputId = useId()

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      autoProjectNameRef.current = true
      setModuleOptions(defaultModuleOptions)
      setProjectName('')
    }
    wasOpenRef.current = open
  }, [open])

  // 打开时获取默认项目路径
  useEffect(() => {
    if (!open) return
    let active = true
    setProjectPath('')
    window.api?.project?.getDefaultPath?.().then(p => {
      if (active && p) setProjectPath(current => current || p)
    }).catch(() => { /* 仍可手动选择目录 */ })
    return () => { active = false }
  }, [open])

  useEffect(() => {
    if (!open) return
    lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      lastFocusedRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    const nextTypes = getProjectTypes(selectedPlatform)
    if (!nextTypes.some(type => type.id === selectedType)) {
      setSelectedType(nextTypes[0]?.id || 'windows-app')
    }
  }, [selectedPlatform, selectedType])

  useEffect(() => {
    if (!open || !autoProjectNameRef.current) return
    const requestId = ++defaultNameRequestRef.current
    let cancelled = false

    resolveDefaultProjectName(selectedPlatform, selectedType, projectPath).then((name) => {
      if (cancelled || requestId !== defaultNameRequestRef.current || !autoProjectNameRef.current) return
      setProjectName(name)
    })

    return () => {
      cancelled = true
    }
  }, [open, selectedPlatform, selectedType, projectPath])

  if (!open) return null

  const handleBrowse = async (): Promise<void> => {
    try {
      const result = await window.api?.project?.selectDirectory?.()
      if (result) setProjectPath(result)
    } catch {
      // 如果 API 不可用，忽略
    }
  }

  const handleConfirm = async (): Promise<void> => {
    if (!projectName.trim() || !projectPath.trim() || !providerReady) return
    const result = await onConfirm({ name: projectName.trim(), path: projectPath, type: selectedType, module: selectedType === 'module' ? moduleOptions : undefined, platform: selectedPlatform, uiProvider: needsProvider ? providerId : undefined })
    if (result !== false) onClose()
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter' && e.target instanceof HTMLElement &&
      (['BUTTON', 'SELECT'].includes(e.target.tagName) || e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) return
    if (e.key === 'Escape') {
      onClose()
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      handleConfirm()
      return
    }

    if (e.key !== 'Tab') return
    const root = dialogRef.current
    if (!root) return
    const focusable = root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )
    if (!focusable.length) return

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const current = document.activeElement

    if (e.shiftKey && current === first) {
      e.preventDefault()
      last.focus()
      return
    }

    if (!e.shiftKey && current === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="np-dialog-overlay" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="np-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="np-dialog-header">
          <span id={titleId} className="np-dialog-title"><DialogIcon name="project" size={22} />新建项目</span>
          <button className="np-dialog-close" onClick={onClose} aria-label="关闭"><DialogIcon name="close" /></button>
        </div>

        <div className="np-dialog-body">
          <p id={descriptionId} className="sr-only">选择目标平台和项目类型，设置项目名称和保存路径，然后确认创建项目。</p>
          <div className="np-templates">
            <div className="np-field np-platform">
              <label className="np-field-label" htmlFor={platformInputId}>目标平台</label>
              <select id={platformInputId} value={selectedPlatform} onChange={event => setSelectedPlatform(event.target.value)}>
                {PLATFORM_GROUPS.map(group => (
                  <optgroup key={group.label} label={group.label}>
                    {group.platforms.map(platform => (
                      <option key={platform.id} value={platform.id}>{platform.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <span className="np-field-label">项目类型</span>
            <div className="np-type-list" role="group" aria-label="项目类型">
              {projectTypes.map(t => (
                <button
                  key={t.id}
                  type="button"
                  className={`np-type-item ${selectedType === t.id ? 'selected' : ''}`}
                  aria-pressed={selectedType === t.id}
                  onClick={() => setSelectedType(t.id)}
                >
                  <DialogIcon name={t.icon} size={24} />
                  <span className="np-type-info">
                    <span className="np-type-name">{t.name}</span>
                    <span className="np-type-desc">{t.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="np-settings">
            <span className="np-field-label">项目配置</span>
            {needsProvider && <div className="np-field">
              <label htmlFor={providerInputId}>窗口 UI 支持库：</label>
              <select id={providerInputId} value={providerId} disabled={providersLoading}
                onChange={event => { setProviderId(event.target.value); setExperimentalAccepted(false) }}>
                <option value="">{providersLoading ? '正在检查窗口支持库…' : '请选择窗口 UI 支持库'}</option>
                {providers.map(provider => <option key={provider.id} value={provider.id} disabled={!provider.available}>
                  {provider.displayName}{provider.available ? '' : ` — ${provider.reason}`}
                </option>)}
              </select>
              {providerError && <p role="alert" className="np-provider-error">{providerError}</p>}
              {!providersLoading && !providerError && !providers.some(provider => provider.available) &&
                <p role="alert" className="np-provider-error">当前目标没有可用窗口提供者。请检查平台、支持库、SDK 和编译工具链。</p>}
              {selectedProvider?.experimental && <label className="np-experimental">
                <input type="checkbox" checked={experimentalAccepted} onChange={event => setExperimentalAccepted(event.target.checked)} />
                我了解这是实验后端，尚未实现系统读屏桥接，其他平台仍待验证。
              </label>}
            </div>}
            {/* 项目名称 */}
            <div className="np-field">
              <label htmlFor={nameInputId}>项目名称：</label>
              <input
                id={nameInputId}
                type="text"
                value={projectName}
                onChange={(e) => {
                  autoProjectNameRef.current = false
                  setProjectName(e.target.value)
                }}
                autoFocus
                spellCheck={false}
              />
            </div>

            {selectedType === 'module' && <div className="np-module-options">
              <label className="np-field">语言版本
                <select value={moduleOptions.language} onChange={e => setModuleOptions({...moduleOptions, language: e.target.value === '3' ? 3 : 2})}>
                  <option value="2">版本 2</option><option value="3">版本 3</option>
                </select>
              </label>
              <label className="np-field">输出格式
                <select value={moduleOptions.format} onChange={e => setModuleOptions({...moduleOptions, format: e.target.value as ModuleProjectOptions['format']})}>
                  <option value="yec">编译模块 (.yec)</option><option value="ycm">源码模块 (.ycm)</option>
                  <option value="both">同时输出两种格式</option>
                </select>
              </label>
              {([['version','模块版本'],['author','模块作者'],['description','模块说明']] as const).map(([key,label]) =>
                <label className="np-field" key={key}>{label}
                  <input type="text" maxLength={256} value={moduleOptions[key]} onChange={e => setModuleOptions({...moduleOptions,[key]:e.target.value})} />
                </label>)}
            </div>}
            {/* 项目路径 */}
            <div className="np-field">
              <label htmlFor={pathInputId}>项目路径：</label>
              <div className="np-path-row">
                <input
                  id={pathInputId}
                  type="text"
                  value={projectPath}
                  onChange={(e) => setProjectPath(e.target.value)}
                  placeholder="选择项目保存位置..."
                  spellCheck={false}
                />
                <button type="button" onClick={handleBrowse} aria-label="浏览项目保存位置"><DialogIcon name="folder" />浏览</button>
              </div>
            </div>
          </div>
        </div>

        <div className="np-dialog-footer">
          <button type="button" className="np-btn np-btn-secondary" onClick={onClose} aria-label="取消创建项目">
            取消
          </button>
          <button type="button" className="np-btn np-btn-primary" onClick={handleConfirm} disabled={!projectName.trim() || !projectPath.trim() || !providerReady} aria-label="确认创建项目">
            创建项目
          </button>
        </div>
      </div>
    </div>
  )
}

export default NewProjectDialog
