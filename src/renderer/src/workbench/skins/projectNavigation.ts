import type { EditorTab } from '../../components/Editor/Editor'
import type { WorkspaceIndex } from '../../languages/eyc/workspaceIndex'
import { sourcePathKey } from '../../languages/eyc/projectCallables'
import { isEycSourceLanguage } from '../../languages/eyc/projectSymbols'

const cached = new WeakMap<object, EditorTab>()

export function projectDocuments(open: EditorTab[], index?: WorkspaceIndex) {
  const tabs = open.filter((t) => isEycSourceLanguage(t.language))
  const paths = new Set(tabs.map((t) => t.filePath && sourcePathKey(t.filePath)))
  for (const [key, entry] of index?.documents ?? []) {
    if (paths.has(key)) continue
    let tab = cached.get(entry)
    if (!tab) {
      const { filePath, text } = entry.doc
      const label = filePath.split(/[\\/]/).pop() || filePath
      tab = {
        id: 'indexed:' + key,
        label,
        language: /\.ecc$/i.test(label) ? 'eyc' : label.split('.').pop()!.toLowerCase(),
        filePath,
        value: text,
        savedValue: text,
      }
      cached.set(entry, tab)
    }
    tabs.push(tab)
  }
  return tabs
}

export type Hit = { tab: EditorTab; line: number; text: string }
export function findLines(tabs: EditorTab[], query: string, limit = 1000) {
  const hits: Hit[] = []
  if (!query) return hits
  const needle = query.toLowerCase()
  for (const tab of tabs) {
    const lines = tab.value.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) hits.push({ tab, line: i + 1, text: lines[i] })
      if (hits.length >= limit) return hits
    }
  }
  return hits
}

export function locateHit(hit: Hit, value: string) {
  if (value === hit.tab.value) return hit.line
  const lines = value.split(/\r?\n/)
  if (lines[hit.line - 1] === hit.text) return hit.line
  const index = lines.indexOf(hit.text)
  return index < 0 || lines.lastIndexOf(hit.text) !== index ? undefined : index + 1
}
