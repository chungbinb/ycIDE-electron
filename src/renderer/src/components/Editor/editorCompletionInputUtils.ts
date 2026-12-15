import { MEMBER_DELIMITERS } from './editorCoreUtils'

export function isCursorInsideQuotedText(value: string, cursorPos: number): boolean {
  let inAsciiQuote = false
  let inCnQuote = false
  for (let i = 0; i < cursorPos; i++) {
    const ch = value[i]
    if (inAsciiQuote) {
      if (ch === '"' && value[i - 1] !== '\\') inAsciiQuote = false
      continue
    }
    if (inCnQuote) {
      if (ch === '”') inCnQuote = false
      continue
    }
    if (ch === '"') inAsciiQuote = true
    else if (ch === '“') inCnQuote = true
  }
  return inAsciiQuote || inCnQuote
}

export function resolveCompletionWordContext(value: string, cursorPos: number): {
  wordStart: number
  word: string
  hashMode: boolean
  isMemberAccess: boolean
} {
  let wordStart = cursorPos
  while (wordStart > 0 && /[\u4e00-\u9fa5\u3400-\u4dbf\uac00-\ud7a3\u3040-\u30ffA-Za-z0-9_]/.test(value[wordStart - 1])) wordStart--
  // #集合.常量作为一个词提交，成员名和集合名都可用于过滤。
  if (wordStart > 0 && MEMBER_DELIMITERS.has(value[wordStart - 1])) {
    const owner = /#([\p{L}\d_]+)$/u.exec(value.slice(0, wordStart - 1))
    if (owner) wordStart = owner.index + 1
  }
  const word = value.slice(wordStart, cursorPos).replace(/[．。]/g, '.')
  const hashMode = wordStart > 0 && value[wordStart - 1] === '#'
  const isMemberAccess = wordStart > 0 && MEMBER_DELIMITERS.has(value[wordStart - 1])
  return {
    wordStart,
    word,
    hashMode,
    isMemberAccess,
  }
}
