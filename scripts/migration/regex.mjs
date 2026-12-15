// 普通版位置从 1 开始，取文本要求调用方再次提供原文。
export function configureRegex(files) {
  const types = files['regex.library.json'].dataTypes
  types.find(t => t.name === '正则表达式').nativeType = 'ycregex::Regex'
  types.find(t => t.name === '搜索结果').nativeType = 'ycregex::Result'
  const calls = {
    Create: '{h}.Create({0}, {1|true})',
    Search: '{h}.Search({0}, {1|1}, {2|-1})',
    Replace: '{h}.Replace({0}, {1}, {2|1}, {3|-1}, {4|true}, {5|true})',
    GetMatchText: '{h}.GetMatchText({0}, ycregex::out({1|nullptr}))',
    GetSubMatchText: '{h}.GetSubMatchText({0}, {1}, ycregex::out({2|nullptr}))',
  }
  const bindings = []
  for (const c of files['regex.commands.ycmd.json'].commands) {
    if (c.isHidden) continue
    const method = c.commandId.split('.')[1].replace(/_\d+$/, '')
    const args = c.params.map((_, i) => '{' + i + '}')
    let call = calls[method] || '{h}.' + method + '(' + args.join(', ') + ')'
    if (c.returnType === '文本型') call = 'YC_TEXT(' + call + ')'
    bindings.push({ unit: c.ownerTypeName, member: c.displayName, memberEnglishName: method, call })
  }
  if (bindings.length !== 12) throw Error('普通正则库方法数量与备份不符')
  files['regex.compile-protocol.json'] = { version: '1.0', controlMethodBindings: bindings }
}
