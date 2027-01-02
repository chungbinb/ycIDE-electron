import {
  welcomeKinds,
  welcomeActions,
  defaultCards,
  type WelcomeAction,
  type WelcomeOptions,
  type SkinBundle,
} from '../../../../shared/skin'
import { readPNG } from './StudioCommands'
type ImageKey = 'background' | 'logo' | 'mascot' | 'banner'
export function StudioWelcome({
  bundle,
  save,
  run,
}: {
  bundle: SkinBundle
  save: (next: WelcomeOptions, images?: SkinBundle['images']) => void
  run: (fn: () => Promise<void>) => Promise<void>
}) {
  const w: WelcomeOptions = bundle.definition.welcome ?? { kind: 'cards' }
  const portal = w.kind === 'portal'
  const cards = w.cards ?? defaultCards
  const sections =
    w.sections ?? (portal ? (['recent', 'notes', 'help'] as const) : (['recent', 'help'] as const))
  const update = (fields: Partial<WelcomeOptions>) => save({ ...w, ...fields })
  function picture(label: string, key: ImageKey | WelcomeAction, icon = false) {
    const src = icon ? w.icons?.[key as WelcomeAction] : w[key as ImageKey]
    function set(file?: File) {
      void run(async () => {
        const name = icon ? 'icons/start-' + key.replace(':', '-') + '.png' : 'images/start-' + key + '.png'
        const next = { ...w }
        if (icon) {
          const icons = { ...w.icons }
          if (file) icons[key as WelcomeAction] = name
          else delete icons[key as WelcomeAction]
          next.icons = icons
        } else if (file) next[key as ImageKey] = name
        else delete next[key as ImageKey]
        save(
          next,
          file
            ? {
                ...bundle.images,
                [name]: await readPNG(file, icon ? 128 : key === 'background' ? 1920 : 900),
              }
            : undefined
        )
      })
    }
    return (
      <div className="st-start-image">
        <label className="st-file">
          {src && <img src={bundle.images[src]} alt="" />}
          {label}
          <input
            hidden
            aria-label={'替换' + label}
            type="file"
            accept="image/png"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) set(f)
            }}
          />
        </label>
        {src && (
          <button title={'还原' + label} onClick={() => set()}>
            ↺
          </button>
        )}
      </div>
    )
  }
  function slider(key: 'opacity' | 'recentLimit' | 'radius', label: string, max: number, fallback: number) {
    const value = w[key] ?? fallback
    return (
      <label className="st-wall-value">
        {label}
        <input
          type="range"
          aria-label={label}
          min={0}
          max={max}
          value={value}
          onChange={(e) => update({ [key]: +e.target.value })}
        />
        <span>
          {value}
          {key === 'opacity' ? '%' : key === 'radius' ? 'px' : ''}
        </span>
      </label>
    )
  }
  function move(i: number, j: number) {
    const next = [...cards]
    next.splice(j, 0, ...next.splice(i, 1))
    update({ cards: next })
  }
  return (
    <>
      <label>
        页面样式
        <select value={w.kind} onChange={(e) => update({ kind: e.target.value as WelcomeOptions['kind'] })}>
          {Object.entries(welcomeKinds).map(([id, title]) => (
            <option value={id} key={id}>
              {title}
            </option>
          ))}
        </select>
      </label>
      {(['heading', 'subtitle'] as const).map((key) => (
        <label key={key}>
          {key === 'heading' ? '标题' : '副标题'}
          <input
            value={w[key] ?? ''}
            maxLength={key === 'heading' ? 50 : 80}
            onChange={(e) => {
              const next = { ...w }
              if (e.target.value) next[key] = e.target.value
              else delete next[key]
              save(next)
            }}
          />
        </label>
      ))}
      {picture('Logo', 'logo')}
      {portal ? picture('横幅', 'banner') : picture('吉祥物', 'mascot')}
      {picture('欢迎页背景', 'background')}
      {!portal && (
        <>
          <h4>快捷操作</h4>
          <label>
            排列
            <select
              value={w.arrangement ?? (w.kind === 'simple' ? 'column' : 'row')}
              onChange={(e) => update({ arrangement: e.target.value as 'row' | 'column' })}
            >
              <option value="row">横向</option>
              <option value="column">纵向</option>
            </select>
          </label>
          {slider('radius', '卡片圆角', 32, w.kind === 'illustration' ? 20 : 16)}
          {slider('opacity', '不透明度', 100, w.kind === 'glass' ? 55 : w.kind === 'illustration' ? 74 : 94)}
          <small>点击操作名称替换 PNG 图标</small>
          {cards.map((id, i) => (
            <div key={id} className="st-start-line">
              {picture(welcomeActions[id], id, true)}
              <button disabled={!i} title={'上移' + welcomeActions[id]} onClick={() => move(i, i - 1)}>
                ↑
              </button>
              <button
                disabled={i === cards.length - 1}
                title={'下移' + welcomeActions[id]}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button
                disabled={cards.length === 1}
                title={'删除' + welcomeActions[id]}
                onClick={() => update({ cards: cards.filter((k) => k !== id) })}
              >
                ×
              </button>
            </div>
          ))}
          <select
            aria-label="添加快捷操作"
            value=""
            onChange={(e) => update({ cards: [...cards, e.target.value as WelcomeAction] })}
          >
            <option value="" disabled>
              ＋ 添加快捷操作
            </option>
            {(Object.keys(welcomeActions) as WelcomeAction[])
              .filter((k) => !cards.includes(k))
              .map((k) => (
                <option key={k} value={k}>
                  {welcomeActions[k]}
                </option>
              ))}
          </select>
        </>
      )}
      <h4>显示内容</h4>
      {(['recent', 'help', 'notes'] as const).map((section, i) => (
        <label key={section}>
          {['最近项目', '使用技巧', '更新资讯'][i]}
          <input
            type="checkbox"
            checked={sections.some((k) => k === section)}
            onChange={(e) =>
              update({
                sections: e.target.checked ? [...sections, section] : sections.filter((k) => k !== section),
              })
            }
          />
        </label>
      ))}
      {sections.some((k) => k === 'recent') && slider('recentLimit', '最近项目数', 20, portal ? 20 : 5)}
      <label>
        版本信息
        <input
          type="checkbox"
          checked={w.version ?? !portal}
          onChange={(e) => update({ version: e.target.checked })}
        />
      </label>
    </>
  )
}
