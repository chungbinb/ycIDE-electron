// @vitest-environment jsdom
/// <reference types="vitest/jsdom" />
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import React, { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import Sidebar from '../../src/renderer/src/components/Sidebar/Sidebar'
import VisualDesigner, { type DesignControl, type DesignForm, type LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'
import { initialProperties, resolveControlPropValue } from '../../src/renderer/src/components/Editor/designProperties'
import krnln from '../../lib/krnln/window-units.json'

const units = krnln.windowUnits.map(unit => ({ ...unit, libraryName: 'krnln' })) as LibWindowUnit[]
const comboUnit = units.find(unit => unit.name === '组合框')!
const curSelProp = comboUnit.properties.find(prop => prop.name === '现行选中项')!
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

function comboControl(properties: DesignControl['properties']): DesignControl {
  return {
    id: 'combo', type: '组合框', libraryId: 'krnln', typeId: 'ComboBox', name: '组合框1',
    left: 0, top: 0, width: 160, height: 24, text: '', visible: true, enabled: true, properties,
  }
}

async function renderCombo(control: DesignControl) {
  let latest: DesignForm = { name: '_启动窗口', title: '测试', width: 600, height: 400, controls: [control] }
  function Workbench() {
    const [form, setForm] = useState(latest)
    latest = form
    return createElement(React.Fragment, null,
      createElement(Sidebar, {
        width: 260, onResize: () => {}, activeTab: 'property',
        selection: { kind: 'control', control: form.controls[0], form },
        onPropertyChange: (kind, id, name, value) => setForm(previous => ({ ...previous, controls: previous.controls.map(item => item.id === id
          ? { ...item, properties: { ...item.properties, [name]: value } } : item) })),
      }),
      createElement(VisualDesigner, { form, windowUnits: units, onChange: setForm, onSelectControl: () => {} }))
  }
  await act(async () => root.render(createElement(Workbench)))
  return () => latest
}

it('组合框默认现行选中项为 -1，预览显示空白，0 显示第一项', async () => {
  const defaults = initialProperties('krnln', '组合框')
  expect(defaults['现行选中项']).toBe(-1)
  expect(resolveControlPropValue(curSelProp, comboControl(defaults))).toBe(-1)
  // 旧窗体未保存「现行选中项」时属性面板同样显示 -1，而不是类型默认的 0
  expect(resolveControlPropValue(curSelProp, comboControl({}))).toBe(-1)

  const latest = await renderCombo(comboControl({ ...defaults, 列表项目: '甲\n乙\n丙' }))
  const previewText = () => host.querySelector('.vd-preview-combo .vd-preview-combo-text')?.textContent
  expect(previewText()).toBe('')
  expect(host.querySelector('[aria-label="编辑现行选中项，当前值 -1"]')?.textContent).toBe('-1')

  await act(async () => {
    host.querySelector<HTMLSpanElement>('[aria-label*="现行选中项"]')!.click()
  })
  await act(async () => {
    const input = host.querySelector<HTMLInputElement>('input.prop-edit-input')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, '0')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(latest().controls[0].properties['现行选中项']).toBe(0)
  expect(previewText()).toBe('甲')

  await act(async () => {
    host.querySelector<HTMLSpanElement>('[aria-label*="现行选中项"]')!.click()
  })
  await act(async () => {
    const input = host.querySelector<HTMLInputElement>('input.prop-edit-input')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, '-1')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(latest().controls[0].properties['现行选中项']).toBe(-1)
  expect(previewText()).toBe('')
})

it('现行选中项越界或未设置时预览同样为空白', async () => {
  await renderCombo(comboControl({ 列表项目: '甲\n乙', 现行选中项: 5 }))
  expect(host.querySelector('.vd-preview-combo .vd-preview-combo-text')?.textContent).toBe('')
  await act(async () => root.unmount())
  root = createRoot(host)
  await renderCombo(comboControl({ 列表项目: '甲\n乙' }))
  expect(host.querySelector('.vd-preview-combo .vd-preview-combo-text')?.textContent).toBe('')
})
