import { adapters } from './bridge'
import { listViewBlocks } from '../../eproject/listViewProperties'
import { parseFontSpec } from '../../../shared/fontSpec'
import { isListView, listViewDefaults, listViewFlag, listViewType, readListViewColumns } from '../../../shared/listView'
import { basename } from 'node:path'
import type { NativeMenuItem, NativeWindow } from './ir'
import { NativeDiagnosticError } from './diagnostic'

const controlClasses = new Map<string, NativeWindow['controls'][number]['className']>([
  ['外形框','STATIC'], ['超级链接框','STATIC'], ['颜色选择器','STATIC'], ['滑块条','msctls_trackbar32'], ['调节器','msctls_updown32'],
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
    const listView = isListView({type: text(control.type), libraryId: text(control.libraryId), typeId: text(control.typeId) || undefined})
    const originalType = listView ? '超级列表框' : text(control.type)
    const scroll = originalType==='横向滚动条'||originalType==='纵向滚动条'
    const type = scroll ? '滑块条' : originalType
    const settings = record(control.properties)
    if (listView) {
      const columns = readListViewColumns(settings)
      if (!columns) return fail('超级列表框「' + text(control.name) + '」的列定义无效，请在报表列中检查标题和格式')
      if (columns.length || (settings.类型 != null && settings.类型 !== '')) settings.类型 = listViewType(settings,columns)
      else delete settings.类型
      settings.列 = columns
      for (const [key, value] of Object.entries(listViewDefaults)) {
        // 没有显式设置允许编辑的旧窗体仍可通过绑定编辑事件启用它。
        if (key === '允许编辑' && settings[key] == null) continue
        settings[key] ??= value
        if (typeof value === 'boolean') settings[key] = listViewFlag(settings[key])
      }
    }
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
    const nonvisual = ['外部数据提供者','数据库提供者','通用提供者','打印机','数据源','客户','服务器','数据报','端口'].includes(type)
    const id = listView ? 'iext' : (['表格','驱动器框','文件框','目录框'].includes(type) ? 'krnln' : '') || text(control.libraryId).replace(/^ycide\./, '') || (nonvisual ? 'krnln' : '') || (['画板','图片框','列表框','组合框','时钟','通用对话框','选择夹','选择列表框','日期框','月历','外部数据库'].includes(type) ? 'krnln' : '')
    const lib = adapters[id]
    if(typeof control.nativeProperties==='string'&&['表格','通用提供者','数据源'].includes(type)){
      const data=Buffer.from(control.nativeProperties,'base64')
      if(type==='通用提供者'&&data.length>=12){
        settings.初始行数=data.readInt32LE(4)
        settings.初始列数=data.readInt32LE(8)
      }else if(type!=='通用提供者'){
        const pos=type==='表格'?40:16
        if(data.length>=pos+4&&data.readUInt32LE(pos)===data.length-pos-4)
          settings[type==='表格'?'数据源':'数据提供者']=new TextDecoder('gbk').decode(data.subarray(pos+4))
      }
    }
    if(type==='数据库提供者'&&typeof control.nativeProperties==='string'){
      const data=Buffer.from(control.nativeProperties,'base64')
      if(data.length>=12){
        const size=data.readUInt32LE(8)
        if(size>0&&size<=data.length-12)settings.数据库文件名=new TextDecoder('gbk').decode(data.subarray(12,12+size))
      }
    }
    let binding:{source:string,column:string}|undefined
    if(['图片框','编辑框','选择框','日期框'].includes(type)&&typeof control.nativeProperties==='string'){
      const data=Buffer.from(control.nativeProperties,'base64')
      const decode=new TextDecoder('gbk')
      for(let at=Math.max(0,data.length-520);at+10<=data.length;at++){
        const n=data.readUInt32LE(at),end=at+4+n
        if(!n||end+4>=data.length||data.readUInt32LE(end)!==data.length-end-4)continue
        const source=decode.decode(data.subarray(at+4,end))
        if(rawControls.some(raw=>record(raw).name===source&&record(raw).type==='数据源')){
          binding={source,column:decode.decode(data.subarray(end+4))}
          break
        }
      }
    }
    const unit = type==='表格'||type==='数据源'?{name:type,className:'STATIC',style:0x100,click:false}:nonvisual && id === 'krnln' ? {name:type,className:'',style:0,click:false} : lib?.units?.find(u => u.name === type)
    const className = unit ? unit.className : controlClasses.get(type)
    if (className === undefined || (id && id !== 'krnln' && !unit)) {
      return fail(`暂不支持控件「${name || type}」（${type || '未知类型'}）`)
    }
    if (!name || controlNames.has(name)) fail(`控件名称缺失或重复「${name}」`)
    controlNames.add(name)
    let spriteRotation: {angle:number;follow:boolean}|undefined
    const nativeLists=new Map<string,Buffer>()
    if(type==='卷帘式菜单' && typeof control.nativeProperties==='string'){
      const block=Buffer.from(control.nativeProperties,'base64')
      const first=block.indexOf('MITL')
      if(first>=4){
        const end=first+block.readUInt32LE(first-4)
        if(end+8<=block.length){
          nativeLists.set('项目图标图片组',block.subarray(first,end))
          const size=block.readUInt32LE(end+4)
          if(size>=4 && end+8+size<=block.length)nativeLists.set('项目',block.subarray(end+8,end+8+size))
          const second=block.indexOf('MITL',end+8+size)
          if(second>=4 && second+block.readUInt32LE(second-4)<=block.length)
            nativeLists.set('项目列表图片组',block.subarray(second,second+block.readUInt32LE(second-4)))
        }
      }
    }
    if(type==='高级选择夹' && typeof control.nativeProperties==='string'){
      const block=Buffer.from(control.nativeProperties,'base64')
      if(block.length>=92 && block.readUInt32LE(0)===2){
        const length=block.readUInt32LE(80)
        if(length>=8 && length<=block.length-84)nativeLists.set('子夹数据',block.subarray(84,84+length))
      }
    }
    if((type==='动画框'||type==='动画物体')&&typeof control.nativeProperties==='string'){
      const block=Buffer.from(control.nativeProperties,'base64')
      const offset=type==='动画框'?20:80
      if(block.length>=offset && block.readUInt32LE(0)===1){
        if(type==='动画物体')spriteRotation={angle:block.readInt32LE(52),follow:!!block.readInt32LE(56)}
        const size=block.readUInt32LE(offset-4)
        if(size && size<=block.length-offset)
          nativeLists.set(type==='动画框'?'背景图片':'图片',block.subarray(offset,offset+size))
      }
    }
    if (listView && typeof control.nativeProperties === 'string') {
      const blocks = listViewBlocks(Buffer.from(control.nativeProperties,'base64'))
      for (const field of ['表头图片组','图片组','状态图片组'] as const) {
        const image = blocks[field]
        if (image && image.length >= 10 && image.toString('ascii',0,4) === 'MITL' && image.toString('ascii',8,10) === 'IL')
          nativeLists.set(field,image)
      }
      if (blocks.表项 && settings.表项 === undefined) nativeLists.set('表项',blocks.表项)
    }
    if(['工具条','树型框'].includes(type)&&typeof control.nativeProperties==='string'){
      const block=Buffer.from(control.nativeProperties,'base64')
      const start=block.indexOf('MITL')
      if(start>=4){
        const size=block.readUInt32LE(start-4)
        if(size>=10 && start+size<=block.length && block.toString('ascii',start+8,start+10)==='IL')
          nativeLists.set('图片组',block.subarray(start,start+size))
      }
      if(type==='树型框'){
        // Native .e stores one-based levels, the adapter expects parent indices.
        for(let pos=Math.max(0,start);pos+25<=block.length;pos++){
          if(block.readUInt32LE(pos)!==block.length-pos-4)continue
          const rows=Buffer.from(block.subarray(pos+4)),parents:number[]=[]
          let cursor=0,count=0
          while(cursor<rows.length){
            const end=rows.indexOf(0,cursor)
            if(end<0||end+21>rows.length)break
            const depth=rows.readInt32LE(end+17)
            if(depth<1||depth>parents.length+1)break
            rows.writeInt32LE(depth===1?-1:parents[depth-2],end+17)
            parents.length=depth
            parents[depth-1]=count++
            cursor=end+21
          }
          if(cursor===rows.length){nativeLists.set('项目',rows);break}
        }
      }
      if(type==='工具条'){
        // The last length-prefixed field contains the byte count and button records.
        for(let i=Math.max(0,start);i+8<=block.length;i++){
          if(block.readUInt32LE(i)!==block.length-i-4 || block.readUInt32LE(i+4)>(block.length-i-8)/8)continue
          nativeLists.set('工具条按钮',block.subarray(i+4))
          break
        }
      }
    }
    return {
      name,
      className,
      progress: type==='进度条' ? {
        style:(Number(settings.方向)===1?4:0)|(Number(settings.显示方式)===1?1:0)|(Number(settings.边框)===5?0x800000:0),
        exStyle:[0,0x200,0x100,0x20000,1,0][Number(settings.边框??1)]??0,
        min:Number(settings.最小位置??0)|0,max:Number(settings.最大位置??100)|0,position:Number(settings.位置??0)|0,
      } : undefined,
      standard: ['外形框','超级链接框','颜色选择器','滑块条'].includes(type) ? {type,settings} : undefined,
      checked: (type==='选择框'||type==='单选框') && settings.选中===true,
      spriteRotation,
      nativeLists:nativeLists.size?nativeLists:undefined,
      buttonImages: type==='图形按钮' && typeof control.nativeProperties==='string'
        ? Buffer.from(control.nativeProperties,'base64') : undefined,
      buttonStyle: type==='选择框'?3:type==='单选框'?9:type==='分组框'?7:undefined,
      originalType,binding,
      parentIndex:control.parentId ? rawControls.findIndex(c=>record(c).id===control.parentId)+1 : 0,
      markText: text(settings.标记),
      // iext 类型顺序为大图标、小图标、列表、报表。Win32 低两位的顺序不同。
      // 图片组由支持库持有，窗口销毁时不可重复释放。
      adapter: unit && { id, type, dll: lib.dll, click: unit.click,
        style: listView ? 0x10000 | 0x40 | [0,2,3,1][Number(settings.类型 ?? 0)] : unit.style },
      librarySettings: (lib?.surfaces || ['表格','驱动器框','文件框','目录框'].includes(type) || nonvisual || (id === 'iext' && type === '超级列表框') || id === 'echartbar' || id === 'figures' || ['画板','图片框','列表框','组合框','时钟','通用对话框','选择夹','选择列表框','日期框','月历','外部数据库'].includes(type) || lib?.external) ? settings : undefined,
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
  // Old v4 window property block stores the sound after a length prefix.
  const block=typeof form.nativeProperties==='string'?Buffer.from(form.nativeProperties,'base64'):undefined
  let backgroundMusic:Buffer|undefined
  if(block && block.length>=88 && block.readUInt32LE(0)===4){
    const size=block.readUInt32LE(80)
    if(size>=12 && size<=block.length-84 && ['MThd','RIFF'].includes(block.toString('ascii',84,88)))
      backgroundMusic=block.subarray(84,84+size)
  }
  return {
    name,backgroundMusic,
    placement: Number(props['位置']) === 1 || props['位置'] === '居中' ? 'center'
      : props['左边'] !== undefined || props['顶边'] !== undefined
        ? { x: coordinate(Number(props['左边']), 0, -32768), y: coordinate(Number(props['顶边']), 0, -32768) }
        : undefined,
    borderless: props['边框'] !== undefined ? props['边框'] === 0 :
      !!block && block.length >= 96 && [5,6].includes(block.readUInt32LE(0)) && block.readInt32LE(4) === 0,
    sourceFile: text(form.sourceFile), menu, menuEvents,
    title: text(props['标题'] ?? form.formTitle ?? form.title, name),
    width: coordinate(props['宽度'] ?? form.formWidth ?? form.width, 592, 1),
    height: coordinate(props['高度'] ?? form.formHeight ?? form.height, 384, 1),
    controls,
  }
}
