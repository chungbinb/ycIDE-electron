import { adapters } from './bridge'
import { parseFontSpec } from '../../../shared/fontSpec'
import { basename } from 'node:path'
import type { NativeWindow } from './ir'
import { NativeDiagnosticError } from './diagnostic'

const controlClasses = new Map<string, NativeWindow['controls'][number]['className']>([
  ['进度条', 'msctls_progress32'],
  ['图形按钮', 'BUTTON'], ['选择框','BUTTON'], ['单选框','BUTTON'], ['分组框','BUTTON'],
  ['按钮', 'BUTTON'], ['Button', 'BUTTON'],
  ['标签', 'STATIC'], ['Static', 'STATIC'],
  ['编辑框', 'EDIT'], ['Edit', 'EDIT'],
])

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function coordinate(value: unknown, fallback: number, min = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(32767, Math.trunc(value)))
    : fallback
}

export function readNativeWindow(fileName: string, source: string): NativeWindow {
  const fail = (message: string): never => { throw new NativeDiagnosticError({ code: 'window.invalid', file: fileName, message }) }
  let form: Record<string, unknown>
  try {
    form = record(JSON.parse(source.replace(/^\uFEFF/, '')))
  } catch {
    return fail('无法读取窗口定义')
  }
  if (!Object.keys(form).length) fail('窗口定义为空')
  if (Array.isArray(form.menu) && form.menu.length) fail('自研窗口后端暂不支持菜单')
  if (form.controls !== undefined && !Array.isArray(form.controls)) fail('窗口控件定义无效')
  const name = text(form.name ?? form.formName, basename(fileName).replace(/\.efw$/i, '')) || '_启动窗口'
  const props = record(form.properties)
  const rawControls: unknown[] = Array.isArray(form.controls) ? form.controls : []
  if (rawControls.length > 65534) fail('窗口控件数量超出限制')
  const controlNames = new Set<string>()
  const controls = rawControls.map(raw => {
    const control = record(raw)
    const settings = record(control.properties)
    const name = text(control.name)
    const type = text(control.type)
    const id = text(control.libraryId).replace(/^ycide\./, '') || (['画板','列表框','组合框','时钟'].includes(type) ? 'krnln' : '')
    const lib = adapters[id]
    const unit = lib?.units?.find(u => u.name === type)
    const className = unit ? unit.className : controlClasses.get(type)
    if (className === undefined || (id && id !== 'krnln' && !unit)) {
      return fail(`暂不支持控件「${name || type}」（${type || '未知类型'}）`)
    }
    if (!name || controlNames.has(name)) fail(`控件名称缺失或重复「${name}」`)
    controlNames.add(name)
    return {
      name,
      className,
      buttonStyle: type==='选择框'?3:type==='单选框'?9:type==='分组框'?7:undefined,
      adapter: unit && { id, type, dll: lib.dll, style: unit.style, click: unit.click },
      librarySettings: ((id === 'iext' && type === '超级列表框') || id === 'echartbar' || id === 'figures' || ['画板','列表框','组合框','时钟'].includes(type) || lib?.external) ? settings : undefined,
      initialProps: id === 'ycui' ? [[1, Number(settings['圆角半径'] ?? 4)], [2, Number(!!settings['主色模式'])]] as [number, number][] : undefined,
      text: text(settings[className === 'EDIT' ? '内容' : '标题'] ?? control.text),
      x: coordinate(control.x ?? control.left, 0, -32768),
      y: coordinate(control.y ?? control.top, 0, -32768),
      width: coordinate(control.width, 80, 1),
      height: coordinate(control.height, 24, 1),
      visible: control.visible !== false && settings['可视'] !== false,
      font: parseFontSpec(settings['字体']) ?? undefined,
      align: Number(settings['横向对齐方式'] ?? 0),
      disabled: control.enabled === false || settings['禁止'] === true,
      multiline: className === 'EDIT' && settings['是否允许多行'] === true,
    }
  })
  return {
    name,
    title: text(props['标题'] ?? form.formTitle ?? form.title, name),
    width: coordinate(props['宽度'] ?? form.formWidth ?? form.width, 592, 1),
    height: coordinate(props['高度'] ?? form.formHeight ?? form.height, 384, 1),
    controls,
  }
}
