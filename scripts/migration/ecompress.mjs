// ZIP压缩是非可视功能组件，进度回调与压缩、解压调用同步执行。
export function configureZip(files) {
  const info = files['ecompress.library.json']
  const manifest = files['ecompress.window-units.json']
  const unit = manifest.windowUnits[0]
  info.dataTypes.find(t => t.name === 'ZIP压缩').nativeType = 'yczip::Archive'
  Object.assign(unit, {
    nonVisual: true, supportedTargets: ['windows'], toolboxCategory: '功能组件',
    description: '压缩文件、文件夹或字节集，将 ZIP 解压到目录。进度事件返回假可取消。也可声明 ZIP压缩 类型的变量。',
  })
  const calls = {
    FolderToZip: 'compress({0}, {1}, {progress:压缩进度})',
    BinToZip: 'compressBytes({0}, {1}, {2}, {progress:压缩进度})',
    ZipToFolder: 'extract({0}, {1}, {progress:解压缩进度})',
    GetZipText: 'message()',
  }
  const methods = []
  for (const c of files['ecompress.commands.ycmd.json'].commands) {
    const id = c.commandId.split('.')[1]
    if (id === 'SetUTF8Zip') {
      c.summary = '为后续 ZIP 操作设置文件名编码。默认使用 GBK。读取时优先尊重 ZIP 内的 UTF-8 标志。'
      manifest.commandBindings = [{ command: c.displayName, nativeCall: 'yczip::useUtf8({0})' }]
      continue
    }
    if (!calls[id]) throw Error('未知 ZIP 命令 ' + id)
    if (id === 'GetZipText') c.summary = '返回当前文件和进度。操作结束后返回完成、已取消或具体的错误信息。'
    let call = 'yczip::object({receiver}).' + calls[id]
    if (id === 'GetZipText') call = 'YC_TEXT(' + call + ')'
    methods.push({ unit: unit.name, member: c.displayName, memberEnglishName: id, call })
  }
  if (methods.length !== 4 || unit.events.length !== 2) throw Error('ZIP压缩成员或事件数不符')
  manifest.controlMethodBindings = methods
}
