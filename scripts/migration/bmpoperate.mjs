export function configureBitmap(files) {
  const info = files['bmpoperate.library.json']
  info.dataTypes.find(t => t.name === '位图').nativeType = 'ycbmp::Bitmap'
  const calls = {
    GetErrorText: 'error()', LoadBmpFile: 'load({0})', LoadBin: 'load({0})',
    GetBmFileBin: 'file()', GetWidth: 'width()', GetWidth_8: 'height()', GetBitCount: 'depth()',
    Create: 'create({0}, {1}, {2}, {3|-1})', GetColorTable: 'palette()', GetBits: 'pixels()',
    GetPixelColor: 'color({0}, {1})', GetPixelColorIndex: 'index({0}, {1})',
    IsHasColorTable: 'indexed()', IsEmpty: 'empty()',
    SetPixelColor: 'setColor({0}, {1}, {2})', SetPixelColorIndex: 'setIndex({0}, {1}, {2})',
    SetColorTable: 'setPalette({0})', SetBits: 'setPixels({0})', SetBitCount: 'convert({0})',
    CopyTo: 'copyTo({0|0}, {1|0}, {2|-1}, {3|-1}, ycbmp::out({4|nullptr}), {5|0}, {6|0}, {7|-1})',
    GetPointers: 'pointers({0}, {1})', Rotate90: 'quarter({0|true})', Mirror: 'mirror({0}, {1})',
    CreateCompitableBitmap: 'compatible({0|0})', FromHandle: 'fromHandle({0})', Rotate: 'rotate({0}, {1})',
    GetHorzResolution: 'resolution(0)', GetVertResolution: 'resolution(1)',
    GetHorzResolution_31: 'setResolution(0, {0})', GetVertResolution_32: 'setResolution(1, {0})',
    MapFile: 'map({0}, {1})',
  }
  const protocol = { version: '1.0', controlMethodBindings: [], commandBindings: [] }
  for (const c of files['bmpoperate.commands.ycmd.json'].commands) {
    if (c.isHidden) continue
    const id = c.commandId.split('.')[1]
    for (const p of c.params) if (/句柄$|指针$/.test(p.name)) p.type = '长整数型'
    if (id === 'Bitmap_ConvertBitCount') {
      c.summary = '将未压缩 BMP 数据转换为指定的位深度。DC 可传 0，失败返回空字节集。'
      c.params[1].description = '需要完整的未压缩 BMP 文件数据。'
      protocol.commandBindings.push({ command: c.displayName, nativeCall: 'ycbmp::convertFile({0}, {1}, {2})' })
      continue
    }
    if (!calls[id]) throw Error('未知位图方法 ' + id)
    if (id === 'GetPointers') c.summary = '两个输出变量均为长整数型，分别接收信息头和像素地址。重新载入、替换或释放位图后失效。'
    if (id === 'CreateCompitableBitmap') {
      c.returnType = '长整数型'
      c.summary = '返回兼容位图句柄，失败返回 0。使用完毕后调用 DeleteObject 释放该句柄。'
    }
    if (id === 'CopyTo') {
      c.params[4].isVariable = true
      c.params[4].description = '省略时复制到自身。区域重叠时使用复制前的像素。'
    }
    if (id === 'MapFile') c.summary = '以写时复制方式映射未压缩 BMP，修改仅影响当前位图。可传 0 使用默认 DC。'
    if (id === 'Create') {
      c.summary = '根据指定的宽度、高度、位深度及初始颜色创建位图。创建成功后替换原有数据。'
      c.params[3].description = '省略时将像素数据清零。'
    }
    if (id === 'GetWidth_8') c.summary = '返回位图高度。自顶向下存储时为负数，失败返回 -1。'
    let call = '{h}.' + calls[id]
    if (id === 'GetErrorText') call = 'YC_TEXT(' + call + ')'
    protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: id, call })
  }
  files['bmpoperate.compile-protocol.json'] = protocol
}
