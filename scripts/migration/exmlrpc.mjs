// 原始结构成员保存 32 位内部指针，在 64 位工程中由持有运行状态的对象取代。
export function configureRpc(files) {
  const info = files['exmlrpc.library.json']
  info.description = files['plugin.json'].description = '在 ycIDE 服务端与客户端之间传输文本和字节集。使用 ycIDE 自有协议，默认监听本机地址。'
  const server = info.dataTypes.find(t => t.name === '远程服务')
  server.nativeType = 'ycrpc::Server'
  server.members = [
    { name: '监听地址', type: '文本型', description: '启动前指定的 IPv4 地址，默认 127.0.0.1。' },
    { name: '实际端口', type: '整数型', description: '启动成功后可读取实际监听的端口。传入 0 由系统分配。' },
  ]
  const client = info.dataTypes.find(t => t.name === '请求客户端')
  client.nativeType = 'ycrpc::Client'
  client.members = []
  const bindings = []
  for (const c of files['exmlrpc.commands.ycmd.json'].commands) {
    if (c.isHidden) continue
    const method = c.commandId.split('.')[1]
    const args = c.params.map((p, i) => {
      if (p.optional) return '{' + i + (p.type === '逻辑型' ? '|true}' : '|nullptr}')
      if (p.isVariable && p.type === '文本型') return '{' + i + '}.s'
      if (p.type === '通用型') return 'ycrpc::Destination({' + i + '})'
      return '{' + i + '}'
    })
    bindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: method, call: '{h}.' + method + '(' + args.join(', ') + ')' })
  }
  if (bindings.length !== 22) throw Error('远程服务公开方法数量与 2.0#0 版不符')
  files['exmlrpc.compile-protocol.json'] = { version: '1.0', controlMethodBindings: bindings }
}
