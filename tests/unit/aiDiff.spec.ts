import { expect, test } from 'vitest'
import { sourceDiff } from '../../src/renderer/src/components/Editor/aiDiff'

test('混合修改按当前源码定位，删除占位保留原文', () => {
  const diff = sourceDiff('首行\r\n旧行\r\n中间\r\n删一\r\n删二\r\n末尾', '首行\n新行\n新增\n中间\n末尾')
  expect([...diff.diffEditedLines]).toEqual([1])
  expect([...diff.diffAddedLines]).toEqual([2])
  expect([...diff.diffDeletedTextAfterLines]).toEqual([[3, '删一\n删二']])
})

test('连续修改引起的行号移动与还原', () => {
  const base = '开头\n不变\n原文'
  const first = sourceDiff(base, '开头\n不变\n修改')
  expect([...first.diffEditedLines]).toEqual([2])
  const second = sourceDiff(base, '插入\n开头\n不变\n修改')
  expect([...second.diffAddedLines]).toEqual([0])
  expect([...second.diffEditedLines]).toEqual([3])
  const reverted = sourceDiff(base, base)
  expect(reverted.diffAddedLines.size + reverted.diffEditedLines.size + reverted.diffDeletedAfterLines.size).toBe(0)
})
