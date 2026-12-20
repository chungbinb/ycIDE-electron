export function configureSocket(files) {
  const info = files['sock.library.json']
  const types = { 网络服务器: 'Server', 网络客户端: 'Client', 网络数据报: 'Datagram', 对方信息: 'Peer' }
  for (const t of info.dataTypes) t.nativeType = 'ycsock::' + types[t.name]
  const calls = {
    start_server: 'start({0})', stop_server: 'stop()', accept_server: 'accept({0})',
    recv_server: 'receive({0}, {1}, ycsock::out({2|nullptr}))',
    send_server: 'send({0}, ycsock::binary({1}), {2})',
    close_client: 'disconnect({0})', get_client_ip: 'ip({0})', get_client_port: 'port({0})',
    connect_client: 'connect({0}, {1})', client_close: 'close()',
    recv_client: 'receive({0}, ycsock::out({1|nullptr}))',
    send_client: 'send(ycsock::binary({0}), {1})',
    setup_udp: 'bind({0|0})', close_udp: 'close()',
    recvfrom_udp: 'receive({0}, {1}, ycsock::out({2|nullptr}))',
    sendto_udp: 'send({0}, ycsock::binary({1}), {2})',
    get_local_name: 'name()', get_local_ip: 'addresses()', get_local_port: 'port()',
  }
  const protocol = { version: '1.0', commandBindings: [], controlMethodBindings: [] }
  for (const c of files['sock.commands.ycmd.json'].commands) {
    if (c.isHidden) continue
    const id = c.commandId.split('.')[1]
    if (!calls[id]) throw Error('未知通讯命令 ' + id)
    if (c.displayName === '发送') {
      c.params.find(p => p.name === '数据').description = '字节集按原样发送，文本使用 UTF-8，数值使用其二进制表示。'
    }
    let call = (c.ownerTypeName ? '{h}.' : 'ycsock::') + calls[id]
    if (c.returnType === '文本型') call = 'YC_TEXT(' + call + ')'
    if (c.returnType === '文本型数组') call = 'yc_ary_from_text(' + call + ')'
    if (c.ownerTypeName) protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: id, call })
    else protocol.commandBindings.push({ command: c.displayName, nativeCall: call })
  }
  files['sock.compile-protocol.json'] = protocol
}
