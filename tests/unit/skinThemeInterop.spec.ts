import { describe, it, expect } from 'vitest'
import {
  portableTheme,
  validateThemePortabilityImportPayload,
  resolveThemeTokenPayload,
} from '../../src/shared/theme'

describe('皮肤和主题文件相互独立', () => {
  const theme = { name: '自定义', colors: { '--text-primary': '#333333', '--editor-extra': '#eedd00' } }
  const saved = resolveThemeTokenPayload({
    tokenValues: { ...theme.colors, '--text-primary': '#1a3456' },
    gradients: { base: { enabled: true, type: 'linear-right', secondColors: { '--bg-primary': '#010203' } } },
    flowLine: {
      mode: 'multi',
      single: { mainColor: '#125478' },
      multi: { mainColor: '#343556', depthHueStep: 20, depthLightnessStep: 10, depthSaturationStep: 5 },
    },
    icon: { preserveToolbarIconOriginalColors: true },
  })
  it('v1 导出后再导入，已保存覆盖色、额外颜色、流程线、渐变和图标设置保留', () => {
    const payload = portableTheme(theme, saved)
    expect(payload.colors).toMatchObject({
      '--text-primary': '#1a3456',
      '--editor-extra': '#eedd00',
      '--flow-line-main': '#343556',
    })
    const imported = validateThemePortabilityImportPayload(
      JSON.parse(JSON.stringify({ schemaVersion: 1, theme: payload }))
    )
    expect(imported.success).toBe(true)
    if (!imported.success) throw Error('无法导入')
    const restored = resolveThemeTokenPayload(imported.value.theme, imported.value.theme.colors)
    expect(restored).toMatchObject({
      tokenValues: { '--text-primary': '#1a3456' },
      gradients: saved.gradients,
      flowLine: saved.flowLine,
      icon: saved.icon,
    })
    expect(theme.colors['--text-primary']).toBe('#333333')
  })
  it('只读主题按基础色值导出，早期只带颜色的文件仍可读取', () => {
    expect(portableTheme(theme, saved, true).colors['--text-primary']).toBe('#333333')
    const value = { schemaVersion: 1, theme }
    expect(validateThemePortabilityImportPayload(value)).toEqual({ success: true, value })
  })
  it('异常流程线和名称不写入配置', () => {
    for (const invalid of [
      { name: '../a' },
      { colors: ['#113333'] },
      { icon: {} },
      { flowLine: { ...saved.flowLine, single: { mainColor: 'unexpected' } } },
    ]) {
      expect(
        validateThemePortabilityImportPayload({ schemaVersion: 1, theme: { ...theme, ...invalid } }).success
      ).toBe(false)
    }
  })
})
