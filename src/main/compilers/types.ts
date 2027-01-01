// 编译消息类型
export interface CompileMessage {
  type: 'info' | 'warning' | 'error' | 'success'
  text: string
}

// 编译选项
export interface CompileOptions {
  target?: import('../../shared/buildTargets').BuildTarget
  modulesEnabled?: boolean
  projectDir: string
  backend?: 'native'
  debug?: boolean
  arch?: string                    // 目标架构（优先于 .epp 中的 platform）
  mode?: 'compile' | 'run'         // compile: 按 .epp 目标平台；run: 按宿主平台
  breakpoints?: Record<string, number[]>
  // 窗口预览：以该 .efw（文件名或窗体名）为启动窗口、跳过所有源代码(.eyc等)转译，
  // 只编译出纯 UI 窗口（事件走 WEAK 空实现），用于「预览」——不编译对应源代码。
  previewWindow?: string
}

export interface CompileDiagnostic {
  code: string
  message: string
  file?: string
  line?: number
  column?: number
  related?: { line: number; column: number }
}

// 编译结果
export interface CompileResult {
  success: boolean
  outputFiles?: string[]
  outputFile: string
  errorCount: number
  warningCount: number
  elapsedMs: number
  diagnostics?: CompileDiagnostic[]
  /** 自研单文件编译实际合入的支持库 ID，不依赖异步日志的到达次序。 */
  staticLibraries?: string[]
}
