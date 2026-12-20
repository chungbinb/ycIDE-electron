export function configurePackets(files) {
  const info = files['erawsock.library.json']
  const manifest = files['erawsock.commands.ycmd.json']
  const types = { 原始套接字: 'RawReader', ARP协议: 'FrameReader', IP报头: 'IP', TCP报头: 'TCP',
    ICMP报头: 'ICMP', 以太网头: 'Ethernet', ARP头: 'ARP' }
  for (const t of info.dataTypes) {
    if (types[t.name]) t.nativeType = 'ycpacket::' + types[t.name]
    if (t.name === 'ARP协议') t.description = '离线读取以太网帧，不需要安装抓包驱动。'
    if (!types[t.name]) continue
    for (const m of t.members || []) {
      if (m.type === '短整数型') m.type = '整数型'
      if (['序列号', '确认号', '选项和填充'].includes(m.name)) m.type = '长整数型'
    }
  }
  const methods = { 7: 'ip', 8: 'tcp', 9: 'icmp', 17: 'ip', 18: 'ethernet', 19: 'arp' }
  const protocol = { version: '1.0', controlMethodBindings: [] }
  for (const c of manifest.commands) {
    const method = methods[c.commandIndex]
    if (!method) { c.interfaceOnly = true; continue }
    c.params[1].isVariable = true
    c.summary += '只解析已有字节集，不访问网络。无效或不完整的报文会清空输出对象。'
    protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName,
      memberEnglishName: c.commandId.split('.')[1], call: '{h}.' + method + '({0}, {1})' })
  }
  files['plugin.json'].displayName = manifest.libraryDisplayName += '（部分实现）'
  files['plugin.json'].description = info.description = '离线解析 IPv4、TCP、ICMP、以太网及 ARP 报头。发包、抓包和网卡操作仅提供接口。'
  files['erawsock.compile-protocol.json'] = protocol
}
