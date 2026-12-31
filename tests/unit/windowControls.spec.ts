import { describe, expect, it } from 'vitest'
import iextUnits from '../../lib/iext/iext.window-units.json'
import { findWindowControlUnit } from '../../src/shared/plugin/windowControls'

const listView = { ...iextUnits.windowUnits.find(unit => unit.englishName === 'ListView')!, libraryName: 'iext' }
const externalListView = { ...listView, libraryName: 'external' }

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
})
