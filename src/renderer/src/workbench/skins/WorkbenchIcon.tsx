import type { ComponentProps, ReactNode } from 'react'
import Icon from '../../components/Icon/Icon'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import type { SkinBundle } from '../../../../shared/skin'

export function iconImage(bundle: SkinBundle | null, id: string) {
  const file = bundle?.definition.style?.workbenchIcons?.[id]
  return file ? bundle?.images[file] : undefined
}
export function useIconImage(id: string) {
  return useUiLayoutStore((s) => iconImage(s.skin, id))
}
export function ActivityIcon(props: ComponentProps<typeof Icon>) {
  const src = useIconImage('activity:' + props.name)
  return src ? <img alt="" className="vs-icon activity-icon-original" src={src} /> : <Icon {...props} />
}
export function TabIcon({ name, children }: { name: string; children: ReactNode }) {
  const src = useIconImage('tab:' + name)
  return src ? <img alt="" className="file-icon" data-file-icon={name} src={src} /> : children
}
