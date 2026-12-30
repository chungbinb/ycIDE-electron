// 编译器后端选择与调度（设计稿 §6.5）。编译器是普通插件，可卸载、可替换：
//   - 插件在清单 contributes.compilers 里声明编译器；
//   - 内置 Zig 编译器（ycide.compiler-zig）的实现在主进程里（compiler.ts + 编译工作线程）；
//   - 第三方编译器插件用命令实现：commands.build / run / stop / isRunning / continueDebug，
//     build 以 CompileRequest 调用、返回 CompileResult，输出经 ycide.output.append 写到编译输出面板。
// 选择顺序：项目文件（.epp）里的 Compiler= → 设置里的默认编译器 → 按目标选择。

import type { DebugCommand } from '../../shared/debugCommand'
import { validateBuildTarget } from '../../shared/buildTargets'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PluginManifest } from '../../shared/plugin/manifest'
import { collectCompilers, type CompilerEntry } from '../../shared/plugin/compilerContributions'

export { collectCompilers, type CompilerEntry }
import type { CompileResult } from './types'

export interface CompileRequest {
  target?: import('../../shared/buildTargets').BuildTarget
  projectDir: string
  editorFiles?: Record<string, string>
  arch?: string
  mode: 'compile' | 'run'
  debug: boolean
  breakpoints?: Record<string, number[]>
  previewWindow?: string
}

/** 编译器后端：内置编译器直接实现，插件编译器由命令适配而来 */
export interface CompilerBackend {
  id: string
  displayName: string
  build(request: CompileRequest): Promise<CompileResult>
  /** 启动编译产物；返回是否启动成功 */
  run(outputFile: string, projectDir: string): Promise<boolean>
  stop(): Promise<boolean>
  isRunning(): Promise<boolean>
  continueDebug(command?: DebugCommand): Promise<boolean>
}

export type BuiltinCompilerFactory = (entry: CompilerEntry) => CompilerBackend

export interface CompilerServiceDeps {
  validateWindowUi?(projectDir: string, targetPlatform: string, compilerId: string): string | null
  /** 已启用插件的清单（按依赖拓扑序） */
  getManifests(): PluginManifest[]
  /** 内置编译器的实现，键为编译器 ID */
  builtinBackends: Record<string, BuiltinCompilerFactory>
  /** 执行插件命令 */
  executeCommand(command: string, args: unknown[]): Promise<unknown>
  /** 设置里的默认编译器 ID，空表示自动 */
  getDefaultCompilerId(): string
  /** 已加载支持库在目标平台上的实现语言 */
  getLibraryImplementationLanguages(targetPlatform: string): Array<{ library: string; languages: string[] }>
}

export const NATIVE_COMPILER_ID = 'ycide.native'
export const ZIG_COMPILER_ID = 'ycide.zig'
export const DEFAULT_COMPILER_ID = NATIVE_COMPILER_ID

/** 读取项目文件（.epp）里「键=值」行的值，没有则返回空字符串 */
export function readProjectValue(projectDir: string, key: string): string {
  try {
    const epp = readdirSync(projectDir).find(name => name.toLowerCase().endsWith('.epp'))
    if (!epp) return ''
    const content = readFileSync(join(projectDir, epp), 'utf-8')
    const line = content.split(/\r?\n/).map(l => l.trim()).find(l => l.startsWith(`${key}=`))
    return line ? line.slice(key.length + 1).trim() : ''
  } catch {
    return ''
  }
}

/** 项目文件里指定的编译器（Compiler= 行） */
export function readProjectCompilerId(projectDir: string): string {
  return readProjectValue(projectDir, 'Compiler')
}

function compileError(text: string): CompileResult & { error: string } {
  return { success: false, outputFile: '', errorCount: 1, warningCount: 0, elapsedMs: 0, error: text }
}

export class CompilerService {
  /** 最近一次运行所用的后端：停止、继续调试都发给它 */
  private lastRunBackend: CompilerBackend | null = null

  constructor(private readonly deps: CompilerServiceDeps) {}

  listCompilers(): CompilerEntry[] {
    return collectCompilers(this.deps.getManifests())
  }

  /** 项目指定和用户设置优先。自动选择按原生后端目前支持的目标范围决定。 */
  pickCompiler(projectDir?: string, arch?: string): CompilerEntry | null {
    const compilers = this.listCompilers()
    if (compilers.length === 0) return null
    for (const id of [projectDir ? readProjectCompilerId(projectDir) : '', this.deps.getDefaultCompilerId()]) {
      const hit = id && compilers.find(c => c.id === id)
      if (hit) return hit
    }

    const platform = projectDir ? readProjectValue(projectDir, 'Platform').toLowerCase() : ''
    // 在 Windows x86/x64 上，普通编译与指定类型编译使用同一后端。
    // 原生插件缺失时不自动切换到外部工具链。
    if (projectDir && /^(?:(?:windows|win32)(?:-x(?:64|86))?|x(?:64|86))?$/.test(platform) &&
        (!arch || /^x(?:86|64)$/i.test(arch))) {
      return compilers.find(c => c.id === NATIVE_COMPILER_ID) ?? null
    }
    const preferred = projectDir ? ZIG_COMPILER_ID : DEFAULT_COMPILER_ID
    return compilers.find(compiler => compiler.id === preferred)
      ?? compilers.find(compiler => compiler.id !== NATIVE_COMPILER_ID)
      ?? null
  }

