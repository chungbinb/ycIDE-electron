import { acceptBlocks, reviewChanges } from '../../../../shared/changeReview'
import { ReviewDialog } from '../ChangeReview/ReviewDialog'
import { useConversations, type PanelMode } from './useConversations'
import { ChatTimeline } from './ChatTimeline'
import { localizeToolLog, toolSummary } from '../../../../shared/aiLanguage'
import { useApprovals, usePastedImages } from './useComposer'
import type { OpenCodeEvent, OpenCodeToolResult } from '../../../../shared/openCode'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { useTabWindows } from '../Editor/useTabWindows'
import { collectAIModels } from '../../../../shared/plugin/aiContributions'
import { communityModel } from '../../../../shared/communityAccount'
import { ComposerQuota } from '../CommunityAccount/Quota'
import { modelOptionsFor } from '../CommunityAccount/models'
import { useEnabledManifests } from '../../workbench/commands'
import type { AIPermission, AIChatMessage, AICustomModelConfig, AIEditResult, AISupportedModel } from '../../../../shared/ai'
import { DEFAULT_IDE_SETTINGS, resolveIDESettings } from '../../../../shared/settings'
import type { IDESettings } from '../../../../shared/settings'
import type { FileProblem } from '../OutputPanel/OutputPanel'
import Icon from '../Icon/Icon'
import './AIAssistantPanel.css'

const AI_PANEL_MIN_WIDTH = 280
const AI_PANEL_MAX_WIDTH = 800

type EditChangeSummary = {
  filePath: string
  fileName: string
  preview?: { line:number; title:string; before:string; after:string }[]
  addedLines: number
  deletedLines: number
  applied: boolean
}


type AgentTaskResult = {
  ok: boolean
  logs: string[]
  finalMessage?: string
  error?: string
  primaryEdit?: {
    filePath: string
    addedLines: number
    deletedLines: number
  }
}

const keepAssistantActive = (): void => { /* 助手只有一个页面，无需切换编辑器焦点。 */ }
const assistantTab = [{ id: 'assistant', label: 'AI 助手' }]
const modes = [
  { id: 'chat', label: '问答', title: '想了解什么？' },
  { id: 'edit', label: '编辑', title: '要修改哪些代码？' },
  { id: 'plan', label: '计划', title: '接下来要做什么？' },
  { id: 'agent', label: 'Agent', title: '交给我什么任务？' },
] as const

interface AIAssistantPanelProps {
  libraryDraft?:string
  consumeDraft?:()=>void
  popupRef?: React.MutableRefObject<Window | null>
  model: AISupportedModel
  customModels: AICustomModelConfig[]
  activeFilePath: string | null
  activeFileLabel: string | null
  problems?: FileProblem[]
  placement?: 'left' | 'right'
  workbenchSidebarWidth?: number
  // 当前项目目录：聊天记录按项目持久化（.ycide-ai-chat.json），切换项目自动换档
  projectDir?: string | null
  ideContext?: string
  aiFontFamily?: string
  aiFontSize?: number
  onModelChange: (model: AISupportedModel, persist?: boolean) => void
  onSettingsSync?: (partial: Partial<IDESettings>) => void
  onChat: (messages: AIChatMessage[]) => Promise<{ ok: boolean; message: string; error?: string }>
  onChatStream?: (messages: AIChatMessage[], onDelta: (delta: string) => void) => Promise<{ ok: boolean; message: string; error?: string }>
  onRequestEdit: (instruction: string, targetFilePath: string, images?: string[]) => Promise<AIEditResult>
  onRequestEditStream?: (instruction: string, targetFilePath: string, onDelta: (delta: string) => void, onReasoning?: (delta: string) => void, images?: string[]) => Promise<AIEditResult>
  onApplyEdit: (result: AIEditResult, overrideContent?: string) => Promise<boolean>
  onUndoEdit: (result: AIEditResult) => Promise<boolean>
  getAppliedEdit: (filePath: string) => AIEditResult | null
  onKeepEdit: (filePath: string) => void
  onLocateEdit: (filePath: string, line: number) => Promise<void>
  onCancelRunning?: () => void
  resume?: { dir: string; goal: string; engine: string; images: string[] } | null
  onResumeConsumed?: () => void
  onOpenCodeTool?: (dir: string, name: string, args: Record<string, string>, goal?: string, images?: string[]) => Promise<OpenCodeToolResult>
  onAgentTask: (
    goal: string,
    permission: AIPermission,
    confirm: (title: string, detail: string) => Promise<boolean>,
    images: string[],
    signal: AbortSignal,
    onLog?: (line: string) => void,
    onToolTrace?: (trace: { id: string; tool: string; ok: boolean; args: string; result: string }) => void,
  ) => Promise<AgentTaskResult>
}

function setCssVars(element: HTMLElement | null, vars: Record<string, string>): void {
  if (!element) return
  for (const [name, value] of Object.entries(vars)) {
    element.style.setProperty(name, value)
  }
}

function editSummary(result: AIEditResult): EditChangeSummary {
  const { blocks, after } = reviewChanges(result.filePath, result.originalContent, result.proposedContent)
  return {
    filePath: result.filePath,
    fileName: getFileName(result.filePath),
    preview: blocks.slice(0, 8).map(b => ({
      line: Math.max(1, Math.min(after.length, b.newAt + 1)),
      title: b.title,
      before: b.removed[0]?.trim().slice(0, 240) ?? '',
      after: b.added[0]?.trim().slice(0, 240) ?? '',
    })),
    addedLines: blocks.reduce((sum,b) => sum + b.added.length, 0),
    deletedLines: blocks.reduce((sum,b) => sum + b.removed.length, 0),
    applied: true,
  }
}

function getFileName(pathOrLabel: string): string {
  const normalized = (pathOrLabel || '').replace(/\\/g, '/')
  const segments = normalized.split('/').filter(Boolean)
  return segments[segments.length - 1] || pathOrLabel
}

function AIAssistantPanel(props: AIAssistantPanelProps): React.JSX.Element {
  const windows = useTabWindows(assistantTab, 'assistant', keepAssistantActive)
  const popup = windows.floating.get('assistant')?.popup
  const { popupRef } = props
  useLayoutEffect(() => {
    if (!popupRef) return
    popupRef.current = popup ?? null
    return () => { popupRef.current = null }
  }, [popup, popupRef])
  return <ProjectConversations key={props.projectDir} {...props} windows={windows} />
}

type ProjectProps = AIAssistantPanelProps & { windows: ReturnType<typeof useTabWindows> }

function ProjectConversations(props: ProjectProps) {
  const [initialMode] = useState<PanelMode>(() => {
    const v = localStorage.getItem('ycide.aiPanel.mode.v1')
    return v === 'edit' || v === 'plan' || v === 'agent' ? v : 'chat'
  })
  const conversations = useConversations(props.projectDir, initialMode)
  const [sidebar, setSidebar] = useState(false)
  const drafts = useRef(new Map<string, Record<PanelMode, string>>())
  const [runtimeReady, setRuntimeReady] = useState(false)
  const enabled = useEnabledManifests().some(m => m.id === 'ycide.agent-opencode' && m.builtin)
  useEffect(() => {
    if (enabled) void window.api?.ai?.openCodeAvailable?.().then(setRuntimeReady).catch(() => setRuntimeReady(false))
  }, [enabled])
  if (!conversations.current) return <aside className="ai-panel" role="status">{conversations.error || '正在加载会话…'}</aside>
  return <ConversationPanel key={conversations.current.id} {...props} conversations={conversations}
    sidebar={sidebar} setSidebar={setSidebar} drafts={drafts.current} available={enabled && runtimeReady} />
}

