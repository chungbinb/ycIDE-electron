import { diffArrays } from 'diff'

// 行号使用编辑器内部的零基索引。相邻删除与新增按顺序配对，剩余部分才是纯增删。
export function sourceDiff(base: string, source: string) {
  const lines = (text: string) => text ? text.replace(/\r\n?/g, '\n').split('\n') : []
  const changes = diffArrays(lines(base), lines(source))
  const diffAddedLines = new Set<number>()
  const diffEditedLines = new Set<number>()
  const diffDeletedTextAfterLines = new Map<number, string>()
  let row = 0
  for (let i = 0; i < changes.length;) {
    const change = changes[i]
    if (!change.added && !change.removed) {
      row += change.count
      i++
      continue
    }
    const removed = change.removed ? changes[i++].value : []
    const inserted = changes[i]?.added ? changes[i++].count : 0
    for (let j = 0; j < inserted; j++) {
      const target = j < removed.length ? diffEditedLines : diffAddedLines
      target.add(row++)
    }
    if (removed.length > inserted) {
      diffDeletedTextAfterLines.set(Math.max(0, row - 1), removed.slice(inserted).join('\n'))
    }
  }
  return {
    diffAddedLines, diffEditedLines, diffDeletedTextAfterLines,
    diffDeletedAfterLines: new Set(diffDeletedTextAfterLines.keys()),
  }
}
