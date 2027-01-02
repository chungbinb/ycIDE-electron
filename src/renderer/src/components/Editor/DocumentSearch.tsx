import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useDocumentState } from './documentView'

interface SearchProps {
  text: string
  request: { replace: boolean }
  jump: (line: number) => void
  apply: (oldText: string, newText: string) => void
  dismiss: () => void
}

// 在所属表格编辑器内搜索。只把当前文档的最新文本作为替换前提。
export function DocumentSearch({ text, request, jump, apply, dismiss }: SearchProps) {
  const query = useRef<HTMLInputElement>(null)
  const [term, setTerm] = useDocumentState('search.query', () => '')
  const [replacement, setReplacement] = useDocumentState('search.replacement', () => '')
  const [index, select] = useState(0)
  const matches = useMemo(() => {
    const result: { start: number; line: number }[] = []
    if (!term) return result
    let offset = 0
    for (const [i, line] of text.split('\n').entries()) {
      for (let k = line.indexOf(term); k !== -1; k = line.indexOf(term, k + term.length))
        result.push({ start: offset + k, line: i + 1 })
      offset += line.length + 1
    }
    return result
  }, [text, term])
  const at = Math.max(0, Math.min(index, matches.length - 1))
  const current = matches[at]
  const next = (delta: number) => {
    if (!current) return
    const to = (at + delta + matches.length) % matches.length
    select(to)
    jump(matches[to].line)
  }
  useLayoutEffect(() => {
    query.current?.focus()
    query.current?.select()
  }, [request])
  const jumpRef = useRef(jump)
  jumpRef.current = jump
  useLayoutEffect(() => {
    if (current) jumpRef.current(current.line)
  }, [current])
  return (
    <div
      className="document-search"
      role="search"
      aria-label="在当前文档中查找"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          dismiss()
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          next(e.shiftKey ? -1 : 1)
        }
      }}
    >
      <div>
        <input
          ref={query}
          aria-label="查找内容"
          placeholder="查找"
          value={term}
          onChange={(e) => {
            select(0)
            setTerm(e.target.value)
          }}
        />
        <output>{current ? String(at + 1) + ' / ' + matches.length : term ? '无结果' : ''}</output>
        <button aria-label="上一个匹配" disabled={!current} onClick={() => next(-1)}>
          ↑
        </button>
        <button aria-label="下一个匹配" disabled={!current} onClick={() => next(1)}>
          ↓
        </button>
        <button aria-label="关闭查找" onClick={dismiss}>
          ×
        </button>
      </div>
      {request.replace && (
        <div>
          <input
            aria-label="替换内容"
            placeholder="替换为"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button
            disabled={!current || term === replacement}
            onClick={() => {
              if (current)
                apply(text, text.slice(0, current.start) + replacement + text.slice(current.start + term.length))
            }}
          >
            替换当前项
          </button>
        </div>
      )}
    </div>
  )
}
