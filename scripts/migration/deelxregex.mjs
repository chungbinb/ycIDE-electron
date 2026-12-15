// 2.3#0 导出的公开方法。W 与普通方法在引擎内统一使用 UTF-16。
export function configureDeelx(files) {
  const types = files['deelxregex.library.json'].dataTypes
  types.find(t => t.name === '正则表达式DEELX').nativeType = 'ycdeelx::Regex'
  types.find(t => t.name === '搜索结果DEELX').nativeType = 'ycdeelx::Result'
  const input = 'ycdeelx::Input({0|nullptr})'
  const calls = {
    Create: '{h}.Create(' + input + ', {1|0}, {2|false})',
    Match: '{h}.Match(' + input + ', {1|-1})',
    Search: '{h}.Match(' + input + ', {1|-1})',
    SearchAll: '{h}.SearchAll(' + input + ', {1|-1})',
    MatchExact: '{h}.MatchExact(' + input + ')',
    Test: '!{h}.MatchExact(' + input + ').IsEmpty()',
    Split: '{h}.Split(' + input + ', {1|0})',
    GetAllMatchText: '{h}.GetAllMatchText(' + input + ', {1|0})',
    GetSubExpCount: '{h}.MaxGroupNumber()',
    GetSubMatchText: '{h}.GetSubMatchText(ycdeelx::group({0}))',
    GetResultText: '{h}.GetResultText({0|0}, {1|0})',
    Replace: '{h}.Replace(' + input + ', ycdeelx::Input({1|nullptr}), {2|-1}, {3|-1})',
  }
  const bindings = []
  for (const c of files['deelxregex.commands.ycmd.json'].commands) {
    if (c.isHidden) continue
    const method = c.commandId.split('.')[1].replace(/_\d+$/, '')
    const name = method.replace(/W$/, '')
    const args = c.params.map((_, i) => '{' + i + '}')
    let call = calls[name] || '{h}.' + name + '(' + args.join(', ') + ')'
    if (c.returnType.startsWith('字节集')) call = 'ycdeelx::encode(' + call + ')'
    if (c.returnType === '文本型') call = 'YC_TEXT(' + call + ')'
    if (c.returnType === '文本型数组') call = 'yc_ary_from_text(' + call + ')'
    if (c.returnType === '字节集数组') call = 'yc_ary_from_bin(' + call + ')'
    bindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: method, call })
  }
  if (bindings.length !== 36) throw Error('Deelx 公开方法数量与 2.3#0 版不符')
  files['deelxregex.compile-protocol.json'] = { version: '1.0', controlMethodBindings: bindings }
}
