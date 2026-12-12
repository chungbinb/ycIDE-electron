import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseEppFile, type CompileMessage, type CompileOptions, type CompileResult } from '../../compiler'
import { lowerSources } from './frontend'
import { writePeImage } from './pe'
import { encodeX64 } from './x64'
import { readNativeWindow } from './windowModel'
import { LEGACY_WINDOW_UI_PROVIDER } from '../../../shared/plugin/windowUiProviders'

export function buildNativeProject(
  options: CompileOptions,
  editorFiles?: Map<string, string>,
  emit?: (message: CompileMessage) => void,
): CompileResult & { error?: string } {
  const started = Date.now()
  try {
    if (options.debug || Object.values(options.breakpoints ?? {}).some(points => points.length)) {
      throw new Error('自研原生编译器暂不支持断点和源码调试')
    }
    if (options.previewWindow) throw new Error('自研原生编译器暂不支持窗口预览')

    const projectFile = readdirSync(options.projectDir).find(name => name.toLowerCase().endsWith('.epp'))
    const project = projectFile && parseEppFile(join(options.projectDir, projectFile))
    if (!projectFile || !project) throw new Error('项目目录中找不到可读取的 .epp 文件')
    const isWindow = project.outputType === 'WindowsApp'
    if (!isWindow && !['WindowsConsole', 'Console'].includes(project.outputType)) {
      throw new Error('自研原生编译器当前仅支持 Windows x64 控制台和 Win32 窗口工程')
    }
    if (isWindow && project.uiProvider !== LEGACY_WINDOW_UI_PROVIDER) {
      throw new Error('自研原生窗口后端当前仅支持 Win32 窗口提供者')
    }

    const platform = project.platform.toLowerCase()
    const legacyArch = ['x86', 'x64', 'arm64'].includes(platform) ? platform : undefined
    const target = options.mode === 'run' ? process.platform : legacyArch ? 'windows' : platform
    const arch = options.mode === 'run' ? process.arch : (options.arch?.toLowerCase() || legacyArch || 'x64')
    if (!['win32', 'windows'].includes(target) || arch !== 'x64') {
      throw new Error('自研原生编译器当前仅支持 Windows x64 目标')
    }

    emit?.({ type: 'info', text: '正在使用 ycIDE 自研原生编译器构建 Windows x64 程序…' })
    function readProjectFile(fileName: string): string {
      const sourcePath = resolve(options.projectDir, fileName)
      const localPath = relative(options.projectDir, sourcePath)
      if (localPath === '..' || localPath.startsWith('..' + sep) || isAbsolute(localPath)) {
        throw new Error(`源码文件必须位于工程目录内：${fileName}`)
      }
      return editorFiles?.get(fileName) ?? readFileSync(sourcePath, 'utf8')
    }
    const sources: Array<[string, string]> = []
    const forms: string[] = []
    for (const { type, fileName } of project.files) {
      if (type === 'EYC' && /\.eyc$/i.test(fileName)) sources.push([fileName, readProjectFile(fileName)])
      else if (isWindow && type === 'EFW') forms.push(fileName)
      else throw new Error(`自研原生编译器暂不支持工程文件「${fileName}」（${type}）`)
    }
    if (isWindow && forms.length !== 1) throw new Error('自研原生窗口后端需要恰好一个 .efw 窗口文件')
    const window = isWindow ? readNativeWindow(forms[0], readProjectFile(forms[0])) : undefined
    const image = writePeImage(encodeX64({ ...lowerSources(sources, !isWindow, window), window }))
    const directory = join(options.projectDir, 'build', 'native', 'windows-x64')
    mkdirSync(directory, { recursive: true })
    const outputFile = join(directory, projectFile.slice(0, -extname(projectFile).length) + '.exe')
    const temporaryFile = join(directory, `.${randomUUID()}.tmp`)
    try {
      writeFileSync(temporaryFile, image, { flag: 'wx' })
      renameSync(temporaryFile, outputFile)
    } finally {
      rmSync(temporaryFile, { force: true })
    }
    emit?.({ type: 'success', text: `原生编译成功：${outputFile}` })
    return { success: true, outputFile, errorCount: 0, warningCount: 0, elapsedMs: Date.now() - started }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { success: false, outputFile: '', errorCount: 1, warningCount: 0, elapsedMs: Date.now() - started, error: message }
  }
}
