import { backgroundAreas, type SkinBundle, type BackgroundArea } from '../../../../shared/skin'
import './wallpaper.css'

export const areas = Object.keys(backgroundAreas) as BackgroundArea[]
const sizes = { cover: 'cover', contain: 'contain', stretch: '100% 100%', center: 'auto', tile: 'auto' }
export function wallpaper(bundle: SkinBundle | null) {
  const vars: Record<string, string> = {}
  const active: string[] = []
  for (const area of areas) {
    const bg = bundle?.definition.style?.backgrounds?.[area]
    if (!bundle || !bg) continue
    const still = bundle.images[bg.image]
    if (!still?.startsWith('data:image/png;base64,')) continue
    const motion = bg.animation && bundle.images[bg.animation]
    const prefix = '--wall-' + area
    const placement = bg.fit === 'tile' ? 'left top' : 'center'
    const layer = (data: string) =>
      'url("' +
      data +
      '") ' +
      placement +
      ' / ' +
      sizes[bg.fit] +
      (bg.fit === 'tile' ? ' repeat' : ' no-repeat')
    vars[prefix] = layer(still)
    vars[prefix + '-motion'] =
      motion && motion.startsWith('data:image/gif;base64,') ? layer(motion) : 'initial'
    vars[prefix + '-opacity'] = String(bg.opacity / 100)
    vars[prefix + '-filter'] = 'blur(' + bg.blur + 'px) saturate(' + bg.saturation + '%)'
    active.push('wall-' + area)
  }
  return { vars, active }
}
