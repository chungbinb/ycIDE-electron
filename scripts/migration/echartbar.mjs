// 2.0#0 的三个图表使用相同的属性消息号。将名称而非原表序号映射到运行时。
export function configureCharts(files) {
  const units = files['echartbar.window-units.json']
  const info = files['echartbar.library.json']
  const props = [
    ['有无边框', false], ['边框颜色', 0xbcb4ac], ['背景颜色', 0xffffff], ['背景图片'], ['拉伸底图', true],
    ['三维图形', false], ['显示标题', true], ['标题文字', ''], ['标题字体'], ['标题颜色', 0x382719],
    ['X轴单位', ''], ['Y轴单位', ''], ['标注字体'], ['标注颜色', 0x74604c], ['Y轴最大值', 0],
    ['Y轴刻度数', 5], ['显示图例', true], ['图例字体'], ['图例文字颜色', 0x594332], ['图例数量', 1],
    ['当前图例索引', 0], ['当前图例文字', ''], ['当前图例颜色', 0xc57d2b], ['X轴标注数量', 1],
    ['当前X轴标注索引', 0], ['当前X轴标注文字', ''], ['当前数据值', 0], ['显示小数位', 0],
    ['显示标注', true], ['提示文本', ''], ['显示饼图边界线', false], ['单位', ''], ['饼图立体厚度', 0], ['表面长短轴比', 2],
  ]
  const limits = { BarChart: 38, PieChart: 31, LineChart: 37 }
  const bindings = []
  for (const unit of units.windowUnits) {
    if (unit.properties.length !== limits[unit.englishName]) throw Error('图表属性数量不符 ' + unit.name)
    unit.className = 'Yc' + unit.englishName
    unit.style = 'WS_CHILD | WS_CLIPSIBLINGS'
    unit.supportedTargets = ['windows']
    unit.toolboxCategory = 'GDI控件'
    for (const p of unit.properties.slice(8)) {
      const name = p.name === '图例字体颜色' ? '图例文字颜色' : p.name
      const i = props.findIndex(([key]) => name === key)
      if (i < 0) throw Error('未知图表属性 ' + name)
      if (p.name === '标题字体') p.englishName = 'CaptionFont'
      if (p.name === '当前X轴标注文字') p.englishName = 'XMarkText'
      if (p.name === '当前图例索引' || p.name === '当前X轴标注索引') p.description += '。ycIDE 从 0 开始编号。'
      if (p.name === 'Y轴最大值') p.description += '。设为 0 时自动缩放。'
      p.messageIndex = i + 1
      if (props[i][1] !== undefined) p.defaultValue = props[i][1]
      const args = '{h}, ' + (i + 1)
      let get = 'ycchart::number(' + args + ')'
      let set = 'ycchart::setNumber(' + args + ', {v})'
      if (p.typeName === '逻辑型') get = '(bool)' + get
      if (p.typeName === '双精度小数型') get = 'ycchart::value({h})'
      if (p.typeName === '文本型') {
        get = 'YC_TEXT(ycchart::text(' + args + '))'
        set = 'ycchart::setText(' + args + ', {vtext})'
      }
      if (p.typeName === '字体') {
        get = 'ycchart::font(' + args + ')'
        set = 'ycchart::setFont(' + args + ', {v})'
      }
      if (p.typeName === '图片') {
        get = 'ycchart::background({h})'
        set = 'ycchart::setBackground({h}, {vbin})'
      }
      p.access = { get, set }
    }
    const command = files['echartbar.commands.ycmd.json'].commands.find(c => c.ownerTypeName === unit.name)
    bindings.push({
      unit: unit.name, member: command.displayName, memberEnglishName: command.commandId.split('.')[1],
      call: 'ycchart::print({h}, {0}, {1|0}, {2|0}, {3|-1}, {4|-1})',
    })
  }
  info.dataTypes.push({
    name: '字体', englishName: 'font', description: '标题、坐标轴标注和图例使用的字体。', isWindowUnit: false, nativeType: 'ycchart::FontSpec',
    members: ['角度', '加粗', '倾斜', '删除线', '下划线', '字体大小', '字体名称'].map((name, i) => ({
      name, type: i === 6 ? '文本型' : (i === 0 || i === 5 ? '整数型' : '逻辑型'), description: '',
    })),
  }, {
    name: '打印机', englishName: 'printer', description: '图表打印作业。使用开始打印、换页、结束打印、取消打印和取设备句柄。', isWindowUnit: false, nativeType: 'ycchart::Printer',
  })
  for (const [member, call] of [
    ['开始打印', 'begin({0|true}, {1|true}, ycchart::Paper({2|0}), {3|0}, {4|0}, {5|0})'],
    ['换页', 'nextPage()'], ['结束打印', 'end()'], ['取消打印', 'cancel()'], ['取设备句柄', 'handle()'],
  ]) bindings.push({ unit: '打印机', member, call: '{h}.' + call })
  units.controlMethodBindings = bindings
}
