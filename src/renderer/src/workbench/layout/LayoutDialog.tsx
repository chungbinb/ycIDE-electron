import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { recallWindows, resetLayout } from './controls'
import { profileNames, toolbarOptions } from './profiles'
import { groupFor, moveView, patchGroup, type Drop, type Group, type Node } from './tree'
import { dockViews, edgeLabels, views, type DockView } from './views'

export function WorkbenchDialog({
  title,
  children,
  close,
  className = '',
}: {
  className?: string
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={'layout-dialog ' + className}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // 文件选择器取消时也会派发 cancel，只有对话框自身的取消才是关闭请求。
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="layout-dialog-content">
        <header>
          <strong>{title}</strong>
          <button type="button" aria-label="关闭对话框" onClick={close}>
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function Choose<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Partial<Record<T, string>>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label}>
        {(Object.keys(options) as T[]).map((id) => (
          <option key={id} value={id}>
            {options[id]}
          </option>
        ))}
      </select>
    </label>
  )
}

function groups(node: Node): Group[] {
  if (node.kind === 'group') return [node]
  return node.kind === 'split' ? [...groups(node.first), ...groups(node.second)] : []
}

function LayoutSettings({ gitEnabled }: { gitEnabled: boolean }) {
  const {
    layout: l,
    skin,
    skinPreview,
    profileId,
    switchLayout,
    reveal,
    changeLayout: change,
    setActivityBarSide,
    preferredView,
    setLayoutDialog,
    notifyLayout,
  } = useUiLayoutStore()
  const [view, setView] = useState<DockView>(() => preferredView || l.sidebar)
  const [destination, setDestination] = useState('documents')
  const choices: Record<string, string> = { documents: '文档区', [l.tree.id]: '整个工作台' }
  const group = groupFor(l.tree, view)!
  for (const other of groups(l.tree)) {
    if (other.id !== group.id) choices[other.id] = views[other.active].label + ' 组'
  }
  const target = choices[destination] ? destination : 'documents'
  const available = view !== 'git' || gitEnabled
  const index = group.items.indexOf(view)
  function place(edge: Drop['edge'], before?: DockView) {
    const tree = moveView(l.tree, view, { target: before !== undefined ? group.id : target, edge, before })
    if (tree === l.tree) {
      notifyLayout('当前位置无需调整，请换一个参照区域。')
      return
    }
    change({ tree })
    reveal(view)
  }
  const move = (by: number) => {
    const before = group.items[index + (by > 0 ? 2 : -1)]
    change({ tree: moveView(l.tree, view, { target: group.id, edge: 'join', before }) })
    reveal(view)
  }
  const patch = (options: Parameters<typeof patchGroup>[2]) =>
    change({ tree: patchGroup(l.tree, view, options) })
  const close = () => setLayoutDialog(false)
  return (
    <WorkbenchDialog title="布局与面板" close={close}>
      <div className="layout-options">
        <div className="layout-templates">
          {(Object.keys(profileNames) as (keyof typeof profileNames)[]).map((id) => (
            <button
              key={id}
              aria-pressed={id === profileId}
              onClick={() => {
                switchLayout(id)
                setDestination('documents')
              }}
            >
              <svg
                width="44"
                height="32"
                viewBox="0 0 44 32"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
              >
                <rect x="1" y="1" width="42" height="30" rx="2" />
                <path d="M1 6H43M1 24H43M14 6V24" />
                {id === 'compact' ? (
                  <path d="M1 20H14M17 10H30V18H17ZM28 13H39V21H28V18" />
                ) : (
                  <path d="M5 6V24M14 20H43" />
                )}
              </svg>
              <span>
                {profileNames[id]}
                <small>{id === 'default' ? '活动栏与侧栏' : '底部标签与多文档'}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="layout-fields">
          <Choose
            label="文档模式"
            value={l.documents}
            options={{ tabs: '标签页', mdi: '多文档（MDI）' }}
            onChange={(documents) => change({ documents })}
          />
          <Choose
            label="活动栏"
            value={l.showActivity ? l.activity : 'hidden'}
            options={{ left: '左侧', right: '右侧', hidden: '隐藏' }}
            onChange={(side) => {
              if (side !== 'hidden') setActivityBarSide(side)
              change({ showActivity: side !== 'hidden' })
            }}
          />
          <Choose
            label="文件标签"
            options={edgeLabels}
            value={l.editorEdge}
            onChange={(editorEdge) => change({ editorEdge })}
          />
          <Choose
            label="输出标签"
            options={edgeLabels}
            value={l.outputEdge}
            onChange={(outputEdge) => change({ outputEdge })}
          />
          <Choose
            label="工具栏"
            value={l.toolbar}
            options={toolbarOptions(skin?.definition.style?.finish === 'liquid' || l.toolbar === 'dock')}
            onChange={(toolbar) => change({ toolbar })}
          />
          <Choose
            label="AI 助手"
            value={l.aiOpen ? l.aiSide : 'hidden'}
            options={{ left: '左侧', right: '右侧', hidden: '隐藏' }}
            onChange={(side) =>
              change(side === 'hidden' ? { aiOpen: false } : { aiOpen: true, aiSide: side })
            }
          />
        </div>
        <label className="layout-status">
          <input type="checkbox" checked={l.status} onChange={(e) => change({ status: e.target.checked })} />
          显示状态栏
        </label>
        {skin && (
          <div className="layout-row">
            <label className="layout-status">
              <input
                type="checkbox"
                checked={l.editorMinimap ?? skin.definition.editor?.minimap ?? false}
                onChange={(e) => change({ editorMinimap: e.target.checked })}
              />
              显示小地图
            </label>
            <label className="layout-status">
              <input
                type="checkbox"
                checked={l.editorSummary ?? skin.definition.editor?.summary ?? false}
                onChange={(e) => change({ editorSummary: e.target.checked })}
              />
              显示变量摘要
            </label>
          </div>
        )}
        <fieldset>
          <legend>停靠面板</legend>
          <div className="layout-fields">
            <Choose
              label="当前面板"
              value={view}
              options={
                Object.fromEntries(dockViews.map((v) => [v, views[v].label])) as Record<DockView, string>
              }
              onChange={(v) => {
                setView(v)
                setDestination('documents')
              }}
            />
            <Choose
              label="标签位置"
              value={group.edge}
              options={{ ...edgeLabels, activity: '随活动栏' }}
              onChange={(edge) => patch({ edge })}
            />
            <Choose label="相对位置" value={target} options={choices} onChange={setDestination} />
            <div className="layout-row">
              <button disabled={!available} onClick={() => reveal(view)}>
                显示
              </button>
              <button disabled={group.collapsed} onClick={() => patch({ collapsed: true })}>
                收起组
              </button>
            </div>
          </div>
          <div className="layout-row">
            {(['left', 'right', 'top', 'bottom'] as const).map((edge) => (
              <button key={edge} disabled={!available} onClick={() => place(edge)}>
                {edgeLabels[edge]}停靠
              </button>
            ))}
            <button
              disabled={!available || target === 'documents' || target === l.tree.id}
              onClick={() => place('join')}
            >
              合并到组
            </button>
            <button disabled={!index} onClick={() => move(-1)}>
              前移
            </button>
            <button disabled={index === group.items.length - 1} onClick={() => move(1)}>
              后移
            </button>
          </div>
          <small>
            {available
              ? '拖动面板标题或标签可停靠，按 Esc 取消。双击分隔线复位。'
              : '源代码管理插件未启用，启用后可恢复原位置。'}
          </small>
        </fieldset>
      </div>
      <footer>
        <button onClick={() => resetLayout()}>复位当前布局</button>
        <button disabled={skinPreview} onClick={recallWindows}>
          召回全部窗口
        </button>
        <button className="layout-confirm" onClick={close}>
          完成
        </button>
      </footer>
    </WorkbenchDialog>
  )
}

export function LayoutDialog({ gitEnabled }: { gitEnabled: boolean }) {
  const open = useUiLayoutStore((s) => s.layoutDialog)
  const warning = useUiLayoutStore((s) => s.layoutWarning)
  const notify = useUiLayoutStore((s) => s.notifyLayout)
  return (
    <>
      {open && <LayoutSettings gitEnabled={gitEnabled} />}
      {warning && (
        <div className="layout-warning" role="alert">
          {warning}
          <button aria-label="知道了" onClick={() => notify('')}>
            ×
          </button>
        </div>
      )}
    </>
  )
}
