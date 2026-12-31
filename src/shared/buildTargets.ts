// A one-shot build choice. Never persisted in the project settings.
export const windowsOutputs = [
  { type: 'WindowsApp', label: '窗口程序', folder: 'window' },
  { type: 'Console', label: '控制台程序', folder: 'console' },
  { type: 'DynamicLibrary', label: '动态链接库', folder: 'dll' },
  { type: 'Module', label: 'yc 模块（按工程配置）', folder: 'module' },
] as const

export type BuildOutput = typeof windowsOutputs[number]['type']
export interface ResolvedBuildTarget {
  packageModule?: boolean
  moduleFormat?: 'yec' | 'ycm'
  outputType: BuildOutput
  staticLink: boolean
}

// Resolve against the .epp snapshot read by the compiler, never the active editor tab.
export type BuildTarget = ResolvedBuildTarget | { outputType: 'Project'; staticLink: true }

export function resolveBuildTarget(target: BuildTarget, projectType: string): ResolvedBuildTarget {
  if (target.outputType !== 'Project') return target
  const outputType = projectType === 'WindowsConsole' ? 'Console' : projectType
  if (!isBuildOutput(outputType)) throw Error('工程类型不支持静态编译：' + projectType)
  return { outputType, staticLink: true }
}

export function isBuildOutput(value: unknown): value is BuildOutput {
  return windowsOutputs.some(item => item.type === value)
}

export function validateBuildTarget(target: BuildTarget, platform: string, arch?: string) {
  if (!target || typeof target.staticLink !== 'boolean' ||
      !(isBuildOutput(target.outputType) || (target.outputType === 'Project' && target.staticLink))) return '无效的指定编译类型'
  if (target.outputType !== 'Project' && target.packageModule && (target.outputType !== 'Module' || target.staticLink)) return '请使用普通模块编译生成分发包'
  if (target.outputType !== 'Project' && target.moduleFormat !== undefined &&
      (target.outputType !== 'Module' || !['yec','ycm'].includes(target.moduleFormat))) return '无效的模块格式'
  if (!/^(?:(?:windows|win32)(?:-x(?:64|86))?|x(?:64|86))?$/i.test(platform) ||
      (arch && !/^x(?:64|86)$/i.test(arch))) return (target.outputType === 'Project' ? '静态编译' : '指定类型编译') + '需要先在工具栏选择 Windows 平台和 x86 或 x64 架构'
  return null
}

export function buildTargetFolder(target: ResolvedBuildTarget) {
  const output = windowsOutputs.find(item => item.type === target.outputType)!
  return (target.staticLink ? 'static-' : '') + output.folder
}
