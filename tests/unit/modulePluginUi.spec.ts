// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import React, { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { compareModuleNames } from '../../src/renderer/src/components/Sidebar/ModulePublicInfo'
import type { TreeNode } from '../../src/renderer/src/components/Sidebar/Sidebar'
import ModuleReferences, { withModuleReferences } from '../../src/renderer/src/components/Sidebar/ModuleReferences'
import { useModules } from '../../src/renderer/src/modules'

it('模块名称按英文在前、中文拼音在后排列，同前缀按后续字符比较', () => {
  const names = ['ADSL拨号类', 'HashMap_StrInt', '汇编类', '类_Accessible', '类_APIHOOK', '类_XMLHTTP',
    '类_编辑框菜单', '类_超级列表框', '类_磁盘信息', '类_队列', '_Cls_0x017DDB']
  expect([...names].reverse().sort(compareModuleNames)).toEqual(names)
})

it('停用插件时关闭模块面板并移除编辑器接口，重新启用后恢复工程引用', async () => {
  let enabled = true
  let refresh = () => {}
  const off = vi.fn()
  const modules = vi.fn(async () => ({ enabled, modules: enabled ? [{
    name: '测试', path: 'modules/测试.ycm', dependencies: [], symbols: [{
      name: '两倍', category: '子程序', returnType: '整数型', params: [], callable: true, description: '测试说明',
    }, {
      name: '相加', category: '子程序', returnType: '整数型', params: [], callable: true, description: '其他说明',
    }, { name: '普通填表', category: '类', params: [] },
    ...['置焦点','取标题'].map(name => ({ name, category: '类方法', ownerTypeName: '普通填表', params: [] }))],
  }] : [] }))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('React', React)
  vi.stubGlobal('api', { project: { modules }, on: (event: string, cb: () => void) => {
    expect(event).toBe('plugins:changed')
    refresh = cb
    return off
  } })
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const popup = frame.contentWindow!
  const close = vi.spyOn(popup, 'close').mockImplementation(() => {})
  vi.spyOn(popup, 'focus').mockImplementation(() => {})
  const launch = vi.spyOn(window, 'open').mockReturnValue(popup)
  const div = document.createElement('div')
  document.body.append(div)
  const root = createRoot(div)
  function EditorProbe() {
    const state = useModules('工程')
    return createElement('output', null, state.modules[0]?.symbols[0]?.name ?? '无模块')
  }
  let table: TreeNode | undefined
  const register = (_dir: string, node?: TreeNode) => { table = node }
  try {
    await act(async () => root.render(createElement(React.Fragment, null,
      createElement(ModuleReferences, { dir: '工程', register }), createElement(EditorProbe))))
    expect(modules).toHaveBeenCalledTimes(1)
    expect(div.querySelector('output')?.textContent).toBe('两倍')
    const project: TreeNode = { id: 'root', type: 'folder', label: '工程', children: [
      { id: '_cat_resources', type: 'folder', label: '资源' },
      { id: 'more', type: 'folder', label: '其他' },
    ] }
    expect(withModuleReferences(project, table).children?.map(n => n.label)).toEqual(['资源', '模块引用表', '其他'])
    expect(table?.children?.[0].label).toBe('测试 - 测试.ycm')
    expect(table?.referenceMenu?.find(item => item.label === '删除模块引用')?.disabled).toBe(true)
    await act(async () => table?.onActivate?.())
    expect(modules).toHaveBeenLastCalledWith('工程', 'add', '')
    expect(document.querySelector('dialog')).toBeNull()
    await act(async () => table?.referenceMenu?.find(item => item.label === '添加模块引用')?.run())
    expect(modules).toHaveBeenCalledTimes(3)
    await act(async () => table?.children?.[0].onActivate?.())
    expect(launch).toHaveBeenCalledOnce()
    const dialog = popup.document.querySelector('main')!
    expect(dialog.getAttribute('aria-label')).toBe('模块公开信息')
    expect(dialog.querySelector('table')?.textContent).toContain('两倍整数型✓测试说明')
    expect(dialog.querySelector('input[type=search]')).toBeTruthy()
    expect(dialog.textContent).not.toContain('添加模块')
    const command = dialog.querySelector('details button') as HTMLButtonElement
    await act(async () => command.click())
    expect(command.getAttribute('aria-pressed')).toBe('true')
    expect(dialog.querySelectorAll('table')).toHaveLength(1)
    expect(dialog.querySelector('table')?.getAttribute('aria-label')).toBe('两倍')
    await act(async () => { command.click(); command.click(); command.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    expect(dialog.querySelectorAll('table')).toHaveLength(1)
    expect(dialog.querySelector('article')?.textContent).not.toContain('其他说明')
    expect(dialog.querySelector('article button')).toBeNull()
    await act(async () => (dialog.querySelector('nav > button') as HTMLButtonElement).click())
    expect(dialog.querySelectorAll('table')).toHaveLength(5)
    const group = dialog.querySelector('nav details details')!
    expect(group.parentElement?.querySelector('summary')?.textContent).toBe('类（1）')
    expect(group.querySelector('summary [data-symbol="class"]')).toBeTruthy()
    expect(group.querySelectorAll('button [data-symbol="method"]')).toHaveLength(2)
    expect(command.querySelector('[data-symbol="sub"]')).toBeTruthy()
    await act(async () => group.querySelector('summary')!.click())
    expect(dialog.querySelectorAll('table')).toHaveLength(2)
    expect(dialog.querySelector('article')?.textContent).not.toContain('两倍')
    await act(async () => (group.querySelector('[aria-label="置焦点"]') as HTMLButtonElement).click())
    expect(dialog.querySelectorAll('table')).toHaveLength(1)
    expect(dialog.querySelector('table')?.getAttribute('aria-label')).toBe('普通填表.置焦点')
    enabled = false
    await act(async () => refresh())
    expect(document.querySelector('dialog')).toBeNull()
    expect(close).toHaveBeenCalledOnce()
    expect(table).toBeUndefined()
    expect(withModuleReferences(project, table)).toBe(project)
    expect(div.textContent).toBe('无模块')
    enabled = true
    await act(async () => refresh())
    expect(div.querySelector('output')?.textContent).toBe('两倍')
    expect(document.querySelector('dialog')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    div.remove()
    vi.restoreAllMocks()
    frame.remove()
    vi.unstubAllGlobals()
  }
  expect(off).toHaveBeenCalledTimes(1)
})
