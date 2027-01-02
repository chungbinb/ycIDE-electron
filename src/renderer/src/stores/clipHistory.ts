import { create } from 'zustand'

interface History {
  enabled: boolean
  entries: string[]
  enable: (enabled: boolean) => void
  record: (text: string) => void
  remove: (text?: string) => void
}

// 只有编辑器明确复制的文字才能进入此内存列表。禁止读取系统剪贴板。
export const useClipHistory = create<History>((set) => ({
  enabled: false,
  entries: [],
  enable: (enabled) => set({ enabled, entries: [] }),
  record: (text) =>
    set((state) => {
      if (
        !state.enabled ||
        text.length > 8192 ||
        !text.trim() ||
        /-----BEGIN [\w ]*PRIVATE KEY-----|(?:password|passwd|密码|密钥|token|api[_-]?key|secret)\s*["']?\s*[:=：]/i.test(
          text
        )
      )
        return state
      return { entries: [text, ...state.entries.filter((item) => item !== text)].slice(0, 50) }
    }),
  remove: (text) =>
    set((state) => ({ entries: text === undefined ? [] : state.entries.filter((item) => item !== text) })),
}))

export async function writeEditorCopy(text: string) {
  const enabled = useClipHistory.getState().enabled
  await navigator.clipboard.writeText(text)
  if (enabled) useClipHistory.getState().record(text)
}
