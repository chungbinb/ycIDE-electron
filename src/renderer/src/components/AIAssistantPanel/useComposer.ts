import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react'

type Approval = { title: string; detail: string; resolve: (allow: boolean) => void }

export function useApprovals() {
  const queue = useRef<Approval[]>([])
  const [approval, show] = useState<Approval>()
  const ask = useCallback((title: string, detail: string) => new Promise<boolean>(resolve => {
    queue.current.push({ title, detail, resolve })
    show(queue.current[0])
  }), [])
  const cancel = useCallback(() => {
    for (const item of queue.current.splice(0)) item.resolve(false)
    show(undefined)
  }, [])
  const respond = (allow: boolean) => {
    if (!approval || approval !== queue.current[0]) return
    queue.current.shift()
    show(queue.current[0])
    approval.resolve(allow)
  }
  return { approval, ask, cancel, respond }
}

function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reader.onabort = () => reject(new Error('无法读取剪贴板图片。'))
    reader.readAsDataURL(file)
  })
}

export function usePastedImages(mode: string, project: string | null | undefined, status: (text: string | null) => void) {
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [reading, setReading] = useState(false)
  const generation = useRef(0)
  const images = drafts[mode] ?? []
  useEffect(() => {
    setDrafts({})
    setReading(false)
    return () => { generation.current++ }
  }, [project])
  const clear = () => setDrafts(prev => ({ ...prev, [mode]: [] }))
  const remove = (index: number) => setDrafts(prev => ({
    ...prev, [mode]: prev[mode].filter((_, i) => i !== index),
  }))
  const paste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'))
    if (!files.length) return
    event.preventDefault()
    if (reading) return
    if (files.some(file => !/^image\/(png|jpeg|webp|gif)$/.test(file.type))) {
      status('请粘贴 PNG、JPEG、WebP 或 GIF 图片。')
      return
    }
    const size = images.reduce((n, url) => n + url.length * 0.75, 0) + files.reduce((n, file) => n + file.size, 0)
    if (images.length + files.length > 4 || size > 5 * 1024 * 1024) {
      status('每条消息最多 4 张图片，合计不超过 5 MB。')
      return
    }
    const id = generation.current
    setReading(true)
    status(null)
    try {
      const urls = await Promise.all(files.map(readImage))
      if (id === generation.current) setDrafts(prev => ({ ...prev, [mode]: [...(prev[mode] ?? []), ...urls] }))
    } catch {
      if (id === generation.current) status('无法读取剪贴板图片，请重新复制。')
    } finally {
      if (id === generation.current) setReading(false)
    }
  }
  return { images, reading, paste, remove, clear }
}
