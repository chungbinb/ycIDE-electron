import type { CompileDiagnostic } from '../types'

export class NativeDiagnosticError extends Error {
  readonly diagnostic: CompileDiagnostic

  constructor(diagnostic: CompileDiagnostic) {
    const { file, line, column, message } = diagnostic
    const at = [file, line, column].filter(value => value !== undefined).join(':')
    super(at ? at + '：' + message : message)
    this.diagnostic = diagnostic
  }
}

export function fail(location: string, message: string, code = 'source.invalid'): never {
  const index = location.lastIndexOf(':')
  const line = Number(location.slice(index + 1))
  const file = location.slice(0, index)
  throw new NativeDiagnosticError({ code, file, line, message })
}

/** 兼容既有「文件:行」文本，并为宿主补充原始源码列。 */
export function getDiagnostic(error: unknown, sources: ReadonlyMap<string, string>): CompileDiagnostic {
  if (error instanceof NativeDiagnosticError) {
    const diagnostic = error.diagnostic
    if (diagnostic.column || !diagnostic.file || !diagnostic.line) return diagnostic
    const line = sources.get(diagnostic.file)?.split(/\r\n?|\n/)[diagnostic.line - 1]?.replace(/^\uFEFF/, '')
    return { ...diagnostic, column: (line?.match(/^\s*/)?.[0].length ?? 0) + 1 }
  }
  return { code: 'build.failed', message: error instanceof Error ? error.message : String(error) }
}
