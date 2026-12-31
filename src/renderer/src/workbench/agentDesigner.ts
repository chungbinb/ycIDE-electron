import {initialProperties,resolveControlPropValue,resolveFormPropValue} from '../components/Editor/designProperties'
import type { DesignForm, LibWindowUnit, LibUnitEvent, LibUnitProperty } from '../components/Editor/VisualDesigner'

function numberField(input: string, size: boolean) {
  const n = Number(input)
  if (!input.trim() || !Number.isInteger(n) || n < (size ? 1 : -32768) || n > 32767) throw new Error('控件坐标或尺寸不合法。')
  return n
}

function identifier(name: string) {
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) throw new Error('名称无效。')
  return name
}

export function appendEvent(content: string, args: Record<string, string>, event?: LibUnitEvent, windowEvent=false) {
  const target = identifier(args.target)
  const name = '_' + (windowEvent ? target : target.replace(/^_+/, '')) + '_' + identifier(args.event)
  if (content.split('\n').some(line=>line.trim().match(/^\.子程序\s+([^,，\s]+)/)?.[1]===name)) throw new Error('该事件已经存在，请读取后修改。')
  if (/^\s*\.?(子程序|程序集|参数)/m.test(args.body)) throw new Error('事件内容只能包含语句。')
  const result = event?.returnType?.trim()
  const lines = ['.子程序 ' + name + (result && result !== '无返回值' ? ', '+result : '')]
  for(const [i,arg] of (event?.args || []).entries()){
    lines.push('    .参数 '+(arg.name || '参数'+(i+1))+', '+(arg.dataType || '整数型')+(arg.isByRef?', 传址':''))
  }
  return content.trimEnd() + '\n\n' + [...lines,args.body,''].join('\n')
}

export function resolveUnit(form:DesignForm,target:string,units:LibWindowUnit[]) {
  if(target===form.name)return units.find(u=>u.topLevel && u.name==='窗口') ?? units.find(u=>u.topLevel)
  const ctrl=form.controls.find(c=>c.name===target)
  if(!ctrl)throw new Error('找不到控件 '+target)
  return units.find(u=>u.name===ctrl.type && (!ctrl.libraryId || u.libraryName===ctrl.libraryId))
}

function typedValue(p:LibUnitProperty, raw:string) {
  const text=raw.trim()
  if(p.isReadOnly)throw new Error(p.name+' 是只读属性。')
  if(p.typeName==='逻辑型'){
    if(/^(真|true|1)$/i.test(text))return true
    if(/^(假|false|0)$/i.test(text))return false
    throw new Error('逻辑值必须为真或假。')
  }
  if(p.pickOptions?.length){
    const index=/^\d+$/.test(text)?Number(text):p.pickOptions.findIndex(v=>v===text||v.replace(/^\d+[.、]\s*/,'')===text)
    if(index<0 || index>=p.pickOptions.length)throw new Error('可选值为 '+p.pickOptions.join('、'))
    return index
  }
  if(p.typeName==='字体'||p.name==='字体'){
    if(!text)return ''
    const font=JSON.parse(text)
    if(!font || typeof font.name!=='string'||!font.name.trim() || (font.size!=null && !(Number.isFinite(font.size)&&font.size>0)))throw new Error('字体需要 name 和有效字号 size。')
    return JSON.stringify(font)
  }
  const color=p.typeName.includes('颜色') || /颜色$|底色$/.test(p.name)
  if(color && text==='#透明')return -16777216
  if(color && /^#[\da-f]{6}$/i.test(text))return parseInt(text.slice(5)+text.slice(3,5)+text.slice(1,3),16)
  if(color || /整数|短整数|字节型|长整数|小数型/.test(p.typeName) || p.name==='鼠标指针'){
    const n=Number(text)
    if(!text||!Number.isFinite(n)||(!p.typeName.includes('小数')&&!Number.isSafeInteger(n)))throw new Error(p.name+' 需要有效数值。')
    return n
  }
  return raw
}

export function readProperty(form:DesignForm,args:Record<string,string>,units:LibWindowUnit[]) {
  const {target,property}=args
  const unit=resolveUnit(form,target,units)
  const control=form.controls.find(c=>c.name===target)
  const p=unit?.properties?.find(item=>item.name===property || item.englishName===property)
  if(!p){
    const common:Record<string,unknown>={宽度:control?.width??form.width,高度:control?.height??form.height,标题:control?.text??form.title}
    if(control)Object.assign(common,{内容:control.text,文本:control.text,左边:control.left,顶边:control.top,可视:control.visible,禁止:!control.enabled})
    if(!Object.prototype.hasOwnProperty.call(common,property))throw new Error('未声明该属性。')
    return {target,property,value:common[property]}
  }
  const value=control?resolveControlPropValue(p,control):resolveFormPropValue(p,form)
  return {target,property:p.name,value,type:p.typeName,readOnly:p.isReadOnly,option:typeof value==='number'?p.pickOptions?.[value]:undefined}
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
      text: args.text, visible: true, enabled: true, properties: initialProperties(unit.libraryName,unit.name),
    }] }
  }
  const {target,property,value}=args
  const unit=resolveUnit(form,target,units)
  const prop=unit?.properties?.find(p=>p.name===property || p.englishName===property)
  const key=prop?.name || property
  if(prop?.isReadOnly)throw new Error(key+' 是只读属性。')
  if(['__proto__','constructor','prototype'].includes(key))throw new Error('属性无效。')
  const geometry:Record<string,string>={左边:'left',顶边:'top',宽度:'width',高度:'height'}
  const size=key==='宽度'||key==='高度'
  if(target===form.name){
    if(key==='标题')return {...form,title:value}
    if(size)return {...form,[geometry[key]]:numberField(value,true)}
    if(!prop)throw new Error('不支持该窗口属性。')
    return {...form,properties:{...form.properties,[key]:typedValue(prop,value)}}
  }
  const control=form.controls.find(c=>c.name===target)!
  const next={...control,properties:{...control.properties}}
  if(key==='内容'||key==='标题'||key==='文本'){
    next.text=value
    for(const alias of ['标题','内容','文本'])if(alias in next.properties || alias===prop?.name)next.properties[alias]=value
  }else if(Object.prototype.hasOwnProperty.call(geometry,key)){
    Object.assign(next,{[geometry[key]]:numberField(value,size)})
  }else{
    if(!prop)throw new Error('不支持该控件属性。')
    const converted=typedValue(prop,value)
    if(key in next.properties)next.properties[key]=converted
    if(key==='可视')next.visible=!!converted
    else if(key==='禁止')next.enabled=!converted
    else next.properties[key]=converted
  }
  return {...form,controls:form.controls.map(c=>c===control?next:c)}
}
