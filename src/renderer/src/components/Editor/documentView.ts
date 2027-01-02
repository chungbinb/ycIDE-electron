import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'

// 只在打开文档的生命周期内保存视图信息。源码、修改标记与撤销历史仍属于 Editor。
export interface DocumentView {
  id?: string
  active: boolean
  state: Map<string, unknown>
}
// 分栏达到阈值时临时收起辅助区，用户的偏好不随窗口缩放而更改。
export const DocumentDensity = createContext<'normal' | 'narrow' | 'small'>('normal')
export const DocumentViewContext = createContext<DocumentView | undefined>(undefined)

export function useDocumentState<T>(key: string, initial: () => T) {
  const memory = useContext(DocumentViewContext)?.state
  const [value, setValue] = useState<T>(() => (memory?.has(key) ? (memory.get(key) as T) : initial()))
  useLayoutEffect(() => {
    memory?.set(key, value)
  }, [key, memory, value])
  return [value, setValue] as const
}

// 同一 DOM 窗口里可以并排显示多份源码和设计器。只让活动文档响应窗口级按键。
export function useDocumentActive() {
  const active = useContext(DocumentViewContext)?.active ?? true
  const ref = useRef(active)
  useLayoutEffect(() => {
    ref.current = active
  }, [active])
  return ref
}

export function debugFileKey(projectDir: string | undefined, path: string) {
  const normalized = path.replace(/\\/g, '/')
  const base = projectDir?.replace(/\\/g, '/').replace(/\/+$/, '')
  return base && normalized.toLowerCase().startsWith(base.toLowerCase() + '/')
    ? normalized.slice(base.length + 1)
    : normalized.slice(normalized.lastIndexOf('/') + 1)
}

type RevisionInput = { id: string; value: string; formDraft?: { text: string } }

// 每次正文变更、撤销或重新打开都会得到新版本。保存标记和布局变化不影响内容版本。
// 只保留打开文档的字符串引用，不复制文本，也不把正文写入布局设置。
export class DocumentRevisions {
  private sequence = 0
  private current = new Map<string, { version: number; value: string; draft?: string }>()

  sync(documents: readonly RevisionInput[]) {
    const open = new Set<string>()
    for (const { id, value, formDraft } of documents) {
      open.add(id)
      const previous = this.current.get(id)
      const draft = formDraft?.text
      if (!previous || previous.value !== value || previous.draft !== draft) {
        this.current.set(id, { version: ++this.sequence, value, draft })
      }
    }
    for (const id of this.current.keys()) if (!open.has(id)) this.current.delete(id)
  }

  version(id: string) {
    return this.current.get(id)?.version
  }
}
