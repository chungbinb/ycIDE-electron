type Control = { type: string; name: string; extraProps: Record<string, unknown> }
type Form = { formName: string; controls: Control[] }
type Callback = { params: Array<{ type: string; isArray?: boolean; isByRef?: boolean }>; returnType: string }

const types = new Map([['表格','Table'], ['端口','Serial'], ['数据源','Grid']])
export function dataComponentType(type: string): string {
  return types.get(type) || ''
}

export function dataComponentsFor(form: Form, index: number) {
  return form.controls.flatMap((control, i) => {
    const cpp = dataComponentType(control.type)
    if (!cpp) return []
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(control.name)) throw Error('组件名无效：' + control.name)
    return [{ control, cpp, symbol: 'yc_component_' + index + '_' + i }]
  })
}


const sheetOptions = ['表格线颜色','背景颜色','允许选择块','显示标尺','显示空表格线','禁止调整行高','禁止调整列宽','允许粘贴扩展']
export const commonDataProperty = (type:string,key:string) =>
  (type==='表格'||type==='数据源') && ['左边','顶边','宽度','高度','标记','可视','禁止','鼠标指针'].includes(key)

export function dataProperty(type:string,obj:string,key:string,value?:string) {
  if(type==='端口' && key==='事件字符') return value===undefined
    ? 'YC_TEXT('+obj+'.eventChar.c_str())' : obj+'.eventChar = YC_TEXT('+value+').c_str()'
  if(type==='数据源'){
    const option = ['只读','允许添加','允许删除'].indexOf(key)
    if(option<0)return ''
    return 'yc_automation::Navigator::permission(yc_get_control_handle_by_name(L"'+obj+'"),'+option+
      (value===undefined?'':',!!('+value+')')+')'
  }
  if(type!=='表格')return ''
  const view=obj+'.active()'
  if(key==='数据源'){
    if(value===undefined)return view+'.数据源'
    return '{ auto& t='+view+'; if(t.viewHandle && IsWindow(t.viewHandle)) t.bind(t.viewHandle,'+value+'); else t.数据源='+value+'; '+obj+'.数据源=t.数据源; }'
  }
  const index=sheetOptions.indexOf(key)
  if(index<0 && key!=='缩放比')return ''
  const target=index<0?'(*'+view+'.zoom)':view+'.options['+index+']'
  if(value===undefined)return target
  const rhs=index<0?'std::clamp((int)('+value+'),20,1000)':value
  return target+' = '+rhs+'; if(IsWindow('+obj+'.viewHandle)) InvalidateRect('+obj+'.viewHandle,nullptr,TRUE)'
}

// 对象在窗口内共享。先初始化数据源和串口，再绑定表格，不依赖绘制顺序。
export function dataComponentCode(form: Form, index: number, callbacks: Map<string, Callback>, preview: boolean, quote: (value: string) => string) {
  const entries = dataComponentsFor(form, index)
  const declarations: string[] = []
  const init: string[] = []
  const attach = new Map<Control,string>()
  const close: string[] = []
  for (const {control: c, cpp, symbol: obj} of entries) {
    declarations.push('yc_automation::' + cpp + ' ' + obj + ';')
    const p = c.extraProps
    const number = (key:string, fallback:number) => {
      const raw = p[key] ?? fallback
      return raw === '真' ? 1 : raw === '假' ? 0 : Number(raw) | 0
    }
    const handler = (event:string, count = 0):string => {
      const name = '_' + c.name.replace(/^_+/, '') + '_' + event
      const cb = callbacks.get(name)
      if (!cb) return '0'
      if ((cb.returnType && cb.returnType !== '无返回值') || cb.params.length !== count ||
          cb.params.some(arg => arg.type !== '整数型' || arg.isArray || arg.isByRef)) {
        throw Error(name + ' 需要 ' + count + ' 个整数型参数且无返回值')
      }
      const args = Array.from({length:count},(_,i) => 'v'+i)
      const params = args.map(a => 'int '+a)
      declarations.push('extern void '+name+'('+params.join(',')+');')
      return '(uintptr_t)+[](' + ['HWND', ...params].join(',') + '){ int prev=g_ycCurEventWin; g_ycCurEventWin=' + index +
        '; ' + name + '(' + args.join(',') + '); g_ycCurEventWin=prev; }'
    }
    init.push(obj+' = yc_automation::'+cpp+'{};')
    if (cpp === 'Grid') {
      const ro = number('只读',0)
      init.push(obj+'.state->readOnly='+ro+';')
      if (p['数据提供者']) {
        const provider = String(p['数据提供者'])
        const source = form.controls.find(u=>u.name===provider && u.type==='通用提供者')
        if (!source) throw Error(c.name+' 无法绑定数据提供者「'+provider+'」，请检查组件名和提供者类型')
        const rows = Number(source.extraProps['初始行数']) | 0
        const cols = Number(source.extraProps['初始列数']) | 0
        init.push(obj+'.state->reset('+Math.max(1,rows)+','+Math.max(1,cols)+');')
      }
      const hooks = ['当前记录改变','添加记录','删除记录'].map((event,i) => 'nav.callbacks['+i+']='+handler(event)+';')
      attach.set(c,'{ yc_automation::Navigator nav; nav.grid='+obj+'; nav.form=hWndParent; nav.readOnly='+ro+
        '; nav.allowAdd='+number('允许添加',1)+'; nav.allowDelete='+number('允许删除',1)+'; '+hooks.join(' ')+' nav.attach(hCtrl); }')
    } else if (cpp === 'Serial') {
      for (const [key,value] of Object.entries({端口号:1,波特率:9600,数据位数:8,停止位数:1,等待时间:1000,流控制方案:0,Rts流控制:0,Dtr流控制:0})) {
        init.push(obj+'.'+key+'='+number(key,value)+';')
      }
      init.push(obj+'.奇偶校验='+(number('奇偶校验',0)?number('奇偶校验方案',1):0)+';',
        obj+'.eventChar=L"'+quote(String(p['事件字符']||''))+'";',obj+'.device->owner=hWndParent;',
        obj+'.device->signal='+handler('收到信号',1)+';',obj+'.device->data='+handler('数据到达',1)+';')
      if (!preview && number('自动启动',0)) init.push(obj+'.call(442,{});')
      close.push(obj+'.device->close();')
    } else {
      const source = entries.find(e=>e.cpp==='Grid' && e.control.name===p['数据源'])
      if (p['数据源'] && !source) throw Error(c.name+' 找不到数据源「'+p['数据源']+'」')
      sheetOptions.forEach((key,i)=>{ if(p[key]!=null)init.push(obj+'.options['+i+']='+number(key,0)+';') })
      init.push('*'+obj+'.zoom='+Math.min(1000,Math.max(20,number('缩放比',100)))+';')
      const hooks = ['内容被改变','光标位置改变','选择行列数改变','行高被改变','列宽被改变','尺寸被扩展'].map((event,i)=>handler(event,[4,0,0,1,1,0][i]))
      attach.set(c,'{ '+(source?obj+'.数据源='+source.symbol+'; ':'')+'uintptr_t hooks[]={'+hooks.join(',')+'}; yc_automation::attachSheet('+obj+',hCtrl,hWndParent,hooks); }')
    }
  }
  const code = (lines:string[]) => lines.length ? lines.join('\n')+'\n' : ''
  return { declarations:code(declarations),init:code(init),close:code(close),attach }
}
