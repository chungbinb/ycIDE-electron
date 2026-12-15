export function configurePop3(files) {
  const info = files['pop3.library.json']
  const types = { 邮件信息: 'ycpop::Mail', 附件信息: 'ycpop::Attachment' }
  for (const t of info.dataTypes) if (types[t.name]) t.nativeType = types[t.name]
  const commands = files['pop3.commands.ycmd.json'].commands
  const protocol = { version: '1.0', controlMethodBindings: [], commandBindings: [] }
  const calls = {
    ConnectPop3Server: 'ycpop::connectMail({0}, {1|110}, {2}, {3}, {4|30000}, {5|3})',
    DisConnectPop3Server: 'ycpop::disconnect()',
    GetMailInfo: 'ycpop::stat({0}, {1})',
    GetMailSize: 'ycpop::sizes({0|-1}, {1}, {2|-1})',
    ReceiveMail: 'ycpop::fetch({0}, -1)',
    GetMailErrorMsg: 'YC_TEXT(ycpop::error())',
    DeleteMail: 'ycpop::mark({0})',
    ResetMail: 'ycpop::reset()',
    GetMailNo: 'ycpop::ids({0|-1}, {1}, yc_ary_from_text)',
    GetMailTop: 'ycpop::top({0}, {1})',
    SetMailRecvCallBack: 'ycpop::setCallback({0})',
    SetProxyServer: 'ycpop::proxy({0|0}, {1}, {2}, {3}, {4})',
  }
  for (const c of commands) {
    if (c.isHidden) continue
    const method = c.commandId.split('.')[1]
    if (!c.ownerTypeName) {
      if (!calls[method]) throw Error('未配置邮件命令 ' + c.displayName)
      protocol.commandBindings.push({ command: c.displayName, nativeCall: calls[method] })
      continue
    }
    const call = '{h}.' + method + '()'
    const wrap = c.returnType === '文本型' ? 'YC_TEXT' : c.returnType === '日期时间型' ? 'YC_DATE' : ''
    protocol.controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: method, call: wrap ? wrap + '(' + call + ')' : call })
  }
  if (protocol.commandBindings.length !== 12 || protocol.controlMethodBindings.length !== 17) throw Error('邮件接收库命令数量与帮助不符')
  files['pop3.compile-protocol.json'] = protocol
}
