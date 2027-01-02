import type { SkinDefinition } from '../../../../shared/skin'

export const corners = [
  ['panelRadius', '面板圆角', 20, 32],
  ['dockRadius', '程序坞圆角', 23, 32],
  ['tileRadius', '图标圆角', 12, 20],
  ['radius', '控件圆角', 4, 12],
] as const

export function cornerVars(style: SkinDefinition['style']) {
  return {
    '--skin-radius': (style?.radius ?? 4) + 'px',
    '--panel-override': style?.panelRadius === undefined ? 'initial' : style.panelRadius + 'px',
    '--panel-radius': (style?.panelRadius ?? 20) + 'px',
    '--dock-radius': (style?.dockRadius ?? style?.panelRadius ?? 23) + 'px',
    '--tile-radius': (style?.tileRadius ?? 12) + 'px',
  }
}
