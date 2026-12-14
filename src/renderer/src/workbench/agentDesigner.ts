import type { DesignForm, LibWindowUnit } from '../components/Editor/VisualDesigner'

function numberField(input: string, size: boolean) {
  const n = Number(input)
  if (!input.trim() || !Number.isInteger(n) || n < (size ? 1 : -32768) || n > 32767) throw new Error('控件坐标或尺寸不合法。')
  return n
}

function identifier(name: string) {
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) throw new Error('名称无效。')
  return name
}

export function appendEvent(content: string, args: Record<string, string>) {
  const name = '_' + identifier(args.target).replace(/^_+/, '') + '_' + identifier(args.event)
  if (content.includes(name)) throw new Error('该事件已经存在，请读取后修改。')
  if (/^\s*\.?(子程序|程序集)/m.test(args.body)) throw new Error('事件内容只能包含语句。')
  return content.trimEnd() + '\n\n.子程序 ' + name + '\n' + args.body + '\n'
}

export function changeForm(form: DesignForm, action: string, args: Record<string, string>, units: LibWindowUnit[]): DesignForm {
  if (action === 'add_control') {
    const unit = units.find(u => !u.topLevel && u.name === args.type && u.targetSupported !== false)
    if (!unit) throw new Error('找不到当前平台可用的控件类型。')
    const name = identifier(args.name)
    if (form.name === name || form.controls.some(c => c.name === name)) throw new Error('控件名已存在。')
    return { ...form, controls: [...form.controls, {
      id: 'ctrl_' + crypto.randomUUID(), type: unit.name, name,
      libraryId: unit.libraryName, typeId: unit.englishName,
      left: numberField(args.left, false), top: numberField(args.top, false),
      width: numberField(args.width, true), height: numberField(args.height, true),
      text: args.text, visible: true, enabled: true, properties: {},
    }] }
  }
  const { target, property, value } = args
  if (target === form.name) {
    if (property === '标题') return { ...form, title: value }
    if (property === '宽度') return { ...form, width: numberField(value, true) }
    if (property === '高度') return { ...form, height: numberField(value, true) }
    throw new Error('窗口只支持修改标题、宽度和高度。')
  }
  const control = form.controls.find(c => c.name === target)
  if (!control) throw new Error('控件不存在。')
  const next = { ...control }
  if (property === '内容' || property === '标题') {
    next.text = value
    next.properties = { ...control.properties }
    for (const key of ['标题', '内容', '文本']) {
      if (key in next.properties) next.properties[key] = value
    }
  } else if (property === '左边') next.left = numberField(value, false)
  else if (property === '顶边') next.top = numberField(value, false)
  else if (property === '宽度') next.width = numberField(value, true)
  else if (property === '高度') next.height = numberField(value, true)
  else throw new Error('不支持该控件属性。')
  return { ...form, controls: form.controls.map(c => c === control ? next : c) }
}
