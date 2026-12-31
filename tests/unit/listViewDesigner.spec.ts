// @vitest-environment jsdom
/// <reference types="vitest/jsdom" />
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import React, { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import Sidebar from '../../src/renderer/src/components/Sidebar/Sidebar'
import VisualDesigner, { type DesignControl, type DesignForm, type LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'
import iext from '../../lib/iext/iext.window-units.json'

const units = iext.windowUnits.map(unit => ({ ...unit, libraryName: 'iext' })) as LibWindowUnit[]
const listViewUnit = units.find(unit => unit.name === '超级列表框')!
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('React', React)
  vi.stubGlobal('localStorage', jsdom.window.localStorage)
  localStorage.clear()
  vi.stubGlobal('api', {
    library: { getWindowUnits: vi.fn(async () => units) },
    on: vi.fn(() => () => {}),
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function propertySelect(name: string): HTMLSelectElement {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="编辑${name}"]`)
  expect(select, `${name}应显示为支持库定义的可编辑下拉属性`).not.toBeNull()
  return select!
}

async function choose(name: string, value: string) {
  await act(async () => {
    const select = propertySelect(name)
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it.each([
  ['从 .e 导入（仅库标识）', undefined],
  ['从工具箱拖入（完整类型标识）', 'ListView'],
])('%s的超级列表框显示完整属性并即时重画四种视图', async (_origin, typeId) => {
  const control: DesignControl = {
    id: 'list', type: '超级列表框', libraryId: 'iext', typeId, name: '超级列表框_数据',
    left: 0, top: 0, width: 464, height: 320, text: '', visible: true, enabled: true,
    properties: { 类型: 0 },
  }
  let latest: DesignForm = { name: '_启动窗口', title: '测试', width: 600, height: 400, controls: [control] }
  let replaceForm: (form: DesignForm) => void = () => {}
  const changes = vi.fn()
  function Workbench() {
    const [form, setForm] = useState(latest)
    latest = form
    replaceForm = setForm
    return createElement(React.Fragment, null,
      createElement(Sidebar, {
        width: 260, onResize: () => {}, activeTab: 'property',
        selection: { kind: 'control', control: form.controls[0], form },
        onPropertyChange: (kind, id, name, value) => {
          changes(kind, id, name, value)
          setForm(previous => ({ ...previous, controls: previous.controls.map(item => item.id === id
            ? { ...item, properties: { ...item.properties, [name]: value } } : item) }))
        },
      }),
      createElement(VisualDesigner, { form, windowUnits: units, onChange: setForm, onSelectControl: () => {} }))
  }
  await act(async () => root.render(createElement(Workbench)))

  const propertyNames = [...host.querySelectorAll('.prop-table .prop-name')].map(row => row.textContent)
  expect(propertyNames).toEqual(['控件名称', '控件类型', ...listViewUnit.properties.filter(prop => !prop.isReadOnly).map(prop => prop.name)])
  expect(propertySelect('类型').options.length).toBe(4)
  expect(host.querySelector('.vd-compatibility-warning')).toBeNull()

  for (const [index, view] of ['large-icon', 'small-icon', 'list', 'report'].entries()) {
    await choose('类型', String(index))
    expect(changes).toHaveBeenLastCalledWith('control', 'list', '类型', index)
    expect(latest.controls[0].properties.类型).toBe(index)
    expect(host.querySelector('.vd-preview-listview')?.getAttribute('data-view')).toBe(view)
    expect(propertySelect('类型').value).toBe(String(index))
    expect(host.querySelectorAll('.vd-preview-listview-header')).toHaveLength(index === 3 ? 1 : 0)
  }

  await choose('无表头', '1')
  expect(latest.controls[0].properties.无表头).toBe(true)
  expect(host.querySelector('.vd-preview-listview-header')).toBeNull()
  await choose('无表头', '0')
  expect(host.querySelector('.vd-preview-listview-header')).not.toBeNull()

  const saved = JSON.stringify(latest)
  await act(async () => replaceForm(JSON.parse(saved)))
  expect(propertySelect('类型').value).toBe('3')
  expect(host.querySelector('.vd-preview-listview')?.getAttribute('data-view')).toBe('report')
  expect(latest.controls[0].properties).toEqual({ 类型: 3, 无表头: false })
})
