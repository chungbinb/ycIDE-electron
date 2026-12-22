import { adapters } from './bridge'
import { parseFontSpec } from '../../../shared/fontSpec'
import { basename } from 'node:path'
import type { NativeMenuItem, NativeWindow } from './ir'
import { NativeDiagnosticError } from './diagnostic'

const controlClasses = new Map<string, NativeWindow['controls'][number]['className']>([
  ['外形框','STATIC'], ['超级链接框','STATIC'], ['颜色选择器','STATIC'], ['滑块条','msctls_trackbar32'],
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
  const menuEvents:string[] = []
  function parseMenu(items:unknown, depth=0):NativeMenuItem[] {
    if (!items) return []
    if (!Array.isArray(items) || depth > 32) return fail('窗口菜单结构无效或嵌套过深')
    const rows:NativeMenuItem[] = []
    for (const value of items) {
      const item=record(value)
      const hidden = item.visible === false
      const name=text(item.name), caption=text(item.caption)
      const separator=item.separator || caption === '-'
      const children=separator ? [] : parseMenu(item.children,depth+1)
      if (!separator && !children.length && name) menuEvents.push('_'+name+'_被选择')
      rows.push({name,caption,children,hidden,flags:separator ? 0x800 : (item.checked ? 8 : 0) | (item.disabled ? 1 : 0)})
    }
    return rows
  }
  const menu=parseMenu(form.menu)
  if (form.controls !== undefined && !Array.isArray(form.controls)) fail('窗口控件定义无效')
  const name = text(form.name ?? form.formName, basename(fileName).replace(/\.efw$/i, '')) || '_启动窗口'
  const props = record(form.properties)
  const rawControls: unknown[] = Array.isArray(form.controls) ? form.controls : []
  if (rawControls.length > 65534) fail('窗口控件数量超出限制')
  const controlNames = new Set<string>()
  const controls = rawControls.map(raw => {
    const control = record(raw)
    const originalType = text(control.type)
    const scroll = originalType==='横向滚动条'||originalType==='纵向滚动条'
    const type = scroll ? '滑块条' : originalType
    const settings = record(control.properties)
    if (scroll) Object.assign(settings,{方向:originalType==='纵向滚动条',刻度类型:3})
    if (type === '图片框' && typeof control.nativeProperties === 'string') {
      const block=Buffer.from(control.nativeProperties,'base64')
      if (block.length>=24 && [1,2].includes(block.readInt32LE(0))) {
        const size=block.readUInt32LE(20)
        if (size>block.length-24) fail('图片框的图片数据不完整')
        if (size && settings.图片 === undefined) settings.图片=block.subarray(24,24+size)
        settings.背景颜色 ??= block.readInt32LE(8)
      }
    }
    if (type === '选择夹' && typeof control.nativeProperties === 'string') {
      const data = Buffer.from(control.nativeProperties, 'base64')
      if (data.length >= 26 && data.readUInt32LE() === 2) {
        const titles: string[] = []
        const count = data.readUInt16LE(24)
        let offset = 26
        const decoder = new TextDecoder('gbk')
        for (let i=0; i<count && offset+4<=data.length; i++) {
          const length = data.readUInt32LE(offset)
          offset += 4
          if (offset+length>data.length) break
          titles.push(decoder.decode(data.subarray(offset,offset+length)))
          offset += length
        }
        if (titles.length === count) settings.子夹名称 = titles
      }
    }
    const name = text(control.name)
    const nonvisual = ['打印机','数据源','客户','服务器','数据报','端口'].includes(type)
    const id = (['驱动器框','文件框','目录框'].includes(type) ? 'krnln' : '') || text(control.libraryId).replace(/^ycide\./, '') || (nonvisual ? 'krnln' : '') || (['画板','图片框','列表框','组合框','时钟','通用对话框','选择夹','选择列表框','日期框','月历','外部数据库'].includes(type) ? 'krnln' : '')
    const lib = adapters[id]
    const unit = nonvisual && id === 'krnln' ? {name:type,className:'',style:0,click:false} : lib?.units?.find(u => u.name === type)
    const className = unit ? unit.className : controlClasses.get(type)
    if (className === undefined || (id && id !== 'krnln' && !unit)) {
      return fail(`暂不支持控件「${name || type}」（${type || '未知类型'}）`)
    }
    if (!name || controlNames.has(name)) fail(`控件名称缺失或重复「${name}」`)
    controlNames.add(name)
    return {
      name,
      className,
      standard: ['外形框','超级链接框','颜色选择器','滑块条'].includes(type) ? {type,settings} : undefined,
      checked: (type==='选择框'||type==='单选框') && settings.选中===true,
      buttonImages: type==='图形按钮' && typeof control.nativeProperties==='string'
        ? Buffer.from(control.nativeProperties,'base64') : undefined,
      buttonStyle: type==='选择框'?3:type==='单选框'?9:type==='分组框'?7:undefined,
      markText: text(settings.标记),
      adapter: unit && { id, type, dll: lib.dll, style: unit.style, click: unit.click },
      librarySettings: (['驱动器框','文件框','目录框'].includes(type) || nonvisual || (id === 'iext' && type === '超级列表框') || id === 'echartbar' || id === 'figures' || ['画板','图片框','列表框','组合框','时钟','通用对话框','选择夹','选择列表框','日期框','月历','外部数据库'].includes(type) || lib?.external) ? settings : undefined,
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
    sourceFile: text(form.sourceFile), menu, menuEvents,
    title: text(props['标题'] ?? form.formTitle ?? form.title, name),
    width: coordinate(props['宽度'] ?? form.formWidth ?? form.width, 592, 1),
    height: coordinate(props['高度'] ?? form.formHeight ?? form.height, 384, 1),
    controls,
  }
}
