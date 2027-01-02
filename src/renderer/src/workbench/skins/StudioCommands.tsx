import { useLayoutEffect, useRef, useState } from 'react'
import { menuNames, type useWorkbenchMenus } from '../../components/TitleBar/TitleBar'
import {
  menuIds,
  skinCommands,
  skinControls,
  type SkinDefinition,
  type ToolbarEntry,
  type MenuId,
  type SkinCommand,
} from '../../../../shared/skin'
import { basicTools } from './studioModel'
import { ToolIcon } from './ToolIcon'

export async function readPNG(file: File, max: number) {
  if (file.type !== 'image/png' || file.size > 2 * 1024 * 1024) throw Error('请选择 2 MiB 以内的 PNG。')
  const bitmap = await createImageBitmap(file)
  const c = document.createElement('canvas'),
    scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  c.width = Math.max(1, Math.round(bitmap.width * scale))
  c.height = Math.max(1, Math.round(bitmap.height * scale))
  c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height)
  bitmap.close()
  return c.toDataURL()
}
export function StudioCommands({
  target,
  commands,
  d,
  patch,
  upload,
  images,
}: {
  target?: { row: number; id: string }
  commands: ReturnType<typeof useWorkbenchMenus>['commands']
  d: SkinDefinition
  patch: (p: Partial<SkinDefinition>) => void
  upload: (file: File, id: SkinCommand) => void
  images: Record<string, string>
}) {
  const [group, setGroup] = useState<MenuId>('file')
  const [row, setRow] = useState(target?.row ?? 0)
  const highlighted = useRef<HTMLDivElement>(null)
  const [filter, search] = useState('')
  const [menus, switchMenus] = useState(false)
  const config = d.menus ?? { order: [...menuIds] }
  const order = [...config.order, ...menuIds.filter((k) => !config.order.includes(k))]
  const rows = d.toolbars?.rows ?? basicTools
  const index = Math.min(row, rows.length - 1)
  const entries: ToolbarEntry[] = menus ? (config.extra?.[group] ?? []) : rows[index]
  useLayoutEffect(() => {
    if (!target) return
    setRow(target.row)
    switchMenus(false)
  }, [target])
  useLayoutEffect(() => {
    if (target && !menus && index === target.row) {
      const el = highlighted.current
      el?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'nearest' })
    }
  }, [target, index, menus])
  const controls = {
    targets: '平台与架构',
    design: '设计器操作',
    navigation: '双下拉导航',
    pause: '暂停',
    '|': '分隔线',
  }
  const label = (v: ToolbarEntry) =>
    v in controls ? controls[v as keyof typeof controls] : commands.get(v)?.label || v
  function change(list: ToolbarEntry[]) {
    if (menus) {
      const extra = { ...config.extra }
      if (list.length) extra[group] = list as SkinCommand[]
      else delete extra[group]
      patch({ menus: { ...config, extra } })
    } else {
      const next = rows.map((r, i) => (i === index ? list : r))
      patch({ toolbars: { rows: next } })
    }
  }
  function reorder<T>(list: T[], i: number, step: number) {
    const next = list.slice()
    next.splice(i + step, 0, ...next.splice(i, 1))
    return next
  }
  const used = menus ? entries : rows.flat()
  const missing = used.filter((v) => !(v in controls) && !commands.has(v))
  const key = config.keys?.[group] ?? menuNames[group][0]
  return (
    <>
      <div className="st-pair">
        <button aria-pressed={!menus} onClick={() => switchMenus(false)}>
          工具栏
        </button>
        <button aria-pressed={menus} onClick={() => switchMenus(true)}>
          主菜单
        </button>
      </div>
      {menus ? (
        <>
          <label>
            菜单组
            <select value={group} onChange={(e) => setGroup(e.target.value as MenuId)}>
              {order.map((k) => (
                <option key={k} value={k}>
                  {menuNames[k].slice(2)}
                </option>
              ))}
            </select>
          </label>
          <div className="st-pair">
            {[-1, 1].map((n) => (
              <button
                key={n}
                disabled={!order[order.indexOf(group) + n]}
                onClick={() =>
                  patch({ menus: { ...config, order: reorder(order, order.indexOf(group), n) } })
                }
              >
                {n < 0 ? '前移菜单' : '后移菜单'}
              </button>
            ))}
          </div>
          <label>
            助记符
            <input
              type="checkbox"
              checked={!!config.prefixKeys}
              onChange={(e) => patch({ menus: { ...config, prefixKeys: e.target.checked } })}
            />
          </label>
          {config.prefixKeys && (
            <label>
              Alt +
              <input
                maxLength={1}
                value={key}
                onChange={(e) =>
                  patch({
                    menus: { ...config, keys: { ...config.keys, [group]: e.target.value.toUpperCase() } },
                  })
                }
              />
            </label>
          )}
          <p>以下命令追加在宿主菜单末尾。无可用命令的菜单由宿主隐藏。</p>
        </>
      ) : (
        <>
          <label>
            工具组
            <select value={index} onChange={(e) => setRow(+e.target.value)}>
              {rows.map((_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 行
                </option>
              ))}
            </select>
          </label>
          <div className="st-pair">
            <button
              disabled={rows.length >= 4}
              onClick={() => {
                patch({ toolbars: { rows: [...rows, []] } })
                setRow(rows.length)
              }}
            >
              新增行
            </button>
            <button
              disabled={rows.length === 1}
              onClick={() => patch({ toolbars: { rows: rows.filter((_, i) => i !== index) } })}
            >
              删除行
            </button>
            <button
              disabled={!index}
              onClick={() => {
                patch({ toolbars: { rows: reorder(rows, index, -1) } })
                setRow(index - 1)
              }}
            >
              上移行
            </button>
          </div>
        </>
      )}
      {!menus && <small>点击命令左侧图标替换 PNG，点击 ↺ 还原。</small>}
      <div className="st-entries">
        {entries.map((v, i) => {
          const id = v as SkinCommand
          const icon = d.style?.icons?.[id]
          return (
            <div
              key={i}
              tabIndex={-1}
              data-entry={v}
              ref={!menus && v === target?.id ? highlighted : undefined}
              className={!menus && v === target?.id ? 'st-selected-command' : undefined}
            >
              {!(v in controls) && !menus && (
                <span className="st-file" title="替换 PNG 图标">
                  <ToolIcon id={id} size={16} image={icon ? images[icon] : undefined} />
                  <input
                    type="file"
                    aria-label={'替换图标 ' + v}
                    accept="image/png"
                    onChange={(e) => {
                      if (e.target.files?.[0]) upload(e.target.files[0], id)
                      e.target.value = ''
                    }}
                  />
                </span>
              )}
              <span title={v}>{label(v)}</span>
              {icon && (
                <button
                  title="还原图标"
                  onClick={() => {
                    const icons = { ...d.style?.icons }
                    delete icons[id]
                    patch({ style: { ...d.style, icons } })
                  }}
                >
                  ↺
                </button>
              )}
              <button title="上移" disabled={!i} onClick={() => change(reorder(entries, i, -1))}>
                ↑
              </button>
              <button
                title="下移"
                disabled={i === entries.length - 1}
                onClick={() => change(reorder(entries, i, 1))}
              >
                ↓
              </button>
              <button title="移除" onClick={() => change(entries.filter((_, n) => i !== n))}>
                ×
              </button>
            </div>
          )
        })}
      </div>
      {missing.length > 0 && <p className="st-warning">插件或命令不可用　{missing.join('、')}</p>}
      <h4>添加命令</h4>
      <input
        type="search"
        placeholder="搜索命令或 ID"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      <div className="st-catalog">
        {[...skinCommands, ...(menus ? [] : [...skinControls, '|' as const])]
          .filter((v) => !filter || (label(v) + v).toLowerCase().includes(filter.toLowerCase()))
          .map((v) => (
            <button
              title={v}
              key={v}
              disabled={v !== '|' && used.includes(v)}
              onClick={() => change([...entries, v])}
            >
              ＋ {label(v)}
            </button>
          ))}
      </div>
    </>
  )
}
