/** 源码版本独立于 .epp、窗口布局和插件版本。位置从 1 开始，偏移量从 0 开始。 */
export type LanguageVersion = 2 | 3
export const LANGUAGE_CAPABILITIES = {
  2: { table: true, compile: true },
  3: { table: false, compile: false },
} as const

interface VersionPosition {
  line: number
  column: number
}

export interface VersionDiagnostic extends VersionPosition {
  code: 'version.syntax' | 'version.unknown' | 'version.position' | 'version.duplicate' | 'version.conflict' | 'version.unsupported'
  message: string
  related?: VersionPosition
}

interface VersionDeclaration extends VersionPosition {
  numberOffset: number
  number: string
}

export interface SourceVersion {
  version?: LanguageVersion
  declaration?: VersionDeclaration
  diagnostics: VersionDiagnostic[]
}

export function isVersionLine(line: string): boolean {
  return /^\s*\.版本(?![\p{L}_])/u.test(line)
}

export function parseSourceVersion(source: string): SourceVersion {
  if (!source.includes('.版本')) return { version: 2, diagnostics: [] }
  const diagnostics: VersionDiagnostic[] = []
  let declaration: VersionDeclaration | undefined
  let version: LanguageVersion | undefined = 2
  let hasCode = false
  let line = 0
  let longTextQuote = ''
  for (const match of source.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    line++
    const bom = line === 1 && match[1].startsWith('\uFEFF') ? 1 : 0
    const raw = match[1].slice(bom)
    const text = raw.trimStart()
    if (longTextQuote) {
      if (text.includes(longTextQuote)) longTextQuote = ''
      continue
    }
    if (!text || text.startsWith("'")) continue
    if (!isVersionLine(text)) {
      hasCode = true
      // .ecs 的长文本可能包含完整的源码行。
      const quoted = /^\.长文本常量\s+[^,，]+[,，]\s*(["“])(.*)$/.exec(text)
      if (quoted) {
        const close = quoted[1] === '"' ? '"' : '”'
        if (!quoted[2].includes(close)) longTextQuote = close
      }
      continue
    }
    const column = raw.length - text.length + 1
    const position = { line, column }
    const header = /^(\.版本\s+)(\d+)\s*(?:'.*)?$/.exec(text)
    const number = header?.[2] ?? ''
    if (declaration) {
      const conflict = number && declaration.number && number !== declaration.number
      const related = { line: declaration.line, column: declaration.column }
      diagnostics.push({
        ...position, related, code: conflict ? 'version.conflict' : 'version.duplicate',
        message: (conflict ? '版本声明冲突' : '重复的版本声明') + '，首次声明在第 ' + related.line + ' 行第 ' + related.column + ' 列',
      })
      continue
    }
    declaration = { ...position, number, numberOffset: match.index! + bom + column - 1 + (header?.[1].length ?? 0) }
    version = number === '2' ? 2 : number === '3' ? 3 : undefined
    if (hasCode) {
      diagnostics.push({ ...position, code: 'version.position', message: '版本声明必须位于文件开头，只能在空行或注释之后' })
    } else if (!header) {
      diagnostics.push({ ...position, code: 'version.syntax', message: '版本声明格式错误，需要「.版本 2」或「.版本 3」' })
    } else if (!version) {
      diagnostics.push({ ...position, code: 'version.unknown', message: '未知语言版本「' + number + '」' })
    }
  }
  if (!diagnostics.length && version && !LANGUAGE_CAPABILITIES[version].compile && declaration) {
    const { line, column } = declaration
    diagnostics.push({ line, column, code: 'version.unsupported', message: '当前编译器暂不支持语言版本 ' + version })
  }
  return { version, declaration, diagnostics }
}

export function canEditAsTable(text: string): boolean {
  const { version, diagnostics } = parseSourceVersion(text)
  return !!version && LANGUAGE_CAPABILITIES[version].table && !diagnostics.length
}

export function formatVersionDiagnostic(file: string, problem: VersionDiagnostic): string {
  return file + ':' + problem.line + ':' + problem.column + '：' + problem.message
}
