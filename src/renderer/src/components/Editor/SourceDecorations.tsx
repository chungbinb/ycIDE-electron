import { useEffect, useMemo, useState, type ReactNode } from 'react'
import MonacoEditor, { type EditorProps } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { EditorDecorationsContext, type DocumentDecorations } from '../../languages/eyc/languageService'
import { eycToYiFormat } from './eycFormat'
import { sourceDiff } from './aiDiff'

export function SourceDecorations({ base, source, debug, children }: {
  base?: string
  source: string
  debug: DocumentDecorations
  children: ReactNode
}) {
  const diff = useMemo(() => base === undefined ? null : sourceDiff(base, source), [base, source])
  const value = useMemo(() => diff ? { ...debug, ...diff } : debug, [debug, diff])
  return <EditorDecorationsContext.Provider value={value}>{children}</EditorDecorationsContext.Provider>
}

// 文本模式包含格式转换后的行，装饰须绑定当前 Monaco 实例并使用转换后的行号。
export function SourceTextEditor({ base, onMount, ...props }: EditorProps & { base?: string }) {
  const [ed, setEditor] = useState<editor.IStandaloneCodeEditor>()
  const source = props.value
  useEffect(() => {
    if (!ed || base === undefined || source === undefined) return
    const diff = sourceDiff(eycToYiFormat(base), source)
    const decorations: editor.IModelDeltaDecoration[] = []
    for (const [rows, kind] of [[diff.diffAddedLines, 'added'], [diff.diffEditedLines, 'edited']] as const) {
      for (const row of rows) {
        decorations.push({
          range: { startLineNumber: row + 1, startColumn: 1, endLineNumber: row + 1, endColumn: 1 },
          options: { isWholeLine: true, className: 'ai-diff-' + kind + '-line' },
        })
      }
    }
    const collection = ed.createDecorationsCollection(decorations)
    const zones: string[] = []
    const doc = ed.getContainerDomNode().ownerDocument
    ed.changeViewZones(accessor => {
      for (const [row, text] of diff.diffDeletedTextAfterLines) {
        const domNode = doc.createElement('div')
        domNode.className = 'ai-diff-deleted-zone'
        for (const line of text.split('\n')) {
          const child = doc.createElement('div')
          child.className = 'ai-diff-deleted-line'
          child.textContent = line
          domNode.appendChild(child)
        }
        zones.push(accessor.addZone({ afterLineNumber: row + 1, heightInLines: domNode.childElementCount, domNode }))
      }
    })
    return () => {
      if (!ed.getModel()) return
      collection.clear()
      ed.changeViewZones(accessor => zones.forEach(id => accessor.removeZone(id)))
    }
  }, [ed, base, source])
  return <MonacoEditor {...props} onMount={(instance, monaco) => {
    setEditor(instance)
    onMount?.(instance, monaco)
  }} />
}
