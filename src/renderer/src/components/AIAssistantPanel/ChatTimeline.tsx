import { useEffect, useState } from 'react'
import { toolLabel, toolSummary } from '../../../../shared/aiLanguage'

export type ChatEntry = {
  startedAt?: number
  elapsedMs?: number
  stopped?: boolean
  logTool?: string
  images?: string[]
  role: 'user' | 'assistant'
  // reasoning: 模型思考过程——以可折叠的无气泡样式展示，区别于正式回答
  kind?: 'reasoning'
  // 思考已结束：自动收起（流式进行中展开，结束后折叠，仍可手动展开）
  reasoningDone?: boolean
  content: string
  toolTrace?: {
    id: string
    tool: string
    ok: boolean
    logs?: string[]
    args: string
    result: string
  }
}

const renderChatEntry = (item: ChatEntry, key: string, grouped = false): React.JSX.Element => {
  if (item.kind === 'reasoning') {
    return (
      <details key={key} className="ai-reasoning" open={!item.reasoningDone}>
        <summary className="ai-reasoning-summary">
          <span className="ai-reasoning-caret" aria-hidden="true">▸</span>
          {item.reasoningDone ? '思考过程' : <>正在思考<span className="ai-dots-anim" /></>}
        </summary>
        {item.content && <pre className="ai-reasoning-content">{item.content}</pre>}
      </details>
    )
  }
  if (item.toolTrace) {
    return (
      <details key={key} className="ai-tool-trace">
        <summary className="ai-tool-trace-summary">
          <span className={`ai-tool-trace-status ${item.toolTrace.ok ? 'ai-tool-trace-status-ok' : 'ai-tool-trace-status-fail'}`} aria-hidden="true" />
          <span className="ai-tool-trace-label" title={item.toolTrace.tool}>{grouped ? traceLabel(item.toolTrace) : toolSummary(item.toolTrace.tool, item.toolTrace.ok)}</span>
        </summary>
        {item.toolTrace.logs?.length ? <pre className="ai-chat-content">{item.toolTrace.logs.join("\n")}</pre> : null}
        <div className="ai-tool-trace-section">
          <div className="ai-tool-trace-title">参数</div>
          <pre className="ai-chat-content">{item.toolTrace.args}</pre>
        </div>
        <div className="ai-tool-trace-section">
          <div className="ai-tool-trace-title">返回</div>
          <pre className="ai-chat-content">{item.toolTrace.result}</pre>
        </div>
      </details>
    )
  }
  if (item.role === 'user') {
    return (
      <div key={key} className="ai-msg ai-msg-user">
        {item.images?.map((url, i) => <img key={i} className="ai-sent-image" src={url} alt={'附图 ' + (i + 1)} />)}
        <pre className="ai-chat-content">{item.content}</pre>
      </div>
    )
  }
  return (
    <div key={key} className="ai-msg ai-msg-assistant">
      <pre className="ai-chat-content">{item.content}</pre>
    </div>
  )
}


function traceLabel(trace: NonNullable<ChatEntry['toolTrace']>) {
  let target = ''
  try {
    const args = JSON.parse(trace.args)
    target = [args.target || args.name, args.event || args.property, args.command || args.path?.split(/[\\/]/).pop()]
      .filter(Boolean).join(' · ')
  } catch { /* 长参数可能已被截断，仍可展开查看原始文本。 */ }
  return [toolSummary(trace.tool, trace.ok), target].filter(Boolean).join(' ')
}

export function formatElapsed(ms: number) {
  if (ms > 0 && ms < 1000) return '不到 1 秒'
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  return [minutes >= 60 && Math.floor(minutes / 60) + ' 小时', minutes > 0 && minutes % 60 + ' 分钟', seconds % 60 + ' 秒']
    .filter(Boolean).join(' ')
}

function Elapsed({ user, running }: { user: ChatEntry; running: boolean }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  const ms = running ? now - user.startedAt! : user.elapsedMs
  return <span className="ai-elapsed" role="timer">
    {user.stopped && '已停止 · '}{ms === undefined ? '执行过程' : '用时 ' + formatElapsed(ms)}
  </span>
}

// 保留原始历史供保存和模型使用，仅在显示时合并连续工具，忽略流式回复的空占位。
export function groupSteps(entries: ChatEntry[]) {
  const groups: ChatEntry[][] = []
  for (const entry of entries) {
    if (!entry.toolTrace && !entry.kind && !entry.content.trim()) continue
    const last = groups[groups.length - 1]
    if (entry.toolTrace && last?.[0].toolTrace?.tool === entry.toolTrace.tool) last.push(entry)
    else groups.push([entry])
  }
  return groups
}

function Step({ items }: { items: ChatEntry[] }) {
  const [expanded, setExpanded] = useState(false)
  if (items.length === 1) return renderChatEntry(items[0], 'single')
  const failures = items.filter(item => !item.toolTrace?.ok).length
  return <div className="ai-tool-group">
    <button className="ai-disclosure" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="ai-tool-mark" aria-hidden="true" />
      {toolLabel(items[0].toolTrace!.tool)} {items.length} 次
      {failures > 0 && <span className="ai-step-failures">{failures} 次失败</span>}
    </button>
    {expanded && <div className="ai-tool-children">
      {items.map((item, index) => renderChatEntry(item, String(index), true))}
    </div>}
  </div>
}

function Turn({ user, entries, running }: { user?: ChatEntry; entries: ChatEntry[]; running: boolean }) {
  const [expanded, setExpanded] = useState(true)
  const groups = groupSteps(entries)
  const last = groups[groups.length - 1]?.[0]
  const answer = last && !last.toolTrace && !last.kind && !last.logTool ? last : undefined
  if (answer) groups.pop()
  const clock = user && (running || user.elapsedMs !== undefined) && <Elapsed user={user} running={running} />
  return <>
    {user && renderChatEntry(user, 'user')}
    {groups.length > 0 ? <div className="ai-turn">
      <button type="button" className="ai-disclosure" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {clock || '执行过程'}
      </button>
      {expanded && <div className="ai-turn-steps">
        {groups.map((items, i) => <Step key={i} items={items} />)}
      </div>}
    </div> : clock}
    {answer && renderChatEntry(answer, 'answer')}
  </>
}

export function ChatTimeline({ entries, activeStart }: { entries: ChatEntry[]; activeStart: number | null }) {
  const turns: Array<{ user?: ChatEntry; entries: ChatEntry[] }> = []
  for (const item of entries) {
    if (item.role === 'user') turns.push({ user: item, entries: [] })
    else {
      if (!turns.length) turns.push({ entries: [] })
      turns[turns.length - 1].entries.push(item)
    }
  }
  return <>{turns.map(({ user, entries }, index) => (
    <Turn key={user?.startedAt ?? index} user={user} entries={entries} running={activeStart !== null && user?.startedAt === activeStart} />
  ))}</>
}
