import { describe, expect, it } from 'vitest'
import iextUnits from '../../lib/iext/iext.window-units.json'
import krnlnUnits from '../../lib/krnln/window-units.json'
import { findWindowControlUnit, normalizeLibraryId, windowUnitSupportsTarget } from '../../src/shared/plugin/windowControls'

const listView = { ...iextUnits.windowUnits.find(unit => unit.englishName === 'ListView')!, libraryName: 'iext' }
const externalListView = { ...listView, libraryName: 'external' }
const commonDlg = { ...krnlnUnits.windowUnits.find(unit => unit.name === '通用对话框')!, libraryName: 'krnln' }

describe('window control metadata identity', () => {
  it('restores the complete property definitions for imported controls without a type ID', () => {
    const unit = findWindowControlUnit([listView, externalListView], { type: '超级列表框', libraryId: 'iext' })
    expect(unit).toBe(listView)
    expect(unit?.properties.find(property => property.name === '类型')?.pickOptions).toEqual([
      '大图标列表框', '小图标列表框', '普通列表框', '报表列表框',
    ])
    expect(unit?.properties.some(property => property.name === '报表列')).toBe(true)
  })

  it('accepts a localized or English type within the named library', () => {
    expect(findWindowControlUnit([listView], { type: 'ListView', libraryId: 'iext' })).toBe(listView)
    expect(findWindowControlUnit([externalListView], { type: '超级列表框', libraryId: 'iext' })).toBeUndefined()
  })

  it('uses complete stable identities even after the display name changes', () => {
    expect(findWindowControlUnit([listView, externalListView], {
      type: '显示名已修改', libraryId: 'iext', typeId: 'ListView',
    })).toBe(listView)
  })

  it('does not fall back to a matching display name when a stable identity is wrong', () => {
    expect(findWindowControlUnit([listView], {
      type: '超级列表框', libraryId: 'external', typeId: 'ListView',
    })).toBeUndefined()
    expect(findWindowControlUnit([listView], {
      type: '超级列表框', libraryId: 'iext', typeId: 'MissingControl',
    })).toBeUndefined()
    expect(findWindowControlUnit([listView], { type: '超级列表框', typeId: 'ListView' })).toBeUndefined()
  })

  it('rejects ambiguous controls instead of choosing the first same-named definition', () => {
    expect(findWindowControlUnit([listView, externalListView], { type: '超级列表框' })).toBeUndefined()
    expect(findWindowControlUnit([listView, { ...listView, englishName: 'AnotherList' }], {
      type: '超级列表框', libraryId: 'iext',
    })).toBeUndefined()
    expect(findWindowControlUnit([listView, externalListView], {
      type: '超级列表框', typeId: 'ListView',
    })).toBeUndefined()
  })

  it('keeps legacy controls without stable identity working when their type is unique', () => {
    expect(findWindowControlUnit([listView], { type: '超级列表框' })).toBe(listView)
    expect(findWindowControlUnit([listView], { type: 'ListView' })).toBe(listView)
  })

  it('normalizes support library ids recorded as file names, paths or mixed case', () => {
    expect(normalizeLibraryId('krnln.fnr')).toBe('krnln')
    expect(normalizeLibraryId('C:\\Program Files\\易语言\\lib\\iext.fne')).toBe('iext')
    expect(normalizeLibraryId('IEXT.DLL')).toBe('iext')
    expect(normalizeLibraryId('')).toBe('')
    expect(normalizeLibraryId(undefined)).toBe('')
  })

  it('resolves controls imported from .e whose library id is a support library file name', () => {
    // 导入工程把支持库记成 krnln.fnr / iext.fnr：旧实现按全等比较，导入的组件会被判成「不支持」。
    expect(findWindowControlUnit([commonDlg], { type: '通用对话框', libraryId: 'krnln.fnr' })).toBe(commonDlg)
    expect(findWindowControlUnit([listView], { type: '超级列表框', libraryId: 'iext.fnr' })).toBe(listView)
    expect(findWindowControlUnit([listView], { type: '超级列表框', libraryId: 'C:\\易语言\\lib\\iext.fne' })).toBe(listView)
    expect(findWindowControlUnit([listView], { type: '超级列表框', libraryId: 'IEXT' })).toBe(listView)
    expect(findWindowControlUnit([commonDlg], { type: '通用对话框', typeId: 'CommonDlg', libraryId: 'krnln.fnr' })).toBe(commonDlg)
    // 归一化不能把不同支持库混为一谈
    expect(findWindowControlUnit([commonDlg], { type: '通用对话框', libraryId: 'iext.fnr' })).toBeUndefined()
  })

  it('keeps functional components supported on windows targets', () => {
    // 时钟 / 通用对话框 / 菜单 / 拖放对象没有窗口类名，也未声明目标平台：
    // 旧实现把它们当成「不支持任何平台」，组件箱不列出、已放置控件还会被标红。
    const timer = { englishName: 'Timer', toolboxCategory: '功能组件' }
    expect(windowUnitSupportsTarget({ englishName: 'Unknown' }, 'windows')).toBe(false)
    expect(windowUnitSupportsTarget({ ...timer, supportedTargets: [] }, 'windows')).toBe(false)
    expect(windowUnitSupportsTarget({ ...timer, controlAdapters: ['eui'] }, 'windows')).toBe(false)
    for (const target of ['windows', 'windows-x64', 'windows-x86', 'windows-arm64']) {
      expect(windowUnitSupportsTarget(timer, target)).toBe(true)
    }
    expect(windowUnitSupportsTarget(timer, 'linux-x64')).toBe(false)
    const button = { englishName: 'Button', className: 'BUTTON' }
    expect(windowUnitSupportsTarget(button, 'windows-x64')).toBe(true)
    expect(windowUnitSupportsTarget(button, 'linux-x64')).toBe(false)
    const declared = { englishName: 'Special', supportedTargets: ['windows-x86'] }
    expect(windowUnitSupportsTarget(declared, 'windows-x86')).toBe(true)
    expect(windowUnitSupportsTarget(declared, 'windows-x64')).toBe(false)
  })
})
