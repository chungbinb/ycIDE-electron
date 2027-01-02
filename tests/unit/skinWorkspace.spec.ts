// @vitest-environment jsdom
import { it, expect } from 'vitest'
import {
  projectDocuments,
  findLines,
  locateHit,
} from '../../src/renderer/src/workbench/skins/projectNavigation'
import { workspaceIndex } from '../../src/renderer/src/languages/eyc/workspaceIndex'
import { useClipHistory } from '../../src/renderer/src/stores/clipHistory'
import { openAssemblies } from '../../src/renderer/src/workbench/skins/SourceNavigation'

it('未保存覆盖磁盘，同名程序集保留路径，残缺声明不串组', () => {
  const index = workspaceIndex(
    ['a', 'b'].map((dir) => ({ filePath: dir + '/x.eyc', text: '.程序集 同名\n.子程序 旧名' }))
  )
  const tabs = projectDocuments(
    [
      {
        filePath: 'a/x.eyc',
        id: 'x',
        label: 'x',
        language: 'eyc',
        value: '.程序集 同名\n.子程序 新名\n.程序集 \n.子程序 另一项',
        savedValue: '',
      },
    ],
    index
  )
  expect(tabs).toHaveLength(2)
  expect(openAssemblies(tabs).map((g) => g.methods.map((m) => m.name))).toEqual([
    ['新名'],
    ['另一项'],
    ['旧名'],
  ])
  expect(projectDocuments([], index)[1]).toBe(tabs[1])
  expect(projectDocuments([], workspaceIndex([], index))).toEqual([])
  const hit = findLines(tabs, '旧名')[0]
  expect(locateHit(hit, '\n' + hit.tab.value)).toBe(3)
  expect(locateHit(hit, '')).toBeUndefined()
  expect(locateHit(hit, '\n\n' + hit.text + '\n' + hit.text)).toBeUndefined()
})
it('剪辑默认关闭，拒绝敏感和超长文本，去重、限量、删除、关闭即清空', () => {
  const state = useClipHistory.getState
  const { enable, record, remove } = state()
  record('x')
  enable(true)
  for (const text of ['密码 = "x"', 'API_KEY: x', '-----BEGIN PRIVATE KEY-----', 'x'.repeat(8193)])
    record(text)
  expect(state().entries).toEqual([])
  for (let i = 0; i < 52; i++) record(String(i))
  record('2')
  expect(state().entries).toHaveLength(50)
  expect(state().entries[0]).toBe('2')
  remove('2')
  expect(state().entries).toHaveLength(49)
  enable(false)
  expect(state().entries).toEqual([])
})