  private createBackend(entry: CompilerEntry): CompilerBackend | null {
    const builtin = this.deps.builtinBackends[entry.id]
    if (builtin && entry.builtin) return builtin(entry)
    const commands = entry.commands
    if (!commands?.build) return null
    const exec = this.deps.executeCommand
    const call = async (command: string | undefined, args: unknown[], fallback: boolean): Promise<boolean> =>
      command ? !!(await exec(command, args)) : fallback
    return {
      id: entry.id,
      displayName: entry.displayName,
      build: async request => (await exec(commands.build, [request])) as CompileResult,
      run: outputFile => call(commands.run, [outputFile], false),
      stop: () => call(commands.stop, [], false),
      isRunning: () => call(commands.isRunning, [], false),
      continueDebug: () => call(commands.continueDebug, [], false),
    }
  }

  /** 编译器能否处理已加载支持库的实现语言；不能时返回错误说明 */
  checkLibraryImplementations(entry: CompilerEntry, targetPlatform: string): string | null {
    const accepted = entry.acceptsImplementations
    if (!accepted || accepted.length === 0) return null
    const problems = this.deps.getLibraryImplementationLanguages(targetPlatform)
      .map(lib => ({ lib: lib.library, bad: lib.languages.filter(l => !accepted.includes(l)) }))
      .filter(item => item.bad.length > 0)
    if (problems.length === 0) return null
    return `编译器「${entry.displayName}」不能编译以下支持库的实现：${problems.map(p => `${p.lib}（${p.bad.join('、')}）`).join('，')}。请换用其他编译器或卸载这些支持库。`
  }

  async compile(request: CompileRequest, targetPlatform: string): Promise<CompileResult & { error?: string }> {
    const requested = readProjectCompilerId(request.projectDir) || this.deps.getDefaultCompilerId()
    const euiStatic = requested === 'ycide.eui-msvc' && request.target?.staticLink &&
      (request.target.outputType === 'Project' || request.target.outputType === 'WindowsApp')
    const sourceStatic = euiStatic || (request.target?.outputType === 'Project' && requested === ZIG_COMPILER_ID)
    if (request.target !== undefined) {
      if (request.mode !== 'compile') return compileError('指定类型仅用于编译')
      const error = validateBuildTarget(request.target, targetPlatform, request.arch)
      if (error) return compileError(error)
      if (requested && requested !== NATIVE_COMPILER_ID && !sourceStatic) {
        if (request.target.outputType === 'Project') return compileError('当前编译器不支持单文件静态编译，请切换为自动或自研原生编译器。')
        return compileError('指定类型编译需要自研原生编译器，请在工程和设置中选择自研原生编译器或自动。')
      }
    }
    const entry = request.target
      ? this.listCompilers().find(c => c.id === (sourceStatic ? requested : NATIVE_COMPILER_ID))
      : this.pickCompiler(request.projectDir, request.arch)
    if (sourceStatic && !entry) return compileError('请启用工程指定的编译器插件后再静态编译。')
    if (request.target && !entry) return compileError('指定类型编译需要启用自研原生编译器插件。')
    if (requested === NATIVE_COMPILER_ID && entry?.id !== requested) {
      return compileError('自研原生编译器当前不可用，请启用插件或更改项目的编译器设置。')
    }
    if (!entry) return compileError('没有可用的编译器，请在插件管理中启用与目标平台匹配的编译器。Windows x86/x64 自动选择需要自研原生编译器。')
    const windowError = this.deps.validateWindowUi?.(request.projectDir, targetPlatform, entry.id)
    if (windowError) return compileError(windowError)
    const backend = this.createBackend(entry)
    if (!backend) return compileError(`编译器「${entry.displayName}」没有提供编译实现（缺少 commands.build）。`)
    const incompatible = this.checkLibraryImplementations(entry, targetPlatform)
    if (incompatible) return compileError(incompatible)
    return backend.build(request)
  }

  /** 编译并运行；返回编译结果，成功时同时启动产物 */
  async compileAndRun(request: CompileRequest, targetPlatform: string): Promise<CompileResult & { error?: string }> {
    const entry = this.pickCompiler(request.projectDir, request.arch)
    const result = await this.compile(request, targetPlatform)
    if (!result.success || !result.outputFile || !entry) return result
    const backend = this.createBackend(entry)!
    if (!await backend.run(result.outputFile, request.projectDir)) {
      return { ...result, success: false, errorCount: result.errorCount + 1, error: '程序编译成功，但启动失败。请查看运行输出。' }
    }
    this.lastRunBackend = backend
    return result
  }

  async stop(): Promise<boolean> {
    return this.lastRunBackend ? this.lastRunBackend.stop() : false
  }

  async isRunning(): Promise<boolean> {
    return this.lastRunBackend ? this.lastRunBackend.isRunning() : false
  }

  async continueDebug(command?: DebugCommand): Promise<boolean> {
    return this.lastRunBackend ? this.lastRunBackend.continueDebug(command) : false
  }
}

/** 支持库实现文件扩展名 → 语言（ycmd 清单没写 language 时使用） */
export function languageOfImplementation(entry: string, declared?: string): string {
  if (declared && declared.trim()) return declared.trim().toLowerCase()
  const lower = entry.toLowerCase()
  if (lower.endsWith('.mm')) return 'objcpp'
  if (lower.endsWith('.c')) return 'c'
  if (lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.cxx')) return 'cpp'
  return lower.slice(lower.lastIndexOf('.') + 1)
}