function AssistantDivider({ placement, width, sessions }: {
  placement: 'left' | 'right'
  width: number
  sessions?: boolean
}) {
  const changeLayout = useUiLayoutStore(s => s.changeLayout)
  const drag = useRef<{ x: number, width: number, pointer: number } | null>(null)
  const min = sessions ? 180 : AI_PANEL_MIN_WIDTH
  const max = sessions ? 480 : AI_PANEL_MAX_WIDTH
  const direction = placement === 'right' ? -1 : 1
  const resize = (value: number) => {
    const next = Math.min(max, Math.max(min, Math.round(value)))
    changeLayout(sessions ? { sessionsWidth: next } : { aiWidth: next })
  }
  const reset = () => resize(sessions ? 240 : 420)
  const cancel = () => {
    if (drag.current) resize(drag.current.width)
    drag.current = null
  }
  return <div
    className={`ai-panel-resizer${placement === 'left' ? ' ai-panel-resizer-right' : ''}`}
    role="separator" aria-label={sessions ? '调整会话记录宽度' : '调整 AI 面板宽度'}
    aria-orientation="vertical" tabIndex={0} aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
    title="左右方向键调整宽度，双击或 Enter 复位"
    onDoubleClick={reset}
    onPointerDown={e => {
      if (e.button !== 0 || !e.isPrimary) return
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x: e.screenX, width, pointer: e.pointerId }
    }}
    onPointerMove={e => {
      const start = drag.current
      if (start?.pointer === e.pointerId) resize(start.width + direction * (e.screenX - start.x))
    }}
    onPointerCancel={cancel}
    onLostPointerCapture={() => { drag.current = null }}
    onPointerUp={() => { drag.current = null }}
    onKeyDown={e => {
      if (e.key === 'Escape' && drag.current) cancel()
      else if (e.key === 'Enter') reset()
      else if (e.key === 'Home') resize(min)
      else if (e.key === 'End') resize(max)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        resize(width + direction * (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 32 : 8))
      } else return
      e.preventDefault()
      e.stopPropagation()
    }}
  />
}

