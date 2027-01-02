// ycide.lang-eyc 语言服务：项目级符号索引（设计稿 §6.2 eyc/symbols）。
// 全局变量、常量与资源名、DLL 命令、自定义数据类型、类与公开方法、窗口与控件、窗口组件。
// 优先用已打开标签页里的最新内容（含未保存修改），再读盘补齐未打开的文件。
// 共享索引和独立编辑窗口按同一份文档快照解析成员。

import { workspaceIndex, type WorkspaceIndex } from './workspaceIndex'
import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import type { EditorTab } from '../../components/Editor/Editor'
import type { LibWindowUnit } from '../../components/Editor/VisualDesigner'
import { eycToYiFormat } from '../../components/Editor/eycFormat'
import { parseLines } from '../../components/Editor/eycBlocks'
import { windowUnitKey, type WindowControlIdentity } from '../../../../shared/plugin/windowControls'
import { projectSourcePath, sourcePathKey } from './projectCallables'

type WindowControlSymbol = WindowControlIdentity & { name: string; properties?: Record<string, unknown> }
type WinControlEntry = { path: string; source: string; name: string; controls: WindowControlSymbol[]; subs: string[]; menus?: string[] }

export function windowControlSymbolType({ type, libraryId, typeId }: WindowControlIdentity) {
  if (libraryId === undefined && typeId === undefined) return type
  return windowUnitKey({ name: type, libraryName: libraryId || '', englishName: typeId || '' })
}

function windowSubroutines(text: string) {
  const names: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const name = /^\s*\.子程序\s+([^,，\n]+)/.exec(line)?.[1].trim()
    if (name) names.push(name)
  }
  return names
}

// 窗口菜单项在源码里也是可引用的对象名（如「弹出菜单 (菜单, , )」），按菜单树逐级收集名称。
export function windowMenuNames(items: unknown): string[] {
  const names: string[] = []
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const name = String((item as { name?: unknown }).name ?? '').trim()
      if (name) names.push(name)
      walk((item as { children?: unknown }).children)
    }
  }
  walk(items)
  return names
}

// 以文件路径覆盖整个窗口。只按名称合并会让已改名、已删除的组件从磁盘重新出现。
export function windowSymbols(disk: WinControlEntry[], tabs: EditorTab[], topLevel: string) {
  const unopened = new Map(disk.map(win => [sourcePathKey(win.path), win]))
  const sources = new Map(tabs.filter(tab => tab.language === 'eyc').map(tab => [sourcePathKey(tab.filePath || tab.id), tab.value]))
  const projectWindows: WinControlEntry[] = []
  for (const tab of tabs) {
    if (tab.language !== 'efw') continue
    const path = tab.filePath || tab.id
    const key = sourcePathKey(path)
    const previous = unopened.get(key)
    unopened.delete(key)
    const form = tab.formData
    if (!form) continue
    const source = form.sourceFile || form.name + '.eyc'
    const subs = previous && sourcePathKey(previous.source) === sourcePathKey(source) ? previous.subs : []
    projectWindows.push({ path, name: form.name, source, controls: form.controls, subs, menus: windowMenuNames(form.menu) })
  }
  projectWindows.push(...unopened.values())
  // A4 会一次改动窗口和关联程序集，未保存的事件名也要同步到其他窗口的补全。
  for (const [i, win] of projectWindows.entries()) {
    const directory = win.path.slice(0, Math.max(win.path.lastIndexOf('/'), win.path.lastIndexOf('\\')) + 1)
    const path = /^(?:[a-z]:|[\\/])/i.test(win.source) ? win.source : directory + win.source
    const source = sources.get(sourcePathKey(path))
    if (source !== undefined) projectWindows[i] = { ...win, subs: windowSubroutines(source) }
  }

  const controlsForSource = (sourceFileName: string) => {
    const items: Array<{ name: string; type: string; properties?: WindowControlSymbol['properties'] }> = []
    const seen = new Set<string>()
    const add = (control: WindowControlSymbol) => {
      const key = control.name.trim()
      if (!key || seen.has(key)) return
      seen.add(key)
      items.push({ name: key, type: windowControlSymbolType(control), properties: control.properties })
    }
    const include = (win: WinControlEntry) => {
      add({name:win.name, type:topLevel})
      win.controls.forEach(add)
      for (const menu of win.menus ?? []) add({ name: menu, type: '菜单' })
    }
    // 独立编辑窗口按自身关联的程序集优先处理同名组件，与当前焦点无关。
    const file = sourceFileName.toLowerCase()
    const own = projectWindows.find(win => win.source.replace(/^.*[\\/]/,'').toLowerCase() === file)
      ?? projectWindows.find(win => win.name.toLowerCase() + '.eyc' === file ||
        win.path.replace(/^.*[\\/]/,'').replace(/\.efw$/i,'.eyc').toLowerCase() === file)
    if (own) include(own)
    for (const win of projectWindows) if (win !== own) include(win)
    return items
  }
  return { projectWindows, controlsForSource }
}

