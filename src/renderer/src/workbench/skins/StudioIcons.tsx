import type { SkinBundle } from '../../../../shared/skin'
import { FileIcon, fileIconNames } from '../../components/Icon/FileIcon'
import {
  DefaultTreeIcon,
  symbolNames,
  projectSymbolLabel,
  type SymbolName,
} from '../../components/Sidebar/ProjectTreeIcon'
import Icon from '../../components/Icon/Icon'
import { iconImage } from './WorkbenchIcon'

const activity: Record<string, string> = {
  'resource-view': '项目管理器',
  library: '支持库',
  property: '属性',
  search: '搜索',
  'source-control': '源代码管理',
  'library-manager': '支持库管理',
  extension: '插件管理',
  'color-picker': '主题管理器',
  spy: 'AI 助手',
  account: '账户（未登录）',
  'collapse-left': '折叠',
  'expand-right': '展开',
}
const special: Record<string, string> = {
  'color-picker': '主题管理器',
  'library-manager': '支持库管理',
  extension: '插件管理',
}
const groups: Record<string, Record<string, string>> = {
  活动栏: activity,
  项目树: Object.fromEntries(symbolNames.map((n) => [n, projectSymbolLabel(n)])),
  文档标签: { ...Object.fromEntries(fileIconNames.map((n) => [n, n])), ...special },
}
const areas: Record<string, string> = { activity: '活动栏', tree: '项目树', tab: '文档标签' }
export const activities = [
  'collapse-left',
  ...Object.keys(activity).filter((name) => !['collapse-left', 'expand-right'].includes(name)),
]
export function regionLabel(id: string) {
  const [area, name] = id.split(':')
  return areas[area] + ' · ' + groups[areas[area]][name]
}
export function RegionIcon({ bundle, id }: { bundle: SkinBundle; id: string }) {
  const [area, name] = id.split(':')
  const src = iconImage(bundle, id)
  if (src) return <img alt="" src={src} />
  if (area === 'tree') return <DefaultTreeIcon name={name as SymbolName} />
  if (area === 'tab' && !special[name]) return <FileIcon icon={name} />
  return <Icon name={name} preserveOriginalColors size={bundle.definition.style?.iconSize ?? 16} />
}
export function StudioIcons({
  bundle,
  id,
  choose,
  change,
}: {
  bundle: SkinBundle
  id: string
  choose: (id: string) => void
  change: (file?: File) => void
}) {
  const [area] = id.split(':')
  return (
    <>
      <h4>替换工作台图标</h4>
      <label>
        图标区域
        <select
          value={area}
          onChange={(e) => {
            const next = e.target.value
            choose(next + ':' + Object.keys(groups[areas[next]])[0])
          }}
        >
          {Object.entries(areas).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label>
        图标类型
        <select value={id} onChange={(e) => choose(e.target.value)}>
          {Object.entries(groups[areas[area]]).map(([key, title]) => (
            <option key={key} value={area + ':' + key}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label className="st-icon-file">
        <span className="st-region-icon">
          <RegionIcon bundle={bundle} id={id} />
        </span>
        选择 PNG 图标…
        <input
          hidden
          aria-label={'替换图标 ' + id}
          type="file"
          accept="image/png"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) change(file)
          }}
        />
      </label>
      <button disabled={!iconImage(bundle, id)} onClick={() => change()}>
        恢复默认图标
      </button>
      <p>点击样例中的图标可定位到这里。替换后，同类型图标会一起更新。</p>
    </>
  )
}
