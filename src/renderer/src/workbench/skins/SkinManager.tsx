import StudioCanvas from './StudioCanvas'
import { arrangeMenus, useWorkbenchMenus } from '../../components/TitleBar/TitleBar'
import SkinStudio from './SkinStudio'
import { useEffect, useState, type CSSProperties } from 'react'
import { defaultSkinId, type SkinBundle, type SkinItem, type SkinOffer } from '../../../../shared/skin'
import type { Node } from '../layout/tree'
import { views } from '../layout/views'
import { WorkbenchDialog } from '../layout/LayoutDialog'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { errorText, keptVersion, loadBundle, unwrap, type ColorChoice, type SkinController } from './useSkins'
import './skin.css'
import './classic.css'
import './blue-workbench.css'
import './collection.css'
import './platforms.css'
import './liquid.css'

// 没有 preview.png 时，以包内真实停靠树绘制缩略图。预览图的文字与操作均由宿主提供。
function Diagram({ node }: { node: Node }) {
  if (node.kind === 'documents') return <span className="skin-diagram-doc">文档</span>
  if (node.kind === 'group') return node.collapsed ? null : <span>{views[node.active].label}</span>
  const fraction = node.unit === 'ratio' ? node.size : node.unit === 'end' ? 0.72 : 0.28
  return (
    <div
      style={
        {
          flexDirection: node.axis === 'x' ? 'row' : 'column',
          '--first': fraction,
          '--last': 1 - fraction,
        } as CSSProperties
      }
    >
      <Diagram node={node.first} />
      <Diagram node={node.second} />
    </div>
  )
}
const noop = () => {}
function Sample({ bundle }: { bundle: SkinBundle }) {
  const { commands, baseMenus } = useWorkbenchMenus({
    fileCount: 1,
    actions: {},
    hasOpenFile: true,
    hasWorkspace: true,
    hasProject: true,
  })
  return (
    <div className="skin-thumbnail" inert aria-hidden="true">
      <StudioCanvas
        thumbnail
        menus={arrangeMenus(baseMenus, bundle.definition.menus, commands)}
        bundle={bundle}
        selected={[]}
        preview
        mode="编辑"
        simulation="跟随配色"
        zoom={100}
        width={1220}
        select={noop}
        start={noop}
        drop={noop}
        resize={noop}
        editTool={noop}
      />
    </div>
  )
}
function Picture({ bundle }: { bundle: SkinBundle }) {
  const { layout, toolbars, windows, theme } = bundle.definition
  const preview = bundle.images['preview.png']
  return (
    <div className="skin-picture" aria-label="皮肤示意图">
      {!bundle.builtin ? (
        <Sample bundle={bundle} />
      ) : preview ? (
        <img src={preview} alt="皮肤预览" />
      ) : (
        <div
          className="skin-diagram"
          style={{
            background: theme?.colors?.['--bg-primary'] || 'var(--bg-primary)',
            color: theme?.colors?.['--text-primary'] || 'var(--text-primary)',
          }}
        >
          <i>ycIDE</i>
          {windows?.title === 'separate' && <b />}
          {layout.toolbar !== 'hidden' && (toolbars?.rows || [[]]).map((_, i) => <b key={i} />)}
          <section>
            {layout.showActivity && <em />}
            <Diagram node={layout.tree} />
          </section>
        </div>
      )}
    </div>
  )
}

