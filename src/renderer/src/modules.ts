import { useSyncExternalStore } from 'react'
import type { ModuleState, ModuleAction } from '../../shared/modules'

export function moduleCategoryLabel(category: string): string {
  return category === '数据类型' ? '自定义数据类型' : category
}

const empty: ModuleState = { enabled: false, modules: [] }
function createStore(dir: string) {
  let state = { ...empty, busy: false, error: '' }
  const listeners = new Set<() => void>()
  let sequence = 0
  let unsubscribe: (() => void) | undefined
  const publish = (value: typeof state) => {
    state = value
    listeners.forEach(fn => fn())
  }
  async function update(action: ModuleAction = 'list', ref = '', reset = false) {
    const id = ++sequence
    publish({ ...(reset ? empty : state), busy: true, error: '' })
    try {
      const value = await window.api.project.modules(dir, action, ref)
      if (sequence === id) publish({ ...value, busy: false, error: '' })
    } catch (err) {
      if (sequence === id) publish({ ...state, enabled: true, busy: false, error: String(err) })
    }
  }
  const store = {
    update, snapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn)
      if (listeners.size === 1 && dir && typeof window.api?.project?.modules === 'function') {
        stores.set(dir, store)
        unsubscribe = window.api.on('plugins:changed', () => void update('list', '', true))
        void update()
      }
      return () => {
        listeners.delete(fn)
        if (!listeners.size) {
          ++sequence
          unsubscribe?.()
          stores.delete(dir)
          state = { ...empty, busy: false, error: '' }
        }
      }
    },
  }
  return store
}
const stores = new Map<string, ReturnType<typeof createStore>>()
export function useModules(dir = '') {
  let store = stores.get(dir)
  if (!store) {
    store = createStore(dir)
    stores.set(dir, store)
  }
  const state = useSyncExternalStore(store.subscribe, store.snapshot)
  return { ...state, update: store.update }
}

export function moduleCommands(modules: ModuleState['modules']) {
  return modules.flatMap(mod => mod.symbols.filter(s => s.category !== '类' && s.category !== '数据类型').map(s => ({
    ...s, category: s.resourceSize == null ? s.category : s.category + '常量', libraryName: mod.name, englishName: '', isMember: !!s.ownerTypeName,
    description: '[' + mod.name + (s.callable ? ']' : s.sourceAvailable ? ' · 按需编译]' : ' · 仅可浏览]') + ' ' + s.description,
  })))
}
