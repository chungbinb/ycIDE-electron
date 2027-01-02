import { useEffect, useMemo, useState } from 'react'
import { commandSymbols } from '../../languages/eyc/workspaceIndex'
import type { CompletionItem } from './editorCoreUtils'

export interface LibraryCompletionType {
  name: string
  isEnum?: boolean
  members?: Array<{ name: string; type: string; value?: string; description?: string }>
}

interface Detail {
  name?: string
  dataTypes?: LibraryCompletionType[]
  constants?: Array<{ name?: string; englishName?: string; description?: string; value?: string }>
}

type Source = Pick<Window['api']['library'], 'getList' | 'getAllCommands' | 'getInfo'>

// 同一代支持库的并发请求共享读操作，读取失败可以重试。每个项目/平台独立持有，
// 旧请求只会写回旧对象，不会覆盖新项目或切换支持库之后的数据。
function once<T>(load: () => Promise<T>) {
  let pending: Promise<T> | undefined
  return () =>
    (pending ??= load().catch((error) => {
      pending = undefined
      throw error
    }))
}

async function readMetadata(api: Source) {
  const list = (await api.getList(true)) as Array<{ name: string; loaded?: boolean }>
  const loadedLibs = (list || []).filter((lib) => lib?.loaded !== false)
  const detailList = (await Promise.all(loadedLibs.map((lib) => api.getInfo(lib.name)))) as Array<Detail | null>
  const types = new Map<string, LibraryCompletionType>()
  const constants: Array<{
    name: string
    englishName: string
    description: string
    value: string
    libraryName: string
  }> = []
  const constSeen = new Set<string>()
  for (let i = 0; i < detailList.length; i++) {
    const detail = detailList[i]
    const libName = (detail?.name || loadedLibs[i]?.name || '支持库').trim()
    for (const dt of detail?.dataTypes || []) {
      const name = (dt?.name || '').trim()
      if (name && !dt.isEnum && !types.has(name)) types.set(name, dt)
      if (!name || !dt.isEnum) continue
      for (const field of dt.members || []) {
        const key = name + '.' + field.name
        if (!field.name || field.value == null || constSeen.has(key)) continue
        const value = Number.isFinite(Number(field.value)) ? String(Number(field.value)) : String(field.value)
        constSeen.add(key)
        constants.push({
          name: key,
          englishName: '',
          description: field.description || '',
          value,
          libraryName: libName,
        })
      }
    }

    for (const c of detail?.constants || []) {
      const name = (c?.name || '').trim()
      if (!name) continue
      const key = name
      if (constSeen.has(key)) continue
      constSeen.add(key)
      constants.push({
        name,
        englishName: (c?.englishName || '').trim(),
        description: (c?.description || '').trim(),
        value: (c?.value || '').trim(),
        libraryName: libName,
      })
    }
  }
  const symbols = detailList.flatMap((info, i) =>
    info
      ? commandSymbols([
          ...(info.constants || [])
            .filter((c) => !!c.name)
            .map((c) => ({ name: '#' + c.name, libraryName: loadedLibs[i].name })),
          ...(info.dataTypes || []).map((t) => ({
            name: t.name,
            category: '数据类型',
            libraryName: loadedLibs[i].name,
          })),
        ])
      : []
  )
  return { types: [...types.values()], constants, symbols }
}

export function createEditorLibraries(api: Source, platform = 'windows') {
  return {
    commands: once(async () => {
      const items = (await api.getAllCommands(platform)) as CompletionItem[]
      return { items, symbols: commandSymbols(items) }
    }),
    metadata: once(() => readMetadata(api)),
  }
}
export type EditorLibraries = ReturnType<typeof createEditorLibraries>

// 一个 Editor 管理所有标签、MDI 和分离文档，只注册一个支持库变更监听器。
export function useEditorLibraries(projectDir?: string, platform?: string) {
  const [revision, setRevision] = useState(0)
  useEffect(() => window.api.on('library:loaded', () => setRevision((n) => n + 1)), [])
  return useMemo(
    () => ({ projectDir, revision, ...createEditorLibraries(window.api.library, platform) }),
    [projectDir, platform, revision]
  )
}