type Prompt = 'copy' | 'remove' | 'repair' | 'reset' | SkinOffer
function Library({ c }: { c: SkinController }) {
  const [design, studio] = useState<SkinBundle>()
  const api = window.api.skins
  const [items, setItems] = useState<SkinItem[]>([])
  const [id, select] = useState(c.activeId)
  const [bundle, setBundle] = useState<SkinBundle>()
  const [problem, setProblem] = useState('')
  const [message, tell] = useState('')
  const [prompt, ask] = useState<Prompt>()
  const [name, rename] = useState('')
  const [busy, setBusy] = useState(false)
  const [colors, setColors] = useState<ColorChoice>('skin')
  const [keepMode, setKeep] = useState(false)
  const locked = c.pending || busy
  const item = items.find((x) => x.id === id)
  const m = item?.manifest
  const active = id === c.activeId
  const currentVersion = c.skin?.definition.manifest.version
  const newer = active && !!currentVersion && currentVersion !== m?.version
  const ready = bundle?.definition.manifest.id === id && !problem
  const offer = typeof prompt === 'object' ? prompt : null
  const layout = () => (active && !newer ? useUiLayoutStore.getState().layout : undefined)
  const close = () => {
    if (!locked) {
      if (prompt) {
        ask(undefined)
        tell('')
      } else c.close()
    }
  }
  useEffect(() => {
    let current = true
    const refreshList = () =>
      api
        .list()
        .then((result) => {
          if (current) {
            const refreshed = unwrap(result)
            setItems(refreshed)
            select((previous) => (refreshed.some((item) => item.id === previous) ? previous : defaultSkinId))
          }
        })
        .catch((e) => {
          if (current) setProblem(errorText(e))
        })
    void refreshList()
    const off = window.api.on('plugins:changed', () => void refreshList())
    return () => {
      off()
      current = false
    }
  }, [api])
  useEffect(() => {
    let current = true
    setBundle(undefined)
    setProblem(item?.error || '')
    if (item && !item.error)
      loadBundle(item.id)
        .then((value) => {
          if (current) setBundle(value)
        })
        .catch((e) => {
          if (current) setProblem(errorText(e))
        })
    return () => {
      current = false
    }
  }, [item])
  async function run(action: () => Promise<void>) {
    if (locked) return
    setBusy(true)
    tell('')
    try {
      await action()
    } catch (e) {
      tell(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function refresh(next: string, info: string) {
    ask(undefined)
    setItems(unwrap(await api.list()))
    select(next)
    tell(info)
  }
  function suggest(label: string) {
    for (let n = 1; ; n++) {
      const candidate = label.slice(0, 30) + ' 副本' + (n === 1 ? '' : ' ' + n)
      if (!items.some((s) => s.manifest?.name === candidate)) {
        rename(candidate)
        return
      }
    }
  }
  function install(action: 'install' | 'copy' | 'update') {
    if (offer)
      void run(async () => {
        const result = unwrap(
          await api.install(offer.token, action, name.trim(), keptVersion(offer.manifest.id))
        )
        await refresh(
          result,
          (action === 'update' ? '已升级，已保留可修复的备份。' : '已安装。') + ' 预览后选择“保留”即可应用。'
        )
      })
  }
  const copy = () =>
    offer
      ? install('copy')
      : void run(async () => {
          const next = unwrap(await api.saveCopy(id, name.trim(), layout()))
          await refresh(next, '副本已保存。')
        })
  if (design)
    return (
      <SkinStudio
        source={design}
        applySaved={(id) => c.start(id, 'skin', false, undefined, true)}
        hidden={c.draftPreview}
        tryDraft={(bundle) => c.start(bundle.definition.manifest.id, 'skin', false, bundle)}
        exit={(next) => {
          studio(undefined)
          if (next) void run(() => refresh(next, '已加入皮肤库，预览并保留后应用。'))
        }}
      />
    )
  return (
    <WorkbenchDialog title="皮肤与布局" className="skin-manager" close={close}>
      <div className="skin-main">
        <aside>
          <div className="skin-list" role="group" aria-label="已安装皮肤">
            {items.map((x) => (
              <button
                key={x.id}
                data-skin-id={x.id}
                disabled={locked || !!prompt}
                aria-pressed={x.id === id}
                onClick={() => {
                  select(x.id)
                  tell('')
                }}
              >
                <strong>{x.manifest?.name || x.id}</strong>
                <small>
                  {x.error ? '需要修复' : x.pluginId ? '插件 · ' + x.pluginId : x.builtin ? '内置' : '本地'}
                  {x.id === c.activeId
                    ? ' · 使用中' +
                      (currentVersion && currentVersion !== x.manifest?.version ? ' v' + currentVersion : '')
                    : ''}
                </small>
              </button>
            ))}
          </div>
          <button
            disabled={locked || !!prompt}
            onClick={() =>
              void run(async () => {
                const incoming = unwrap(await api.pick())
                if (incoming) {
                  suggest(incoming.manifest.name)
                  ask(incoming)
                }
              })
            }
          >
            导入皮肤包…
          </button>
        </aside>
        <div className="skin-details">
          {prompt ? (
            <div className="skin-question">
              {offer && (
                <>
                  <strong>
                    导入 {offer.manifest.name}　v{offer.manifest.version}
                  </strong>
                  <p>
                    {offer.manifest.id}　{offer.manifest.author}　{offer.manifest.license}
                  </p>
                  <p>{offer.manifest.description}</p>
                  <p>
                    {offer.upgrade
                      ? '本地已有较早版本。升级会保留备份，也可以另存副本。'
                      : !offer.conflict
                        ? '安装后可在列表中预览和切换。'
                        : {
                            builtin: '内置皮肤只读',
                            plugin: '插件皮肤只读',
                            author: '相同 ID 的皮肤作者不同',
                            id: '同一 ID 已有相同或更新版本',
                            name: '已有同名皮肤',
                          }[offer.conflict] + '，请另存为其他名称。'}
                  </p>
                </>
              )}
              {prompt === 'copy' && (
                <>
                  <strong>另存为个人副本</strong>
                  <p>
                    {active ? '包含当前面板布局和文档模式。' : '使用皮肤包的初始布局。'}
                    不会包含最近工程、文档内容和独立窗口坐标。
                  </p>
                </>
              )}
              {(prompt === 'copy' || offer?.conflict) && (
                <label>
                  副本名称
                  <input
                    autoFocus
                    maxLength={40}
                    value={name}
                    disabled={locked}
                    onChange={(e) => rename(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && name.trim() && !e.nativeEvent.isComposing) copy()
                    }}
                  />
                </label>
              )}
              {prompt === 'remove' && (
                <>
                  <strong>卸载“{m?.name || id}”？</strong>
                  <p>
                    {active ? '将切回默认界面。' : ''}
                    本地皮肤包和修复备份都将删除，原始导入文件和工程不受影响。
                  </p>
                </>
              )}
              {prompt === 'repair' && (
                <>
                  <strong>从上次备份修复？</strong>
                  <p>校验通过后会替换当前本地皮肤包。修复后可重新预览。</p>
                </>
              )}
              {prompt === 'reset' && (
                <>
                  <strong>恢复默认界面？</strong>
                  <p>恢复默认布局和主题管理器中的配色，召回独立窗口。保留已安装的皮肤。</p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="skin-heading">
                <strong>{m?.name || id}</strong>
                {m && (
                  <small title={m.license}>
                    v{m.version}　{m.author}
                    {item?.pluginId ? ' · ' + item.pluginId : ''}
                  </small>
                )}
              </div>
              {problem ? (
                <div role="alert" className="skin-problem">
                  {problem}
                  <p>请尝试修复，或重新导入有效的皮肤包。</p>
                </div>
              ) : ready && bundle ? (
                <>
                  <Picture bundle={bundle} />
                  <p>{m?.description || '使用工作台布局与本机主题。'}</p>
                  <label>
                    配色
                    <select
                      disabled={locked}
                      value={colors}
                      onChange={(e) => setColors(e.target.value as ColorChoice)}
                    >
                      <option value="skin">
                        {bundle.definition.theme
                          ? '皮肤推荐 · ' + bundle.definition.theme.base
                          : '主题管理器当前配色'}
                      </option>
                      <option value="keep">保留当前配色</option>
                      <option value="light">默认浅色</option>
                      <option value="dark">默认深色</option>
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={keepMode}
                      onChange={(e) => setKeep(e.target.checked)}
                    />
                    保留当前文档模式
                  </label>
                </>
              ) : (
                <p>正在读取皮肤…</p>
              )}
              <div className="skin-actions">
                <button
                  disabled={!ready || locked}
                  onClick={() => {
                    if (bundle)
                      studio({
                        ...bundle,
                        definition: { ...bundle.definition, layout: layout() ?? bundle.definition.layout },
                      })
                  }}
                >
                  设计皮肤
                </button>
                <button
                  disabled={!ready || locked}
                  onClick={() => {
                    suggest(m?.name || '')
                    ask('copy')
                    tell('')
                  }}
                >
                  另存副本
                </button>
                <button
                  disabled={!ready || locked}
                  onClick={() =>
                    void run(async () => {
                      if (unwrap(await api.export(id, layout()))) tell('已导出皮肤包。')
                    })
                  }
                >
                  导出…
                </button>
                {item && !item.builtin && !item.pluginId && (
                  <>
                    {(!!problem || newer) && (
                      <button
                        disabled={!item?.repairable || locked}
                        onClick={() => {
                          ask('repair')
                          tell('')
                        }}
                      >
                        修复
                      </button>
                    )}
                    <button
                      disabled={!item || locked}
                      onClick={() => {
                        ask('remove')
                        tell('')
                      }}
                    >
                      卸载
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {message && (
        <div role="status" className="skin-message">
          {message}
        </div>
      )}
      <footer>
        {prompt ? (
          <>
            <button disabled={locked} onClick={close}>
              取消
            </button>
            {offer && !offer.conflict && (
              <button className="layout-confirm" disabled={locked} onClick={() => install('install')}>
                确认安装
              </button>
            )}
            {(prompt === 'copy' || offer?.conflict) && (
              <button
                className={offer?.upgrade ? '' : 'layout-confirm'}
                disabled={locked || !name.trim()}
                onClick={copy}
              >
                保存副本
              </button>
            )}
            {offer?.upgrade && (
              <button className="layout-confirm" disabled={locked} onClick={() => install('update')}>
                确认升级
              </button>
            )}
            {prompt === 'repair' && (
              <button
                className="layout-confirm"
                disabled={locked}
                onClick={() =>
                  void run(async () => {
                    unwrap(await api.repair(id))
                    if (active && problem) await c.home('皮肤已修复，请重新预览。', false)
                    else await refresh(id, '已从备份修复，请重新预览。')
                  })
                }
              >
                确认修复
              </button>
            )}
            {prompt === 'remove' && (
              <button
                className="layout-confirm"
                disabled={locked}
                onClick={() =>
                  void run(async () => {
                    unwrap(await api.remove(id))
                    if (active) await c.home('已卸载皮肤，已切回默认界面。', false)
                    else await refresh(c.activeId, '已卸载。')
                  })
                }
              >
                确认卸载
              </button>
            )}
            {prompt === 'reset' && (
              <button className="layout-confirm" disabled={locked} onClick={() => void run(c.reset)}>
                确认恢复
              </button>
            )}
          </>
        ) : (
          <>
            <button
              disabled={locked}
              onClick={() => {
                ask('reset')
                tell('')
              }}
            >
              恢复默认界面
            </button>
            <button
              disabled={locked}
              onClick={() => {
                c.close()
                useUiLayoutStore.getState().setLayoutDialog(true)
              }}
            >
              调整当前布局…
            </button>
            <button
              className="layout-confirm"
              disabled={!ready || locked}
              onClick={() => void run(() => c.start(id, colors, keepMode))}
            >
              预览
            </button>
          </>
        )}
      </footer>
    </WorkbenchDialog>
  )
}

export function SkinManager({ controller: c }: { controller: SkinController }) {
  return (
    <>
      {(c.dialog || c.draftPreview) && <Library c={c} />}
      {c.preview && (
        <div className="skin-preview" role="region" aria-label="皮肤预览">
          <div>
            <strong>正在预览 · {c.skin?.definition.manifest.name || '默认界面'}</strong>
            <small>{c.remaining ? c.remaining + ' 秒后自动还原' : '等待还原…'}</small>
          </div>
          <button disabled={c.pending} onClick={() => void c.finish(false)}>
            {c.draftPreview ? '返回设计器' : '还原'}
          </button>
          {!c.draftPreview && (
            <button className="layout-confirm" disabled={c.pending} onClick={() => void c.finish(true)}>
              保留
            </button>
          )}
        </div>
      )}
    </>
  )
}