export interface ProjectDllParam {
  name: string
  type: string
  description: string
  optional: boolean
  isVariable: boolean
  isArray: boolean
}

export interface ProjectDllCommand {
  name: string
  returnType: string
  description: string
  params: ProjectDllParam[]
  // .指针命令：通过函数地址间接调用，第一个参数固定为函数地址
  isIndirect?: boolean
}

/** 易语言源码类文档（表格编辑器打开的语言 ID） */
export function isEycSourceLanguage(language?: string): boolean {
  return language === 'eyc'
    || language === 'egv'
    || language === 'ecs'
    || language === 'edt'
    || language === 'ell'
    || language === 'erc'
}

export interface UseEycProjectSymbolsParams {
  projectDir?: string
  tabs: EditorTab[]
  /** 防抖后的标签页：声明类符号不随普通代码行输入变化，避免每次按键都全量重扫 */
  debouncedTabs: EditorTab[]
  targetPlatform: string
}

export function useEycProjectSymbols({ projectDir, tabs, debouncedTabs, targetPlatform }: UseEycProjectSymbolsParams) {

  const [projectGlobalVars, setProjectGlobalVars] = useState<Array<{ name: string; type: string }>>([])
  const [projectConstants, setProjectConstants] = useState<Array<{ name: string; value: string; kind?: 'constant' | 'resource' }>>([])
  const [projectDllCommands, setProjectDllCommands] = useState<ProjectDllCommand[]>([])
  const [projectDataTypes, setProjectDataTypes] = useState<Array<{ name: string; fields: Array<{ name: string; type: string }> }>>([])
  // 首轮枚举没有结束时还不能判定跨文件定义不存在。空数组表示已经读完但没有命中。
  const [diskSources, setProjectSources] = useState<Array<{ filePath: string; text: string }>>()
  const previous = useRef<{dir?:string; index:WorkspaceIndex} | undefined>(undefined)
  const tabPaths=JSON.stringify(tabs.map(t=>t.filePath))
  const [refresh, setRefresh] = useState(0)
  useEffect(()=>{
    setProjectSources(undefined)
    const invalidate=()=>setRefresh(n=>n+1)
    window.addEventListener('focus',invalidate)
    window.addEventListener('ycide:project-index-change',invalidate)
    return ()=>{window.removeEventListener('focus',invalidate);window.removeEventListener('ycide:project-index-change',invalidate)}
  },[projectDir])
  const projectSources=useMemo(()=>{
    const open=new Map(tabs.filter(t=>t.filePath).map(t=>[sourcePathKey(t.filePath!),t.value]))
    return (diskSources ?? []).flatMap(s=>{
      if (!projectDir || !sourcePathKey(s.filePath).startsWith(sourcePathKey(projectDir).replace(/\/$/,'')+'/')) return []
      const text=open.get(sourcePathKey(s.filePath))
      return [text===undefined || text===s.text ? s : {...s,text}]
    })
  },[diskSources,tabs,projectDir])
  const workspace=useMemo(()=>workspaceIndex(projectSources,previous.current?.dir===projectDir ? previous.current?.index : undefined),[projectDir,projectSources])
  useEffect(()=>{ previous.current={dir:projectDir,index:workspace} },[projectDir,workspace])
  const projectCallables=workspace.callables
  const [windowUnits, setWindowUnits] = useState<LibWindowUnit[]>([])

  // 换工程时清空旧库。同一工程切换目标平台时保留现有定义，等新支持状态一次性替换，
  // 避免在等待查询的几毫秒内把所有已放置控件误报为“支持库未加载”。
  useEffect(() => { setWindowUnits([]) }, [projectDir])
  useEffect(() => {
    let version = 0
    const loadWindowUnits = async () => {
      const request = ++version
      try {
        const units = await window.api.library.getWindowUnits(targetPlatform, projectDir)
        if (request === version) setWindowUnits(units)
      } catch (error) {
        if (request !== version) return
        console.error('[window-ui] 无法加载项目窗口组件', error)
        setWindowUnits([])
      }
    }
    void loadWindowUnits()
    const dispose = window.api.on('library:loaded', loadWindowUnits)
    return () => { version++; dispose() }
  }, [targetPlatform, projectDir])

  // 收集项目内全局变量（.egv + 已打开标签页），用于 EYC 补全
  useEffect(() => {
    let cancelled = false

      const parseGlobalVars = (content: string, out: Map<string, string>) => {
      const re = /^\s*\.全局变量\s+([^,\s]+)(?:\s*,\s*([^,\s]+))?/gm
      let m: RegExpExecArray | null
      while ((m = re.exec(content)) !== null) {
        const name = (m[1] || '').trim()
        const type = (m[2] || '').trim()
        if (name && !out.has(name)) out.set(name, type)
      }
    }

    ;(async () => {
      if (!projectDir) {
        if (!cancelled) setProjectGlobalVars([])
        return
      }

      const vars = new Map<string, string>()

      // 优先使用已打开标签页中的最新内容（含未保存修改）
      for (const t of debouncedTabs) {
        if ((t.language === 'egv' || t.language === 'eyc' || t.language === 'ecs' || t.language === 'edt' || t.language === 'ell' || t.language === 'erc') && t.value) {
          parseGlobalVars(eycToYiFormat(t.value), vars)
        }
      }

      // 读取磁盘上的 .egv 文件，补齐未打开文件中的全局变量
      const openedPaths = new Set(tabs.filter(t => t.filePath).map(t => t.filePath!))
      const files = await window.api?.file?.readDir(projectDir)
      if (files) {
        for (const f of files as string[]) {
          if (!f.toLowerCase().endsWith('.egv')) continue
          const fp = projectSourcePath(projectDir, f)
          if (openedPaths.has(fp)) continue
          const content = await window.api?.project?.readFile(fp)
          if (content) parseGlobalVars(content, vars)
        }
      }

      if (!cancelled) {
        setProjectGlobalVars([...vars.entries()].map(([name, type]) => ({ name, type })))
      }
    })()

    return () => { cancelled = true }
  }, [projectDir, debouncedTabs])

  // 收集项目内 DLL 命令（.ell + 已打开标签页），用于 .eyc 代码补全
  useEffect(() => {
    let cancelled = false

    const splitCSV = (text: string): string[] => {
      const result: string[] = []
      let cur = ''
      let inQ = false
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (inQ) { cur += ch; if (ch === '"' || ch === '\u201d') inQ = false; continue }
        if (ch === '"' || ch === '\u201c') { inQ = true; cur += ch; continue }
        // \u884c\u5c3e\u88f8\u9017\u53f7\u4e5f\u89c6\u4e3a\u5206\u9694\u7b26\uff0c\u907f\u514d\u201c\u540d\u79f0,\u201d\u88ab\u5e76\u5165\u5b57\u6bb5
        if (ch === ',' && (i + 1 === text.length || text[i + 1] === ' ')) {
          result.push(cur)
          cur = ''
          i++
          continue
        }
        cur += ch
      }
      result.push(cur)
      return result
    }

    const unquote = (s: string): string => {
      if (!s) return ''
      if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith('\u201c') && s.endsWith('\u201d'))) return s.slice(1, -1)
      return s
    }

    const parseDllCommands = (content: string, out: Map<string, ProjectDllCommand>) => {
      const lines = content.split('\n')
      let current: ProjectDllCommand | null = null

      for (const raw of lines) {
        const t = raw.replace(/[\r\t]/g, '').trim()
        if (!t || t.startsWith("'")) continue

        if (t.startsWith('.DLL命令 ')) {
          const fields = splitCSV(t.slice('.DLL命令 '.length))
          const name = (fields[0] || '').trim()
          if (!name) {
            current = null
            continue
          }
          if (!out.has(name)) {
            out.set(name, {
              name,
              returnType: (fields[1] || '').trim(),
              description: fields.length > 5 ? fields.slice(5).join(', ').trim() : '',
              params: [],
            })
          }
          current = out.get(name) || null
          continue
        }

        if (t.startsWith('.指针命令 ')) {
          const fields = splitCSV(t.slice('.指针命令 '.length))
          const name = (fields[0] || '').trim()
          if (!name) {
            current = null
            continue
          }
          if (!out.has(name)) {
            out.set(name, {
              name,
              returnType: (fields[1] || '').trim(),
              description: fields.length > 3 ? fields.slice(3).join(', ').trim() : '',
              params: [{
                name: '函数地址',
                type: '长整数型',
                description: '要调用的函数指针地址（如 指针到长整数 从函数表中读出的值）',
                optional: false,
                isVariable: false,
                isArray: false,
              }],
              isIndirect: true,
            })
          }
          current = out.get(name) || null
          continue
        }

        if (t.startsWith('.参数 ') || t.startsWith('    .参数 ')) {
          if (!current) continue
          const fields = splitCSV(t.replace(/^\s*\.参数\s+/, ''))
          const paramName = (fields[0] || '').trim()
          if (!paramName) continue
          const flags = (fields[2] || '').trim()
          current.params.push({
            name: paramName,
            type: (fields[1] || '').trim(),
            description: fields.length > 3 ? fields.slice(3).join(', ').trim() : '',
            optional: flags.includes('可空'),
            isVariable: flags.includes('传址'),
            isArray: flags.includes('数组'),
          })
          continue
        }

        // 命令参数区结束
        if (t.startsWith('.\u7248\u672C ')) continue
        if (t.startsWith('.')) current = null
      }
    }

    ;(async () => {
      if (!projectDir) {
        if (!cancelled) setProjectDllCommands([])
        return
      }

      const commands = new Map<string, ProjectDllCommand>()

      // 优先使用已打开标签页中的最新内容（含未保存修改）
      for (const t of debouncedTabs) {
        if ((t.language === 'ell' || t.language === 'eyc' || t.language === 'egv' || t.language === 'ecs' || t.language === 'edt' || t.language === 'erc') && t.value) {
          parseDllCommands(eycToYiFormat(t.value), commands)
        }
      }

      // 读取磁盘上的 .ell 文件，补齐未打开文件中的 DLL 命令
      const openedPaths = new Set(tabs.filter(t => t.filePath).map(t => t.filePath!))
      const files = await window.api?.file?.readDir(projectDir)
      if (files) {
        for (const f of files as string[]) {
          if (!f.toLowerCase().endsWith('.ell')) continue
          const fp = projectSourcePath(projectDir, f)
          if (openedPaths.has(fp)) continue
          const content = await window.api?.project?.readFile(fp)
          if (content) parseDllCommands(content, commands)
        }
      }

      if (!cancelled) {
        setProjectDllCommands([...commands.values()])
      }
    })()

    return () => { cancelled = true }
  }, [projectDir, debouncedTabs])

  // 收集项目内常量与资源名（.ecs/.erc + 已打开标签页），用于 #补全
  useEffect(() => {
    let cancelled = false

    const parseConstants = (content: string, out: Map<string, { value: string; kind: 'constant' | 'resource' }>) => {
      // 长文本常量同属常量，一并收集供 `#名称` 补全/着色（否则引用它会被当未定义标识符）
      const re = /^\s*\.(?:长文本)?常量\s+([^,\s]+)(?:\s*,\s*([^,\s]+))?/gm
      let m: RegExpExecArray | null
      while ((m = re.exec(content)) !== null) {
        const name = (m[1] || '').trim()
        const value = (m[2] || '').trim()
        if (name && !out.has(name)) out.set(name, { value, kind: 'constant' })
      }
    }

    const parseResources = (content: string, out: Map<string, { value: string; kind: 'constant' | 'resource' }>) => {
      const re = /^\s*\.资源\s+([^,\s]+)(?:\s*,\s*([^,\s]+))?/gm
      let m: RegExpExecArray | null
      while ((m = re.exec(content)) !== null) {
        const name = (m[1] || '').trim()
        const file = (m[2] || '').trim()
        if (name && !out.has(name)) out.set(name, { value: file, kind: 'resource' })
      }
    }

    ;(async () => {
      if (!projectDir) {
        if (!cancelled) setProjectConstants([])
        return
      }

      const constants = new Map<string, { value: string; kind: 'constant' | 'resource' }>()

      // 优先使用已打开标签页中的最新内容（含未保存修改）
      for (const t of debouncedTabs) {
        if ((t.language === 'ecs' || t.language === 'eyc' || t.language === 'egv' || t.language === 'erc') && t.value) {
          const yi = eycToYiFormat(t.value)
          parseConstants(yi, constants)
          parseResources(yi, constants)
        }
      }

      // 读取磁盘上的 .ecs/.erc 文件，补齐未打开文件中的常量与资源名
      const openedPaths = new Set(tabs.filter(t => t.filePath).map(t => t.filePath!))
      const files = await window.api?.file?.readDir(projectDir)
      if (files) {
        for (const f of files as string[]) {
          const lower = f.toLowerCase()
          if (!lower.endsWith('.ecs') && !lower.endsWith('.erc')) continue
          const fp = projectSourcePath(projectDir, f)
          if (openedPaths.has(fp)) continue
          const content = await window.api?.project?.readFile(fp)
          if (content) {
            parseConstants(content, constants)
            parseResources(content, constants)
          }
        }
      }

      if (!cancelled) {
        setProjectConstants([...constants.entries()].map(([name, info]) => ({ name, value: info.value, kind: info.kind })))
      }
    })()

    return () => { cancelled = true }
  }, [projectDir, debouncedTabs])

  // 收集项目内自定义数据类型（.edt + 已打开标签页），用于类型补全
  useEffect(() => {
    let cancelled = false

    const parseDataTypes = (
      content: string,
      out: Map<string, { name: string; fields: Array<{ name: string; type: string }> }>,
    ) => {
      const parsed = parseLines(content)
      let currentTypeName = ''
      for (const ln of parsed) {
        if (ln.type === 'dataType') {
          currentTypeName = (ln.fields[0] || '').trim()
          if (!currentTypeName) continue
          if (!out.has(currentTypeName)) {
            out.set(currentTypeName, { name: currentTypeName, fields: [] })
          }
          continue
        }
        if (ln.type === 'dataTypeMember') {
          if (!currentTypeName) continue
          const fieldName = (ln.fields[0] || '').trim()
          const fieldType = (ln.fields[1] || '').trim()
          if (!fieldName) continue
          const item = out.get(currentTypeName)
          if (!item) continue
          if (!item.fields.some(field => field.name === fieldName)) {
            item.fields.push({ name: fieldName, type: fieldType })
          }
          continue
        }
        if (ln.type !== 'blank' && ln.type !== 'comment') {
          currentTypeName = ''
        }
      }
    }

    ;(async () => {
      if (!projectDir) {
        if (!cancelled) setProjectDataTypes([])
        return
      }

      const dataTypeMap = new Map<string, { name: string; fields: Array<{ name: string; type: string }> }>()

      // 优先使用已打开标签页中的最新内容（含未保存修改）
      for (const t of debouncedTabs) {
        if ((t.language === 'edt' || t.language === 'eyc') && t.value) {
          parseDataTypes(eycToYiFormat(t.value), dataTypeMap)
        }
      }

      // 读取磁盘上的 .edt 文件，补齐未打开文件中的数据类型
      const openedPaths = new Set(tabs.filter(t => t.filePath).map(t => t.filePath!))
      const files = await window.api?.file?.readDir(projectDir)
      if (files) {
        for (const f of files as string[]) {
          if (!f.toLowerCase().endsWith('.edt')) continue
          const fp = projectSourcePath(projectDir, f)
          if (openedPaths.has(fp)) continue
          const content = await window.api?.project?.readFile(fp)
          if (content) parseDataTypes(content, dataTypeMap)
        }
      }

      if (!cancelled) {
        setProjectDataTypes([...dataTypeMap.values()])
      }
    })()

    return () => { cancelled = true }
  }, [projectDir, debouncedTabs])

  // 以工程文件表为准，未保存的标签页覆盖磁盘源码。
  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const files = projectDir ? await window.api.file.readDir(projectDir) as string[] | undefined : []
        const active=localStorage.getItem('ycide.lastProject.epp.v1')
        const epp = files?.find(name=>active && projectDir && sourcePathKey(projectSourcePath(projectDir,name))===sourcePathKey(active)) || files?.find(name => /\.epp$/i.test(name))
        const project = epp && projectDir ? await window.api.project.parseEpp(projectSourcePath(projectDir, epp)) : null
        if (!projectDir || !project?.files) {
          if (!cancelled) { setProjectSources([]) }
          return
        }
        const sources = await Promise.all(project.files.filter(file => /\.(eyc|ecc|egv|ell|edt|ecs)$/i.test(file.fileName)).map(async file => {
          const filePath = projectSourcePath(projectDir, file.fileName)
          const text = await window.api.project.readFile(filePath).catch(() => null) ?? ''
          return { filePath, text }
        }))
        if (!cancelled) {
          setProjectSources(previous => {
            const prior = new Map((previous ?? []).map(s => [s.filePath,s]))
            return sources.map(s => {
              const old = prior.get(s.filePath)
              return old?.text === s.text ? old : s
            })
          })
        }
      } catch {
        if (!cancelled) { setProjectSources([]) }
      }
    }
    void load()
    return () => { cancelled = true }
  }, [projectDir, refresh, tabPaths])


  // 项目内所有窗口的控件表+子程序（读盘）：供「.eyc 代码打开但对应 .efw 未打开」时解析窗口成员，
  // 以及「在任意窗口代码里引用另一个窗口名」的跨窗口成员补全。
  const [diskWindows, setDiskWindows] = useState<WinControlEntry[]>()
  useEffect(() => { setDiskWindows(undefined) }, [projectDir])
  useEffect(() => {
    if (!projectDir) return
    let cancelled = false
    ;(async () => {
      const list: WinControlEntry[] = []
      const files = await window.api?.file?.readDir(projectDir)
      if (files) {
        for (const f of files as string[]) {
          if (!f.toLowerCase().endsWith('.efw')) continue
          const content = await window.api?.project?.readFile(projectSourcePath(projectDir, f))
          if (!content) continue
          try {
            const data = JSON.parse(content.replace(/^\uFEFF/,''))
            const name = (data.name || data.formName || f.replace(/\.efw$/i, '')).trim()
            if (!name) continue
            const controls = (Array.isArray(data.controls) ? data.controls : [])
              .map((c: Partial<WindowControlSymbol>) => ({ name: (c.name || '').trim(), type: (c.type || '').trim(), libraryId: c.libraryId, typeId: c.typeId, properties: c.properties }))
              .filter((c: { name: string }) => c.name)
            // 关联 .eyc 里提取子程序名（`.子程序 名, ...`）
            const eycName = (data.sourceFile || `${name}.eyc`)
            const eycContent = await window.api?.project?.readFile(projectSourcePath(projectDir, eycName))
            const subs = windowSubroutines(eycContent || '')
            const entry: WinControlEntry = { path: projectSourcePath(projectDir, f), source: eycName, name, controls, subs, menus: windowMenuNames(data.menu) }
            list.push(entry)
          } catch { /* 跳过无法解析的 .efw */ }
        }
      }
      if (!cancelled) setDiskWindows(list)
    })().catch(() => {
      // 读目录失败也要结束等待，刷新失败则沿用此前可用的窗口表。
      if (!cancelled) setDiskWindows(previous => previous ?? [])
    })
    return () => { cancelled = true }
  }, [projectDir, debouncedTabs, refresh])

  const {projectWindows, controlsForSource} = useMemo(() =>
    windowSymbols(diskWindows ?? [], tabs, windowUnits.find(unit => unit.topLevel)?.name || '窗口'),
  [diskWindows, tabs, windowUnits])

  const initialIndexPending = !!projectDir && (!diskWindows || !diskSources)
  const shared = useMemo(() => ({
    initialIndexPending,
    projectGlobalVars,
    projectConstants,
    projectDllCommands,
    projectDataTypes,
    projectClassNames: projectCallables.classes,
    projectSubprograms: projectCallables.subprograms,
    projectSources, workspace,
    projectWindows,
    windowUnits,
  }), [initialIndexPending, projectGlobalVars, projectConstants, projectDllCommands, projectDataTypes, projectCallables, projectWindows, windowUnits, projectSources, workspace])

  const forSource = useCallback((tab: EditorTab) => {
    const sourceFileName = (tab.filePath?.split(/[\\/]/).pop() || tab.label).toLowerCase()
    const activeWindowControls = controlsForSource(sourceFileName)
    return { ...shared, activeWindowControls, activeWindowControlNames: activeWindowControls.map(c => c.name) }
  }, [controlsForSource, shared])

  return { shared, forSource }
}

export type EycProjectSymbols = ReturnType<ReturnType<typeof useEycProjectSymbols>['forSource']>