function ConversationPanel({
  windows, conversations, sidebar, setSidebar, drafts, available, libraryDraft, consumeDraft,
  model,
  customModels,
  activeFilePath,
  activeFileLabel,
  problems,
  placement = 'right',
  workbenchSidebarWidth = 0,
  projectDir,
  ideContext,
  aiFontFamily,
  aiFontSize,
  onModelChange,
  onSettingsSync,
  onChat,
  onChatStream,
  onRequestEdit,
  onRequestEditStream,
  onApplyEdit,
  onUndoEdit,
  getAppliedEdit,
  onKeepEdit,
  onLocateEdit,
  onCancelRunning,
  onOpenCodeTool, resume, onResumeConsumed,
  onAgentTask,
}: ProjectProps & {
  conversations: ReturnType<typeof useConversations>
  drafts: Map<string, Record<PanelMode, string>>
  available: boolean
  sidebar: boolean
  setSidebar: (open: boolean) => void
}): React.JSX.Element {
  const { floating, detach, dock, gestures } = windows
  const popup = floating.get('assistant')?.popup
  const current = conversations.current!
  const quickPrompts = useUiLayoutStore(s => {
    const finish = s.skin?.definition.style?.finish
    return finish === 'studio' || finish === 'islands'
  })
  const inlineReview = useUiLayoutStore(s=>s.skin?.definition.editor?.inlineReview)
  const panelWidth = useUiLayoutStore(s=>s.layout.aiWidth)
  const sessionWidth = useUiLayoutStore(s=>s.layout.sessionsWidth)
  const showPanel = useUiLayoutStore(s=>s.showAIPanel)
  const dockRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const body = dockRef.current?.closest<HTMLElement>('.app-body')
    if (!body || popup || !sidebar || !showPanel) return
    const contentMin = workbenchSidebarWidth + 360
    body.style.setProperty('--ai-content-min', contentMin + 'px')
    const activityWidth = body.querySelector<HTMLElement>('.activity-bar')?.offsetWidth ?? 0
    const required = contentMin + activityWidth + panelWidth + sessionWidth
    if (required > body.clientWidth) window.api.window.ensureWorkspaceWidth(required, placement)
    return () => { body.style.removeProperty('--ai-content-min') }
  }, [popup, sidebar, placement, workbenchSidebarWidth, panelWidth, sessionWidth,showPanel])

  const mode = current.mode
  const setMode = (m: PanelMode): void => {
    conversations.setMode(m)
    try { localStorage.setItem('ycide.aiPanel.mode.v1', m) } catch {}
  }
  const [chatInput, setChatInput] = useState(drafts.get(current.id)?.chat ?? '')
  const [editInput, setEditInput] = useState(drafts.get(current.id)?.edit ?? '')
  const [planInput, setPlanInput] = useState(drafts.get(current.id)?.plan ?? '')
  const [agentInput, setAgentInput] = useState(drafts.get(current.id)?.agent ?? '')
  useLayoutEffect(() => {
    drafts.set(current.id, { chat: chatInput, edit: editInput, plan: planInput, agent: agentInput })
  }, [current.id, drafts, chatInput, editInput, planInput, agentInput])
  const receivedDraft = useRef('')
  useEffect(()=>{
    if (!libraryDraft) {receivedDraft.current='';return}
    if (receivedDraft.current===libraryDraft) return
    receivedDraft.current=libraryDraft
    setMode('chat')
    setChatInput(previous=>previous ? previous+'\n\n'+libraryDraft : libraryDraft)
    consumeDraft?.()
  },[libraryDraft,consumeDraft])
  const { chat: chatHistory, plan: planHistory, agent: agentHistory, edit: editMessages } = current
  const setChatHistory = conversations.update('chat')
  const setPlanHistory = conversations.update('plan')
  const setAgentHistory = conversations.update('agent')
  const setEditMessages = conversations.update('edit')
  const [pendingEdit, setPendingEdit] = useState<AIEditResult | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewFiles, setReviewFiles] = useState<AIEditResult[]>([])
  const [activeStart, setActiveStart] = useState<number | null>(null)
  const timing = useRef<{ startedAt: number; update: typeof setAgentHistory } | null>(null)
  const startTiming = (kind: PanelMode) => {
    const startedAt = Date.now()
    const update = { chat: setChatHistory, plan: setPlanHistory, agent: setAgentHistory, edit: setEditMessages }[kind]
    timing.current = { startedAt, update }
    setActiveStart(startedAt)
    return startedAt
  }
  const finishTiming = useCallback((stopped = false) => {
    const current = timing.current
    if (!current) return
    timing.current = null
    setActiveStart(null)
    const elapsedMs = Math.max(0, Date.now() - current.startedAt)
    current.update(prev => prev.map(item => item.startedAt === current.startedAt ? { ...item, elapsedMs, stopped } : item))
  }, [])
  const [editBusy, setEditBusy] = useState(false)
  const [editApplying, setEditApplying] = useState(false)
  const [agentRunning, setAgentRunning] = useState(false)
  // Agent 当前进行中的活动（如「正在编辑 xx…」），显示在执行状态行里；由流式日志驱动
  const [agentActivity, setAgentActivity] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [permission, setPermission] = useState<AIPermission>('ask')
  useEffect(() => { setPermission('ask') }, [projectDir])
  const nativeTask = useRef<AbortController | null>(null)
  const { approval, ask, cancel, respond } = useApprovals()
  const attachments = usePastedImages(mode, projectDir, setStatus)
  const { images } = attachments
  const withImagePrompt = (text: string) => text.trim() || (images.length ? '请分析所附图片。' : '')
  const [busy, setBusy] = useState(false)

  const [editChangeSummary, setEditChangeSummary] = useState<EditChangeSummary | null>(null)
  const [showModelConfig, setShowModelConfig] = useState(false)
  const [configModel, setConfigModel] = useState<AISupportedModel>(model)
  const [configDeepseekKey, setConfigDeepseekKey] = useState('')
  const [configGlmKey, setConfigGlmKey] = useState('')
  const [configCustomModels, setConfigCustomModels] = useState<AICustomModelConfig[]>([])
  const [configBusy, setConfigBusy] = useState(false)
  const [configStatus, setConfigStatus] = useState<string | null>(null)
  const runIdCounterRef = useRef(0)
  const activeRunIdRef = useRef<number | null>(null)
  const canceledRunIdsRef = useRef<Set<number>>(new Set())

  // 模型列表：插件贡献的 aiProviders（内置 DeepSeek / GLM 也是插件）+ 用户自定义模型
  const pluginManifests = useEnabledManifests()
  const [engine, setEngine] = useState(() => localStorage.getItem('ycide.ai.engine') || 'opencode')
  const useOpenCode = available && engine === 'opencode'
  const currentTask = useRef<string | null>(null)
  const toolHandler = useRef(onOpenCodeTool)
  toolHandler.current = onOpenCodeTool
  const [readyPlan, setReadyPlan] = useState('')
  const [activity, setActivity] = useState('')
  useEffect(() => {
    setReadyPlan('')
    return () => {
      if (nativeTask.current || currentTask.current) finishTiming(true)
      if (nativeTask.current) {
        nativeTask.current.abort()
        setAgentRunning(false)
        setBusy(false)
      }
      cancel()
      if (currentTask.current) { setBusy(false); setActivity('') }
      currentTask.current = null
      window.api?.ai?.openCodeStop?.()
    }
  }, [projectDir, useOpenCode, model, cancel, finishTiming])
  const pluginModels = useMemo(() => collectAIModels(pluginManifests), [pluginManifests])
  const pluginModelIds = pluginModels.filter(m => !communityModel(m.id)).map(m => m.id)
  const hostedModel = communityModel(model)
  const fallbackModel = pluginModelIds.includes(DEFAULT_IDE_SETTINGS.aiModel)
    ? DEFAULT_IDE_SETTINGS.aiModel
    : pluginModelIds[0]
  const modelOptions = useMemo(() => modelOptionsFor(pluginModels, customModels || [], !!window.api?.account?.supportsAI),
    [customModels, pluginModels])

  const resolvedEditTarget = activeFilePath || ''

  useEffect(() => {
    setReviewOpen(false)
    setReviewFiles([])
    setPendingEdit(null)
    setEditChangeSummary(null)
  }, [current.id, projectDir])

  const composerValue = mode === 'chat'
    ? chatInput
    : mode === 'edit'
      ? editInput
      : mode === 'plan'
        ? planInput
        : agentInput
  const primaryActionLabel = mode === 'chat'
    ? '发送'
    : mode === 'edit'
      ? '生成 DIFF'
      : mode === 'plan'
        ? '生成计划'
        : '执行 Agent'
  const composerPlaceholder = mode === 'chat'
    ? '输入你的问题...'
    : mode === 'edit'
      ? '描述你要对当前文件做的修改...'
      : mode === 'plan'
        ? '输入你的目标，生成结构化执行计划...'
        : '输入你的目标，Agent 将自动拆解并执行可执行步骤...'
  const composerAriaLabel = mode === 'chat'
    ? '聊天输入'
    : mode === 'edit'
      ? '编辑指令'
      : mode === 'plan'
        ? '计划指令'
        : 'Agent 任务指令'
  const canSend = !attachments.reading && (composerValue.trim().length > 0 || images.length > 0)

  const composerRef = useRef<HTMLTextAreaElement>(null)

  // 聊天区自动跟随最新输出：流式追加时若用户本就贴在底部（阈值 48px）则滚到底，
  // 手动上翻阅读历史时不打扰；用户滚回底部后恢复跟随。四个模式的 .ai-chat-log
  // 互斥挂载，共用一个 ref。切换模式（容器重挂）后重新贴底。
  const chatLogRef = useRef<HTMLDivElement | null>(null)
  const chatLogPinnedRef = useRef(true)
  const scrollTop = useRef(0)
  const handleChatLogScroll = useCallback((): void => {
    const el = chatLogRef.current
    if (!el) return
    scrollTop.current = el.scrollTop
    chatLogPinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }, [])
  useLayoutEffect(() => {
    chatLogPinnedRef.current = true
  }, [mode])
  // 无依赖数组：任何一次渲染（含流式 delta 更新最后一条消息）后都检查贴底状态并跟随；
  // 已在底部时赋值是无操作，开销可忽略
  useLayoutEffect(() => {
    const el = chatLogRef.current
    if (el && chatLogPinnedRef.current) el.scrollTop = el.scrollHeight
  })
  const autoResizeComposer = useCallback((): void => {
    const el = composerRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  useLayoutEffect(() => {
    if (chatLogRef.current && !chatLogPinnedRef.current) chatLogRef.current.scrollTop = scrollTop.current
    if (popup) composerRef.current?.focus()
    const host = popup ?? window
    host.addEventListener('resize', autoResizeComposer)
    return () => host.removeEventListener('resize', autoResizeComposer)
  }, [popup, autoResizeComposer])
  useLayoutEffect(() => { autoResizeComposer() }, [composerValue, aiFontSize, autoResizeComposer, popup, panelWidth])

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key !== 'Enter' || e.shiftKey) return
    if ((e.nativeEvent as KeyboardEvent).isComposing) return
    e.preventDefault()
    if (!canSend || busy) return
    if (mode === 'chat') {
      void handleSendChat()
      return
    }
    if (mode === 'edit') {
      void handleGenerateEdit()
      return
    }
    if (mode === 'plan') {
      void handleGeneratePlan()
      return
    }
    void handleRunAgent()
  }

  const beginRun = (): number => {
    const runId = ++runIdCounterRef.current
    activeRunIdRef.current = runId
    canceledRunIdsRef.current.delete(runId)
    return runId
  }

  const isRunCanceled = (runId: number): boolean => canceledRunIdsRef.current.has(runId)

  const finishRun = (runId: number): void => {
    canceledRunIdsRef.current.delete(runId)
    if (activeRunIdRef.current === runId) {
      finishTiming()
      activeRunIdRef.current = null
    }
  }

  const handleStopRunning = (): void => {
    finishTiming(true)
    nativeTask.current?.abort()
    cancel()
    const activeRunId = activeRunIdRef.current
    if (activeRunId !== null) {
      canceledRunIdsRef.current.add(activeRunId)
      activeRunIdRef.current = null
    }
    if (currentTask.current) {
      currentTask.current = null
      window.api.ai.openCodeStop()
      setActivity('')
    }
    onCancelRunning?.()
    setBusy(false)
    setEditBusy(false)
    setEditApplying(false)
    setAgentRunning(false)
    setStatus('已停止当前 AI 任务。')
  }

  const handleSendChat = async (): Promise<void> => {
    const prompt = withImagePrompt(chatInput)
    if (!prompt || busy) return
    const runId = beginRun()
    const startedAt = startTiming(mode)

    const nextHistory = [...chatHistory, { role: 'user' as const, content: prompt, images, startedAt }]
    setChatHistory([...nextHistory, { role: 'assistant', content: '' }])
    attachments.clear()
    setChatInput('')
    setBusy(true)
    setStatus(null)

    const problemsContext = (problems && problems.length > 0)
      ? '\n\n当前问题面板的诊断信息:\n' + problems.map(p => {
        const loc = p.file ? `${p.file} 行${p.line}:${p.column}` : `行${p.line}:${p.column}`
        return `  [${p.severity}] ${loc} - ${p.message}`
      }).join('\n')
      : ''

    const ideInfo = ideContext ? `\n\n当前 IDE 环境信息:\n${ideContext}` : ''

    const ycideIntro = [
      '\n\n关于 ycIDE：',
      'ycIDE 是基于 Electron + React + TypeScript 的易承语言集成开发环境。',
      '已完成功能：自定义数据类型/全局变量/常量表/资源/DLL命令编辑器、AI代码助手、自定义主题、自定义字体、无障碍(Accessibility)支持（WAI-ARIA地标角色、键盘导航、屏幕阅读器支持、焦点管理、axe-core自动化测试）。',
      '开发中功能：调试器集成、编译输出优化、会员系统、插件系统、快捷键自定义。',
    ].join('\n')

    const messages: AIChatMessage[] = [
      { role: 'system', content: `你是 ycIDE 的 AI 助手。请用简洁、可执行的中文回答。当用户询问 ycIDE 自身功能时，请基于以下信息回答，不要猜测。${ycideIntro}${ideInfo}${problemsContext}` },
      ...nextHistory.map((item, i) => ({ role: item.role, content: item.content, images: i === nextHistory.length - 1 ? images : undefined })),
    ]

    const appendAssistantDelta = (delta: string): void => {
      if (!delta || isRunCanceled(runId)) return
      setChatHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: `${next[i].content}${delta}` }
            return next
          }
        }
        return [...next, { role: 'assistant', content: delta }]
      })
    }

    const result = onChatStream
      ? await onChatStream(messages, appendAssistantDelta)
      : await onChat(messages)

    if (isRunCanceled(runId)) {
      finishRun(runId)
      return
    }

    if (!result.ok) {
      setChatHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: result.error || '聊天请求失败。' }
            return next
          }
        }
        return [...next, { role: 'assistant', content: result.error || '聊天请求失败。' }]
      })
      setStatus(result.error || '聊天请求失败。')
      setBusy(false)
      finishRun(runId)
      return
    }

    if (!onChatStream) {
      setChatHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: result.message }
            return next
          }
        }
        return [...next, { role: 'assistant', content: result.message }]
      })
    }
    setBusy(false)
    finishRun(runId)
  }

  const selectReview = (edit?: AIEditResult) => {
    setPendingEdit(edit ?? null)
    setEditChangeSummary(edit ? editSummary(edit) : null)
  }
  const finishReview = () => {
    const remaining = reviewFiles.filter(edit => edit.filePath !== pendingEdit?.filePath)
    setReviewFiles(remaining)
    selectReview(remaining[0])
  }

  const runOpenCode = async (kind: 'plan' | 'agent', prompt: string, resumedImages?: string[]): Promise<void> => {
    if (busy || !prompt.trim()) return
    if (mode === kind) attachments.clear()
    const taskImages = resumedImages ?? (mode === kind ? images : [])
    const id = crypto.randomUUID()
    currentTask.current = id
    const history = kind === 'plan' ? setPlanHistory : setAgentHistory
    if (kind === 'plan') { setPlanInput(''); setReadyPlan('') }
    else setAgentInput('')
    setMode(kind)
    setBusy(true)
    setStatus(null)
    setActivity('正在连接 OpenCode…')
    const startedAt = startTiming(kind)
    history(prev => [...prev, { role: 'user', content: prompt, images: taskImages, startedAt }, { role: 'assistant', content: '' }])
    const append = (text: string) => history(prev => {
      const last = prev[prev.length - 1]
      if (!last || last.role !== 'assistant') return prev
      return [...prev.slice(0, -1), { ...last, content: last.content + text }]
    })
    // Keep snapshots inside the workbench. Only tool status goes back to the agent.
    const edited = new Set<string>()
    const dispose = window.api.on('ai:openCodeEvent', raw => {
      const event = raw as OpenCodeEvent
      if (event.id !== id || currentTask.current !== id) return
      if (event.type === 'text') { setActivity('OpenCode 正在回复…'); append(event.text) }
      if (event.type === 'activity') setActivity(event.text)
      if (event.type === 'approval') {
        void ask(event.title, event.detail).then(allowed => {
          if (currentTask.current === id) window.api.ai.openCodeResult(event.callId, { ok: true, data: allowed })
        })
      }
      if (event.type === 'tool') {
        const { callId, name, args } = event
        void (async () => {
          let result: OpenCodeToolResult
          try {
            if (!toolHandler.current) throw new Error('当前工作台不支持项目工具。')
            result = await toolHandler.current(projectDir || '', name, args, prompt, taskImages)
          } catch (error) { result = { ok: false, data: String(error) } }
          if (currentTask.current !== id) return
          if (kind === 'agent') {
            if (result.ok && args.path && ['edit_source','add_event','set_property','add_control'].includes(name)) {
              edited.add(args.path)
            }
            const trace = { id: callId, tool: name, ok: result.ok, args: JSON.stringify(args).slice(0, 2000), result: JSON.stringify(result.data ?? null).slice(0, 2000) }
            setAgentHistory(prev => {
              const last = prev[prev.length - 1]
              const entries = last?.role === 'assistant' && !last.toolTrace && !last.content.trim() ? prev.slice(0, -1) : prev
              return [...entries, { role: 'assistant', content: toolSummary(name, result.ok), toolTrace: trace }, { role: 'assistant', content: '' }]
            })
          }
          window.api.ai.openCodeResult(callId, result)
        })()
      }
    })
    try {
      const context = activeFileLabel ? '当前编辑文件：' + getFileName(activeFileLabel) + '\n' : ''
      const result = await window.api.ai.openCode({ id, conversationId: current.id, model, permission, mode: kind, projectDir: projectDir || '', prompt: context + prompt, images: taskImages })
      if (currentTask.current === id && result.ok && kind === 'plan') setReadyPlan(result.message)
      if (currentTask.current === id && !result.ok) append('\n' + (result.error || 'OpenCode 任务失败。'))
    } catch (error) {
      if (currentTask.current === id) append(String(error))
    } finally {
      dispose()
      if (currentTask.current === id) {
        if (edited.size) {
          const files = [...edited].map(getAppliedEdit).filter((edit): edit is AIEditResult => !!edit)
          setReviewFiles(files)
          selectReview(files[0])
        }
        finishTiming()
        cancel()
        currentTask.current = null
        setActivity('')
        setBusy(false)
      }
    }
  }

  const handleGeneratePlan = async (): Promise<void> => {
    if (useOpenCode) return runOpenCode('plan', withImagePrompt(planInput))
    const prompt = withImagePrompt(planInput)
    if (!prompt || busy) return
    const runId = beginRun()
    const startedAt = startTiming(mode)

    const nextHistory = [...planHistory, { role: 'user' as const, content: prompt, images, startedAt }]
    attachments.clear()
    setPlanHistory([...nextHistory, { role: 'assistant', content: '' }])
    setPlanInput('')
    setBusy(true)
    setStatus(null)

    const problemsContext = (problems && problems.length > 0)
      ? '\n\n当前问题面板的诊断信息:\n' + problems.map(p => {
        const loc = p.file ? `${p.file} 行${p.line}:${p.column}` : `行${p.line}:${p.column}`
        return `  [${p.severity}] ${loc} - ${p.message}`
      }).join('\n')
      : ''
    const ideInfo = ideContext ? `\n\n当前 IDE 环境信息:\n${ideContext}` : ''
    const fileInfo = resolvedEditTarget
      ? `\n\n当前激活文件: ${resolvedEditTarget}`
      : '\n\n当前没有激活可编辑源码文件。'

    const messages: AIChatMessage[] = [
      {
        role: 'system',
        content: `你是 ycIDE 的 Plan 模式助手。请基于用户目标输出结构化执行计划，要求包含：目标、前置假设、执行步骤（编号）、风险与回退、验证清单。回复使用中文，格式用 Markdown。不要直接修改代码。${ideInfo}${fileInfo}${problemsContext}`,
      },
      ...nextHistory.map((item, i) => ({ role: item.role, content: item.content, images: i === nextHistory.length - 1 ? images : undefined })),
    ]

    const appendAssistantDelta = (delta: string): void => {
      if (!delta || isRunCanceled(runId)) return
      setPlanHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: `${next[i].content}${delta}` }
            return next
          }
        }
        return [...next, { role: 'assistant', content: delta }]
      })
    }

    const result = onChatStream
      ? await onChatStream(messages, appendAssistantDelta)
      : await onChat(messages)

    if (isRunCanceled(runId)) {
      finishRun(runId)
      return
    }

    if (!result.ok) {
      setPlanHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: result.error || '计划生成失败。' }
            return next
          }
        }
        return [...next, { role: 'assistant', content: result.error || '计划生成失败。' }]
      })
      setStatus(result.error || '计划生成失败。')
      setBusy(false)
      finishRun(runId)
      return
    }

    if (!onChatStream) {
      setPlanHistory((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'assistant') {
            next[i] = { ...next[i], content: result.message }
            return next
          }
        }
        return [...next, { role: 'assistant', content: result.message }]
      })
    }
    setBusy(false)
    finishRun(runId)
  }

  const resumed = useRef(false)
  useEffect(() => {
    if (!resume || resumed.current || projectDir !== resume.dir || busy) return
    if (resume.engine === 'opencode' && !available) return
    resumed.current = true
    onResumeConsumed?.()
    setMode('agent')
    const goal = '项目已新建并打开，请直接继续原任务，无需再次创建项目。原始要求：' + resume.goal
    if (resume.engine === 'opencode') void runOpenCode('agent', goal, resume.images)
    else void handleRunAgent(goal, resume.images)
  }, [resume, available, projectDir, busy])

  const handleRunAgent = async (continuedGoal?: string, taskImages = images): Promise<void> => {
    if (!continuedGoal && useOpenCode) return runOpenCode('agent', withImagePrompt(agentInput))
    const goal = continuedGoal ?? withImagePrompt(agentInput)
    if (!goal || busy) return
    const runId = beginRun()
    const startedAt = startTiming(mode)

    attachments.clear()
    setAgentInput('')
    setAgentRunning(true)
    setAgentActivity(null)
    setReviewFiles([])
    setBusy(true)
    setStatus(null)
    setPendingEdit(null)

    setAgentHistory(prev => [
      ...prev,
      { role: 'user', content: goal, images: taskImages, startedAt },
    ])

    const streamedLogSet = new Set<string>()
    const controller = new AbortController()
    nativeTask.current = controller
    const result = await onAgentTask(goal, permission, ask, taskImages, controller.signal, (line) => {
      if (!line || isRunCanceled(runId)) return
      streamedLogSet.add(line)
      setAgentHistory(prev => [...prev, { role: 'assistant', content: localizeToolLog(line), logTool: /^工具 ([a-z_]+)/.exec(line)?.[1] }])
      // edit_file 开始时执行状态行带上目标文件（「正在编辑 xx…」），完成/失败日志到达即清除
      if (/^工具 edit_file：正在编辑 /.test(line)) {
        setAgentActivity(line.replace(/^工具 edit_file：/, ''))
      } else if (/^工具 edit_file/.test(line)) {
        setAgentActivity(null)
      }
    }, (trace) => {
      if (!trace || isRunCanceled(runId)) return
      setAgentHistory(prev => {
        let from = prev.length
        while (from > 0 && prev[from - 1].logTool === trace.tool) from--
        const logs = prev.slice(from).map(item => item.content)
        return [...prev.slice(0, from), {
          role: 'assistant', content: toolSummary(trace.tool, trace.ok), toolTrace: { ...trace, logs },
        }]
      })
    })
    if (nativeTask.current === controller) nativeTask.current = null
    if (isRunCanceled(runId) || controller.signal.aborted) {
      finishRun(runId)
      return
    }
    const logEntries = (result.logs || []).filter(Boolean)
    const remainingLogs = logEntries.filter(line => !streamedLogSet.has(line))
    if (remainingLogs.length > 0) {
      setAgentHistory(prev => [...prev, ...remainingLogs.map(content => ({ role: 'assistant' as const, content: localizeToolLog(content) }))])
    }
    if (result.finalMessage) {
      const finalMessage = result.finalMessage
      setAgentHistory(prev => [...prev, { role: 'assistant', content: finalMessage }])
    }
    if (result.primaryEdit) {
      const applied = getAppliedEdit(result.primaryEdit.filePath)
      setPendingEdit(applied)
      setEditChangeSummary(applied ? editSummary(applied) : {
        filePath: result.primaryEdit.filePath,
        fileName: getFileName(result.primaryEdit.filePath),
        addedLines: result.primaryEdit.addedLines,
        deletedLines: result.primaryEdit.deletedLines,
        applied: true,
      })
    } else {
      setEditChangeSummary(null)
    }
    if (!result.ok) {
      const errorMessage = result.error || 'Agent 执行失败。'
      const hasSameErrorInLogs = logEntries.some(line => line.includes(errorMessage))
      if (!result.finalMessage && !hasSameErrorInLogs) {
        setAgentHistory(prev => [...prev, { role: 'assistant', content: errorMessage }])
      }
      setStatus(null)
    }
    setAgentRunning(false)
    setBusy(false)
    finishRun(runId)
  }

  const handleGenerateEdit = async (): Promise<void> => {
    const instruction = withImagePrompt(editInput)
    if (!instruction || busy) return
    if (!resolvedEditTarget) {
      setStatus('请先在编辑器中激活一个可编辑文件。')
      return
    }
    const runId = beginRun()
    const startedAt = startTiming(mode)

    attachments.clear()
    setEditInput('')
    setEditMessages(prev => [...prev, { role: 'user', content: instruction, images, startedAt }])
    setEditBusy(true)
    setReviewFiles([])
    setEditApplying(false)
    setBusy(true)
    setStatus(null)
    setPendingEdit(null)

    // 添加一个空的 assistant 思考消息用于流式追加（reasoning 无气泡展示）
    let streamingIdx = -1
    setEditMessages(prev => {
      streamingIdx = prev.length
      return [...prev, { role: 'assistant', kind: 'reasoning', content: '' }]
    })

    let hasReasoningContent = false

    const appendReasoningDelta = (delta: string): void => {
      if (!delta || isRunCanceled(runId)) return
      hasReasoningContent = true
      setEditMessages(prev => {
        if (streamingIdx < 0 || streamingIdx >= prev.length) return prev
        const next = [...prev]
        next[streamingIdx] = { ...next[streamingIdx], content: next[streamingIdx].content + delta }
        return next
      })
    }

    const appendContentDelta = (_delta: string): void => {
      if (isRunCanceled(runId)) return
      // content delta 是 JSON 文本，不适合展示
      // 如果没有 reasoning 内容，至少显示在思考
      if (!hasReasoningContent) {
        setEditMessages(prev => {
          if (streamingIdx < 0 || streamingIdx >= prev.length) return prev
          const current = prev[streamingIdx]
          if (current.content === '') {
            const next = [...prev]
            next[streamingIdx] = { ...next[streamingIdx], content: '正在分析代码...' }
            return next
          }
          return prev
        })
      }
    }

    const result = onRequestEditStream
      ? await onRequestEditStream(instruction, resolvedEditTarget, appendContentDelta, appendReasoningDelta, images)
      : await onRequestEdit(instruction, resolvedEditTarget, images)

    if (isRunCanceled(runId)) {
      finishRun(runId)
      return
    }

    // 思考结束：自动收起思考过程条目
    setEditMessages(prev => {
      if (streamingIdx < 0 || streamingIdx >= prev.length) return prev
      const current = prev[streamingIdx]
      if (current.kind !== 'reasoning' || current.reasoningDone) return prev
      const next = [...prev]
      next[streamingIdx] = { ...current, reasoningDone: true }
      return next
    })

    // AI 返回完成，进入应用阶段
    setEditApplying(true)
    setEditBusy(false)

    setPendingEdit(result)
    if (!result.ok) {
      // 清除流式消息或更新为错误
      setEditMessages(prev => {
        const next = [...prev]
        if (streamingIdx >= 0 && streamingIdx < next.length && !next[streamingIdx].content) {
          next.splice(streamingIdx, 1)
        }
        return [...next, { role: 'assistant', content: result.error || '编辑建议生成失败。' }]
      })
      setEditChangeSummary(null)
    } else {
      const applied = await onApplyEdit(result)
      if (applied) {
        setEditChangeSummary(editSummary(result))
        // 追加编辑结果摘要
        setEditMessages(prev => [...prev, { role: 'assistant', content: result.summary || '编辑已应用。' }])
        setStatus(null)
      } else {
        setEditMessages(prev => [...prev, { role: 'assistant', content: '编辑建议生成成功，但自动应用失败。' }])
        setEditChangeSummary(null)
      }
    }
    setEditApplying(false)
    setBusy(false)
    finishRun(runId)
  }

  const handleUndoEdit = async (): Promise<void> => {
    if (!pendingEdit || !pendingEdit.ok || busy) return
    setBusy(true)
    const ok = await onUndoEdit(pendingEdit)
    if (ok) {
      finishReview()
      setStatus('已撤销该文件的 AI 编辑。')
    } else {
      setStatus('撤销失败，请检查文件状态。')
    }
    setBusy(false)
  }

  const normalizeCustomModelId = (raw: string, fallback: string): string => {
    const candidate = (raw || fallback)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
    return candidate || fallback
  }

  const openModelConfig = async (): Promise<void> => {
    setShowModelConfig(true)
    setConfigBusy(true)
    setConfigStatus(null)
    try {
      const settings = await window.api?.settings?.get()
      const resolved = resolveIDESettings(settings)
      setConfigModel(resolved.aiModel)
      setConfigDeepseekKey(resolved.aiDeepseekApiKey || '')
      setConfigGlmKey(resolved.aiGlmApiKey || '')
      setConfigCustomModels(resolved.aiCustomModels || [])
    } catch {
      setConfigStatus('读取模型配置失败，请稍后重试。')
    } finally {
      setConfigBusy(false)
    }
  }

  const addCustomModel = (): void => {
    setConfigCustomModels((prev) => {
      const index = prev.length + 1
      return [...prev, {
        id: `custom-${index}`,
        label: `自定义模型 ${index}`,
        endpoint: '',
        modelName: '',
        apiKey: '',
      }]
    })
  }

  const removeCustomModel = (id: string): void => {
    setConfigCustomModels((prev) => prev.filter(item => item.id !== id))
    setConfigModel((prev) => (prev === id ? (fallbackModel ?? DEFAULT_IDE_SETTINGS.aiModel) : prev))
  }

  const updateCustomModel = (id: string, patch: Partial<AICustomModelConfig>): void => {
    setConfigCustomModels((prev) => prev.map((item) => {
      if (item.id !== id) return item
      const next = { ...item, ...patch }
      if (patch.label !== undefined && !patch.id) {
        next.id = normalizeCustomModelId(next.label, item.id)
      }
      return next
    }))
  }

  const handleModelConfigSave = async (): Promise<void> => {
    if (configBusy) return
    setConfigBusy(true)
    setConfigStatus(null)
    try {
      const sanitizedCustomModels = configCustomModels
        .map((item, idx) => ({
          id: normalizeCustomModelId(item.id || item.label, `custom-${idx + 1}`),
          label: (item.label || '').trim(),
          endpoint: (item.endpoint || '').trim(),
          modelName: (item.modelName || '').trim(),
          apiKey: (item.apiKey || '').trim(),
        }))
        .filter(item => item.label && item.endpoint && item.modelName)

      const currentModelIsCustom = !!sanitizedCustomModels.find(item => item.id === configModel)
      const nextModel = pluginModelIds.includes(configModel) || currentModelIsCustom || (window.api.account.supportsAI && communityModel(configModel))
        ? configModel
        : (fallbackModel ?? sanitizedCustomModels[0]?.id ?? DEFAULT_IDE_SETTINGS.aiModel)

      const saved = await window.api?.settings?.save({
        aiModel: nextModel,
        aiDeepseekApiKey: configDeepseekKey.trim(),
        aiGlmApiKey: configGlmKey.trim(),
        aiCustomModels: sanitizedCustomModels,
      })
      const resolved = resolveIDESettings(saved)
      onModelChange(resolved.aiModel, false)
      onSettingsSync?.({
        aiModel: resolved.aiModel,
        aiDeepseekApiKey: resolved.aiDeepseekApiKey,
        aiGlmApiKey: resolved.aiGlmApiKey,
        aiCustomModels: resolved.aiCustomModels,
      })
      setConfigStatus('模型配置已保存。')
      setShowModelConfig(false)
    } catch {
      setConfigStatus('保存失败，请稍后重试。')
    } finally {
      setConfigBusy(false)
    }
  }

  const activeMode = modes.find(item => item.id === mode)!
  const history = { chat: chatHistory, edit: editMessages, plan: planHistory, agent: agentHistory }[mode]
  const prompts = popup ? history.filter(entry => entry.role === 'user') : []
  const panel = (
    <aside
      className={`ai-panel${popup ? ' ai-panel-expanded' : placement === 'left' ? ' ai-panel-left' : ''}`}
      aria-label="AI 助手面板"
      ref={(element) => setCssVars(element, {
        '--ai-panel-width': `${panelWidth}px`,
        '--ai-font-family': aiFontFamily || 'inherit',
        '--ai-font-size': aiFontSize ? `${aiFontSize}px` : 'inherit',
      })}
    >
      {!popup && <AssistantDivider placement={placement} width={panelWidth} />}
      <header className="ai-panel-header">
        {popup ? <div className="ai-panel-title">{activeMode.label}</div> : (
          <button type="button" className="ai-panel-title ai-drag-title" title="双击或拖动以分离窗口" {...gestures('assistant')}
            onClick={event => { if (event.detail === 0) detach('assistant') }}>
            <span>AI 助手</span>
          </button>
        )}
        {!popup && (
          <button type="button" className="ai-sessions-toggle" aria-label="会话记录"
            aria-expanded={sidebar} aria-controls={sidebar ? 'ai-conversation-list' : undefined}
            title={sidebar ? '收起会话记录' : '打开会话记录'} onClick={() => setSidebar(!sidebar)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d={placement === 'left' ? 'M10 4v16M6 8h1M6 12h1' : 'M14 4v16M17 8h1M17 12h1'} />
            </svg>
          </button>
        )}
        <button type="button" className="ai-window-action" onClick={() => popup ? dock('assistant') : detach('assistant')}
          title={popup ? '停靠到主窗口' : '在独立窗口打开 AI 助手'}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
            <path d={popup ? 'M3 4h18v16H3z M15 4v16' : 'M11 4H4v16h16v-7 M14 3h7v7 M21 3L11 13'} />
          </svg>
          {popup && '停靠到主窗口'}
        </button>
      </header>

      {mode === 'chat' && (
        <div className="ai-panel-section">
          <div className="ai-chat-log" role="log" aria-label="聊天记录" ref={chatLogRef} onScroll={handleChatLogScroll}>
            {chatHistory.length === 0 && (quickPrompts ? (
              <div className="studio-chat-start">
                <Icon name="module" size={44} />
                <strong>ycIDE 助手</strong>
                <small>选择一项填入提问，确认后发送</small>
                {[
                  ['优化代码', '找出耗时操作并给出优化建议'],
                  ['编写测试', '为这段代码设计测试用例，覆盖边界条件'],
                  ['排查错误', '分析错误原因并给出修复方案'],
                ].map(([name, prompt]) => (
                  <button type="button" key={name} onClick={() => {
                    setChatInput(value => value ? value + '\n' + prompt : prompt)
                    composerRef.current?.focus()
                  }}>
                    <b>{name}</b>
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            ) : <div className="ai-empty">{popup && <strong>{activeMode.title}</strong>}开始提问吧，聊天模式不会修改任何文件。</div>)}
            <ChatTimeline entries={chatHistory} activeStart={activeStart} />
          </div>
        </div>
      )}

      {mode === 'plan' && (
        <div className="ai-panel-section">
          <div className="ai-chat-log" role="log" aria-label="计划记录" ref={chatLogRef} onScroll={handleChatLogScroll}>
            {planHistory.length === 0 && <div className="ai-empty">{popup && <strong>{activeMode.title}</strong>}描述你的目标，Plan 模式会生成结构化执行计划。</div>}
            <ChatTimeline entries={planHistory} activeStart={activeStart} />
          </div>
        </div>
      )}

      {mode === 'agent' && (
        <div className="ai-panel-section">
          <div className="ai-chat-log" role="log" aria-label="Agent 执行记录" ref={chatLogRef} onScroll={handleChatLogScroll}>
            {agentHistory.length === 0 && <div className="ai-empty">{popup && <strong>{activeMode.title}</strong>}{projectDir ? '输入任务目标，Agent 模式会自动拆解步骤并尽量执行修改。' : '可以直接提问，也可以说“新建一个名为记事本的窗口项目”。'}</div>}
            <ChatTimeline entries={agentHistory} activeStart={activeStart} />
            {agentRunning && (
              <div className="ai-msg-status">{agentActivity || 'Agent 执行中'}<span className="ai-dots-anim" /></div>
            )}
          </div>
        </div>
      )}

      {mode === 'edit' && (
        <div className="ai-panel-section">
          <div className="ai-chat-log" role="log" aria-label="编辑记录" ref={chatLogRef} onScroll={handleChatLogScroll}>
            {editMessages.length === 0 && !editBusy && !editApplying && <div className="ai-empty">{popup && <strong>{activeMode.title}</strong>}描述你要对当前文件做的修改。</div>}
            <ChatTimeline entries={editMessages} activeStart={activeStart} />
            {(editBusy || editApplying) && (
              <div className="ai-msg-status">正在编辑 {activeFileLabel ? getFileName(activeFileLabel) : '文件'} 中<span className="ai-dots-anim" /></div>
            )}
          </div>
        </div>
      )}

      {inlineReview && (mode === 'edit' || mode === 'agent') && pendingEdit?.ok && !!editChangeSummary?.preview?.length && (
        <div className="ai-inline-review" role="group" aria-label="AI 修改预览">
          {editChangeSummary.preview.map((part, index) => (
            <button type="button" key={index} disabled={busy}
              onClick={() => void onLocateEdit(editChangeSummary.filePath, part.line).catch(() => setStatus('无法定位，请确认文件仍在工作区。'))}>
              <strong>源码第 {part.line} 行　{part.title || editChangeSummary.fileName}</strong>
              {part.before && <code className="removed">− {part.before}</code>}
              {part.after && <code className="added">+ {part.after}</code>}
            </button>
          ))}
        </div>
      )}
      {(mode === 'edit' || mode === 'agent') && editChangeSummary && (
        <div className="ai-change-bar" aria-label="文件变更摘要">
          <div className="ai-change-bar-file">
            <Icon name="module" size={14} />
            {reviewFiles.length > 1 ? <select className="ai-change-bar-name" aria-label="查看修改文件"
              title={editChangeSummary.filePath} disabled={busy || reviewOpen} value={editChangeSummary.filePath}
              onChange={e => selectReview(reviewFiles.find(edit => edit.filePath === e.target.value))}>
              {reviewFiles.map(edit => <option key={edit.filePath} value={edit.filePath}>
                {projectDir && edit.filePath.startsWith(projectDir) ? edit.filePath.slice(projectDir.length+1) : getFileName(edit.filePath)}
              </option>)}
            </select> : <span className="ai-change-bar-name" title={editChangeSummary.filePath}>{editChangeSummary.fileName}</span>}
            {editChangeSummary.addedLines > 0 && (
              <span className="ai-change-bar-added">+{editChangeSummary.addedLines}</span>
            )}
            {editChangeSummary.deletedLines > 0 && (
              <span className="ai-change-bar-deleted">-{editChangeSummary.deletedLines}</span>
            )}
          </div>
          <div className="ai-change-bar-actions">
            {pendingEdit?.ok && <button type="button" className="ai-btn ai-btn-icon" title="查看差异" aria-label="查看 AI 差异"
              disabled={busy} onClick={() => setReviewOpen(true)}>
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="1.5" y="2" width="13" height="12" rx="1.5"/><path d="M8 2v12M3 8h3.5M9.5 8H13M11.25 6.25v3.5"/>
              </svg>
            </button>}
            <button
              type="button"
              className="ai-btn ai-btn-icon"
              title="保留更改"
              onClick={() => {
                onKeepEdit(editChangeSummary.filePath)
                finishReview()
                setStatus('已保留该文件的 AI 编辑。')
              }}
              disabled={busy}
            >
              <Icon name="run" size={14} />
            </button>
            <button
              type="button"
              className="ai-btn ai-btn-icon"
              title="撤销更改"
              onClick={() => { void handleUndoEdit() }}
              disabled={busy || !pendingEdit?.ok}
            >
              <Icon name="undo" size={14} />
            </button>
          </div>
        </div>
      )}

      {reviewOpen && pendingEdit?.ok && <ReviewDialog title="AI 编辑差异" owner={popup?.document}
        left="编辑前" right="AI 建议" path={getFileName(pendingEdit.filePath)}
        before={pendingEdit.originalContent} after={pendingEdit.proposedContent}
        locate={line => onLocateEdit(pendingEdit.filePath, line)}
        close={() => setReviewOpen(false)}
        note={/\.efw$/i.test(pendingEdit.filePath) ? '窗口属性和控件联动更新。关闭后可保留或撤销该文件的全部操作。' : undefined}
        actions={/\.efw$/i.test(pendingEdit.filePath) ? undefined : [{ label:'仅保留所选', run:async (ids,review) => {
          const proposedContent = acceptBlocks(review, ids)
          if (!await onApplyEdit(pendingEdit, proposedContent)) throw Error('编辑器内容已变化，未覆盖后续修改。')
          const next = { ...pendingEdit, proposedContent }
          setReviewFiles(files => files.map(edit => edit.filePath === next.filePath ? next : edit))
          selectReview(next)
          setStatus('已保留所选更改，尚未保存。')
        }}]} />}
      {activity && <div className="ai-status" role="status">{activity}</div>}
      {(mode === 'plan' || mode === 'agent') && (
        <div className="ai-engine-row">
          <select aria-label="智能体引擎" className="ai-model-select" disabled={busy}
            value={useOpenCode ? 'opencode' : 'native'}
            onChange={event => {
              setEngine(event.target.value)
              localStorage.setItem('ycide.ai.engine', event.target.value)
            }}>
            <option value="opencode" disabled={!available}>OpenCode{available ? '' : '（不可用）'}</option>
            <option value="native">ycIDE 自研</option>
          </select>
          {mode === 'plan' && <span>只读</span>}
          {mode === 'plan' && useOpenCode && readyPlan && (
            <button className="ai-btn ai-btn-primary" type="button" disabled={busy}
              onClick={() => void runOpenCode('agent', '请实施以下计划，并验证结果：\n' + readyPlan)}>开始实施</button>
          )}
        </div>
      )}
      {approval && (
        <section className="ai-approval" aria-label="权限请求">
          <strong role="alert">{approval.title}</strong>
          <pre tabIndex={0}>{approval.detail}</pre>
          <div>
            <button type="button" className="ai-btn" onClick={() => respond(false)}>拒绝</button>
            <button type="button" className="ai-btn ai-btn-primary" onClick={() => respond(true)}>仅允许本次</button>
          </div>
        </section>
      )}
      <div className="ai-composer" aria-label="AI 输入框">
        {hostedModel && window.api.account.supportsAI && <ComposerQuota busy={busy} pro={hostedModel.id === 'ycide:deepseek-pro'} />}
        {images.length > 0 && (
          <div className="ai-attachments" aria-label="图片附件">
            {images.map((url, i) => (
              <div key={i}>
                <img src={url} alt={'待发送图片 ' + (i + 1)} />
                <button type="button" aria-label={'移除图片 ' + (i + 1)} onClick={() => attachments.remove(i)}>×</button>
              </div>
            ))}
          </div>
        )}
        {(mode === 'edit' || mode === 'agent') && (
          <div className="ai-composer-target-row">
            <div
              className="ai-composer-target-name"
              aria-label={mode === 'edit' ? '编辑目标文件' : 'Agent 目标文件'}
              title={activeFileLabel || undefined}
            >
              {activeFileLabel ? getFileName(activeFileLabel) : '未激活可编辑文件'}
            </div>
          </div>
        )}
        <textarea
          ref={composerRef}
          className="ai-textarea ai-textarea-composer"
          rows={1}
          value={composerValue}
          onChange={(e) => {
            if (mode === 'chat') setChatInput(e.target.value)
            else if (mode === 'edit') setEditInput(e.target.value)
            else if (mode === 'plan') setPlanInput(e.target.value)
            else setAgentInput(e.target.value)
            autoResizeComposer()
          }}
          onPaste={attachments.paste}
          title="可粘贴图片（Ctrl+V），需使用支持图片输入的模型"
          onKeyDown={handleComposerKeyDown}
          placeholder={composerPlaceholder}
          aria-label={composerAriaLabel}
        />
        <div className="ai-composer-footer">
          <div className="ai-inline-select-wrap">
            <select
              className="ai-model-select ai-mode-select ai-inline-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as PanelMode)}
              aria-label="AI 模式"
            >
              <option value="chat">Ask</option>
              <option value="edit">Edit</option>
              <option value="plan">Plan</option>
              <option value="agent">Agent</option>
            </select>
          </div>
          <div className="ai-inline-select-wrap ai-inline-select-wrap-fill">
            <select
              className="ai-model-select ai-model-inline-select ai-inline-select"
              disabled={busy}
              value={model}
              onChange={(e) => {
                const value = e.target.value
                if (value === '__config__') {
                  void openModelConfig()
                  return
                }
                onModelChange(value as AISupportedModel, true)
              }}
              aria-label="AI 模型"
              title={modelOptions.find(item => item.value === model)?.label}
            >
              {modelOptions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
              <option value="__sep__" disabled>──────────</option>
              <option value="__config__">模型配置...</option>
            </select>
          </div>
          <div className="ai-inline-select-wrap">
            <select
              className="ai-model-select ai-inline-select ai-permission-select"
              aria-label="AI 权限"
              title={permission === 'full' ? 'Agent 可直接修改文件和执行命令，切换项目后恢复请求批准' : 'Agent 修改文件或执行命令前先请求批准'}
              disabled={busy}
              value={permission}
              onChange={event => setPermission(event.target.value === 'full' ? 'full' : 'ask')}
            >
              <option value="ask">请求批准</option>
              <option value="full">完全权限</option>
            </select>
          </div>
          {busy ? (
            <button
              type="button"
              className="ai-btn ai-btn-icon ai-stop-btn"
              onClick={handleStopRunning}
              aria-label="停止"
              title="停止"
            >
              <Icon name="status-stopped-outline" size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="ai-btn ai-btn-icon ai-send-btn"
              onClick={() => {
                if (mode === 'chat') {
                  void handleSendChat()
                  return
                }
                if (mode === 'edit') {
                  void handleGenerateEdit()
                  return
                }
                if (mode === 'plan') {
                  void handleGeneratePlan()
                  return
                }
                void handleRunAgent()
              }}
              disabled={!canSend}
              aria-label={primaryActionLabel}
              title={primaryActionLabel}
            >
              <Icon name="go-to-previous" size={14} />
            </button>
          )}
        </div>
      </div>

      {conversations.error && <div role="alert" className="ai-status">{conversations.error}</div>}
      {status && <div className="ai-status" role="status">{status}</div>}

      {showModelConfig && (
        <div className="ai-modal-backdrop" role="presentation">
          <div className="ai-modal" role="dialog" aria-modal="true" aria-label="模型配置">
            <h4 className="ai-modal-title">模型配置</h4>
            {window.api.account.supportsAI && <div className="ai-modal-status">
              社区模型经 ycIDE 网关转发到 DeepSeek，按输入和输出 Token 扣减。自带 Key 直连服务商。
            </div>}
            <div className="ai-modal-row">
              <span className="ai-modal-label">默认模型</span>
              <select
                className="ai-model-select ai-file-select"
                value={configModel}
                onChange={(e) => setConfigModel(e.target.value as AISupportedModel)}
                title="默认模型"
                aria-label="默认模型"
                disabled={configBusy}
              >
                {modelOptions.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <div className="ai-modal-row">
              <span className="ai-modal-label">DeepSeek API Key</span>
              <input
                type="password"
                className="ai-textarea ai-modal-input"
                value={configDeepseekKey}
                onChange={(e) => setConfigDeepseekKey(e.target.value)}
                placeholder="sk-..."
                autoComplete="off"
                disabled={configBusy}
              />
            </div>
            <div className="ai-modal-row">
              <span className="ai-modal-label">GLM API Key</span>
              <input
                type="password"
                className="ai-textarea ai-modal-input"
                value={configGlmKey}
                onChange={(e) => setConfigGlmKey(e.target.value)}
                placeholder="glm-..."
                autoComplete="off"
                disabled={configBusy}
              />
            </div>
            <div className="ai-modal-row">
              <div className="ai-modal-custom-header">
                <span className="ai-modal-label">自定义模型</span>
                <button type="button" className="ai-btn" onClick={addCustomModel} disabled={configBusy}>新增</button>
              </div>
              <div className="ai-custom-model-list">
                {configCustomModels.length === 0 && (
                  <div className="ai-modal-status">暂无自定义模型。</div>
                )}
                {configCustomModels.map((item) => (
                  <div key={item.id} className="ai-custom-model-item">
                    <input
                      type="text"
                      className="ai-textarea ai-modal-input"
                      value={item.label}
                      onChange={(e) => updateCustomModel(item.id, { label: e.target.value })}
                      placeholder="显示名称"
                      disabled={configBusy}
                    />
                    <input
                      type="text"
                      className="ai-textarea ai-modal-input"
                      value={item.endpoint}
                      onChange={(e) => updateCustomModel(item.id, { endpoint: e.target.value })}
                      placeholder="接口地址（如 https://api.openai.com/v1/chat/completions）"
                      disabled={configBusy}
                    />
                    <input
                      type="text"
                      className="ai-textarea ai-modal-input"
                      value={item.modelName}
                      onChange={(e) => updateCustomModel(item.id, { modelName: e.target.value })}
                      placeholder="模型名称（如 gpt-4o-mini）"
                      disabled={configBusy}
                    />
                    <input
                      type="password"
                      className="ai-textarea ai-modal-input"
                      value={item.apiKey}
                      onChange={(e) => updateCustomModel(item.id, { apiKey: e.target.value })}
                      placeholder="API Key"
                      autoComplete="off"
                      disabled={configBusy}
                    />
                    <button type="button" className="ai-btn" onClick={() => removeCustomModel(item.id)} disabled={configBusy}>删除</button>
                  </div>
                ))}
              </div>
            </div>
            {configStatus && <div className="ai-modal-status">{configStatus}</div>}
            <div className="ai-modal-actions">
              <button type="button" className="ai-btn" onClick={() => setShowModelConfig(false)} disabled={configBusy}>取消</button>
              <button type="button" className="ai-btn ai-btn-primary" onClick={() => { void handleModelConfigSave() }} disabled={configBusy}>保存</button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )

  const sessionList = (popup || sidebar) && (
    <nav ref={el => setCssVars(el, { '--ai-session-width': sessionWidth + 'px' })}
      id="ai-conversation-list" aria-label="会话记录" className={'ai-sessions ' + (popup ? 'ai-sessions-inline' : 'ai-sessions-drawer ai-sessions-' + placement)}>
      {!popup && <AssistantDivider placement={placement} width={sessionWidth} sessions />}
      <header>
        <strong>会话记录</strong>
        {!popup && <button type="button" title="关闭会话记录" onClick={() => setSidebar(false)}>×</button>}
      </header>
      <button type="button" className="ai-new-conversation" disabled={busy} onClick={() => conversations.select()}>
        <svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
          <path d="M8 2v12M2 8h12" />
        </svg>
        新建会话
      </button>
      {busy && <small>请先停止当前任务或等待完成</small>}
      <div className="ai-session-rows">
        {[...conversations.sessions].sort((a, b) => b.updatedAt - a.updatedAt).map(item => (
          <button type="button" key={item.id} aria-current={item.id === current.id}
            disabled={busy} title={item.title || '新会话'} onClick={() => conversations.select(item.id)}>
            <span>{item.title || '新会话'}</span>
            <small>
              {modes.find(m => m.id === item.mode)?.label}
              {item.updatedAt > 0 && <time>{new Date(item.updatedAt).toLocaleString('zh-CN', {
                month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
              })}</time>}
            </small>
          </button>
        ))}
      </div>
    </nav>
  )

  if (!popup) return (
    <div ref={dockRef} hidden={!showPanel} className="ai-dock" onKeyDown={event => {
      if (sidebar && event.key === 'Escape') { setSidebar(false); composerRef.current?.focus() }
    }}>
      {panel}
      {sessionList}
    </div>
  )
  return createPortal(
    <div className="ai-workspace">
      <nav className="ai-rail" aria-label="助手导航">
        <div className="ai-rail-brand"><Icon name="spy" size={19} />AI 助手</div>
        <div className="ai-rail-project" title={projectDir || undefined}>
          <Icon name="folder-closed" size={15} /><span>{projectDir ? getFileName(projectDir) : '未打开项目'}</span>
        </div>
        {sessionList}
        {prompts.length > 0 && (
          <details className="ai-rail-jump">
            <summary>本会话提问</summary>
            <div className="ai-rail-history">
              {prompts.slice(-30).reverse().map((item, index) => {
                const position = prompts.length - 1 - index
                return <button type="button" key={position} title={item.content} onClick={() => {
                  chatLogRef.current?.querySelectorAll('.ai-msg-user')[position]?.scrollIntoView({ block: 'start' })
                }}><span>{item.content}</span></button>
              })}
            </div>
          </details>
        )}
        <button type="button" onClick={() => void openModelConfig()}>模型配置</button>
      </nav>
      {panel}
    </div>,
    popup.document.body
  )
}

export default AIAssistantPanel
