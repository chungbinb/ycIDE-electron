// 公开成员以 2.0#0 帮助为准，保留旧命令号，运行时协议随重新导入生成。
export function configureFigures(files) {
  const unitFile = files['figures.window-units.json']
  const lib = files['figures.library.json']
  lib.description = files['plugin.json'].description = '在图形窗口中绘制、选择、编辑和组合图形。支持 Windows 系统原生窗口。'
  const unit = unitFile.windowUnits[0]
  unit.className = 'YcFigureWindow'
  unit.style = 'WS_CHILD | WS_TABSTOP | WS_CLIPCHILDREN'
  unit.supportedTargets = ['windows']
  unit.toolboxCategory = 'GDI控件'
  const properties = ['文档属性', '文档索引', '文档个数', '图形个数', '背景颜色', '边框', '允许滚动', '显示比例', '允许编辑文本', '允许右键菜单']
  const defaults = [undefined, 0, undefined, undefined, 16777215, 0, false, 100, false, false]
  for (const prop of unit.properties) {
    const i = properties.indexOf(prop.name)
    if (i < 0) continue
    if (i === 0) {
      prop.typeName = '字节集'
      prop.description = '当前图形窗口的文档数据。仅支持读写 ycIDE 图形文档。'
      prop.access = { get: 'ycfig::save({h})', set: 'ycfig::load({h}, {vbin})' }
      continue
    }
    prop.isReadOnly = i === 2 || i === 3
    if (i === 3) prop.englishName = 'FigureCount'
    const cast = prop.typeName === '逻辑型' ? '(bool)' : ''
    prop.access = { get: cast + 'ycfig::get({h}, ' + i + ')' }
    if (!prop.isReadOnly) {
      prop.messageIndex = i
      prop.defaultValue = defaults[i]
      prop.access.set = 'ycfig::set({h}, ' + i + ', {v})'
    }
  }
  const events = ['图形鼠标位置被移动', '图形鼠标进入', '图形鼠标离开', '图形鼠标左键被单击']
  unit.events = events.map((name, i) => {
    const ev = unit.events.find(evt => evt.name === name)
    if (!ev) throw Error('图形窗口缺少事件 ' + name)
    return { ...ev, channel: 'WM_NOTIFY', code: String(0x5700 + i), notifyItem: true }
  })

  lib.dataTypes.find(t => t.name === '图形操作接口').nativeType = 'ycfig::Ref'
  // 复用核心库“字体”的字段，当前核心库尚未提供编译期的字体值类型。
  lib.dataTypes.push({
    name: '字体', englishName: 'font', description: '图形文字所用的字体属性。', isWindowUnit: false, nativeType: 'ycfig::FontSpec',
    members: ['角度', '加粗', '倾斜', '删除线', '下划线', '字体大小', '字体名称'].map((name, i) => ({
      name, type: i === 6 ? '文本型' : (i === 0 || i === 5 ? '整数型' : '逻辑型'), description: '',
    })),
  })

  const commands = files['figures.commands.ycmd.json'].commands
  const calls = {
    AddDocument: 'ycfig::addDocument({h}, {0|nullptr}, {1|-1})',
    DeleteDocument: 'ycfig::deleteDocument({h}, {0})',
    GetFigureInterface: 'ycfig::select({h}, {0})',
    AddFigure: 'ycfig::add({h}, {0|3})',
    GetRealWidth: 'ycfig::extent({h}, true)',
    GetRealHeight: 'ycfig::extent({h}, false)',
    GetAllComIndex: 'ycfig::indices({h}, false)',
    GetPickedComIndex: 'ycfig::indices({h}, true)',
    UpdateWindow: 'ycfig::refresh({h})',
    SetFillPic: '{h}.SetFillPic({0|ycfig::skip}, {1|nullptr})',
    ZhiWenBenZiTi: '{h}.SetFont({0|nullptr}, {1|ycfig::skip})',
    GetText: 'YC_TEXT({h}.GetText())',
  }
  const bindings = []
  for (const c of commands) {
    if (c.ownerTypeName === '图形') c.isHidden = true
    if (c.isHidden) continue
    const method = c.commandId.split('.')[1]
    if (method === 'GetFigureInterface') c.params[0].description = '传入当前文档内一个图形索引或整数型索引数组。'
    if (method === 'SetDrawData') c.summary = '设置 ycIDE 绘图数据。数据格式无效时返回假。'
    const args = c.params.map((p, i) => {
      if (p.isVariable) return (p.type === '文本型' ? 'ycfig::textOut({' : 'ycfig::out({') + i + '|nullptr})'
      if (!p.optional) return '{' + i + '}'
      return '{' + i + '|' + (p.type === '文本型' ? 'nullptr' : 'ycfig::skip') + '}'
    })
    const call = calls[method] || '{h}.' + method + '(' + args.join(', ') + ')'
    bindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: method, call })
  }
  if (bindings.length !== 52) throw Error('图形库公开方法数量与 2.0#0 版不符')
  unitFile.controlMethodBindings = bindings
}
