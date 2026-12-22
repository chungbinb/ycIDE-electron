/** 语句和表达式共用。字符串中的括号和分隔符都属于原文。 */
export function parseSimpleCall(line: string, preserveTrailingArgument = false): { name: string; args: string[] } | null {
  const text = line.trim()
  // Parentheses inside an indexed receiver belong to its index expression.
  let open=-1, brackets=0
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(ch==='[')brackets++
    else if(ch===']')brackets--
    else if(!brackets&&(ch==='('||ch==='（')){open=i;break}
  }
  if (open < 0) return { name: text, args: [] }
  const name = text.slice(0, open).trim()
  if (!name) return null

  const args: string[] = []
  let start = open + 1
  let depth = 1
  let braces = 0
  let quote = ''
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '“') quote = ch === '"' ? '"' : '”'
    else if (ch === '{') braces++
    else if (ch === '}') {
      if (--braces < 0) return null
    } else if (ch === '(' || ch === '（') depth++
    else if (ch === ')' || ch === '）') {
      if (--depth !== 0) continue
      if (braces || i !== text.length - 1) return null
      const last = text.slice(start, i).trim()
      if (last || (preserveTrailingArgument && args.length)) args.push(last)
      return { name, args }
    } else if ((ch === ',' || ch === '，') && depth === 1 && !braces) {
      args.push(text.slice(start, i).trim())
      start = i + 1
    }
  }
  return null
}
