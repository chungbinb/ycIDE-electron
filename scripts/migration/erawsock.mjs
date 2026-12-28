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
  const constructors = {
    2: ['fillIP', '离线构造无选项的 IPv4 首部。请填写源、目的 IP 地址。地址或字段无效、含选项时，IP 首部校验和为 -1。'],
    3: ['fillTCP', '补齐 TCP 首部长度。缺少伪首部和载荷时无法计算完整校验和，本命令保留原校验和及窗口大小。'],
    4: ['fillICMP', '按无载荷回送报文计算校验和。类型 0 为应答，8 为请求。类型或字段不支持时，校验和为 -1。'],
    13: ['fillEthernet', '规范化以太网源地址及目的地址，补齐帧类型。任一地址缺失或格式错误时保留原字段。'],
    14: ['fillARP', '补齐 ARP 头默认字段并规范化已填写的地址。地址为空时保留空值，格式错误时保留原字段。'],
  }
  const protocol = { version: '1.0', controlMethodBindings: [] }
  const pending = []
  for (const c of manifest.commands) {
    const method = methods[c.commandIndex]
    const fill = constructors[c.commandIndex]
    if (fill) {
      c.summary = fill[1]
      pending.push({ unit: c.ownerTypeName, member: c.displayName,
        memberEnglishName: c.commandId.split('.')[1], call: '{h}.' + fill[0] + '({0})' })
      continue
    }
    if (!method) { c.interfaceOnly = true; continue }
    c.params[1].isVariable = true
    c.summary += '只解析已有字节集，不访问网络。无效或不完整的报文会清空输出对象。'
    protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName,
      memberEnglishName: c.commandId.split('.')[1], call: '{h}.' + method + '({0}, {1})' })
    if (c.commandIndex === 9 || c.commandIndex === 19) protocol.controlMethodBindings.push(...pending.splice(0))
  }
  files['plugin.json'].displayName = manifest.libraryDisplayName += '（部分实现）'
  files['plugin.json'].description = info.description = '离线构造与解析 IPv4、TCP、ICMP、以太网及 ARP 报头。发包、抓包和网卡操作仅提供接口。'
  files['erawsock.compile-protocol.json'] = protocol
}
