export const createProjectTool = {
  name: 'create_project',
  description: '在默认或已授权的项目父目录（path 为可选绝对路径）新建并打开 Windows 项目，不覆盖已有文件。name 为项目名称，type 为 windows-app（Win32 窗口）、console（控制台）或 dll（动态库）。',
  inputSchema: {
    type: 'object',
    properties: { path: { type: 'string' }, name: { type: 'string' }, type: { type: 'string', enum: ['windows-app', 'console', 'dll'] } },
    required: ['name', 'type'],
    additionalProperties: false,
  },
  approval: '允许在指定项目目录新建并打开项目？',
}

export function agentProjectInfo(args: Record<string, unknown>) {
  const { name, type } = args
  if (typeof name !== 'string' || !/^[\p{L}\p{N}_-][\p{L}\p{N}_ -]{0,63}$/u.test(name) ||
      name !== name.trim() || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name)) {
    throw new Error('请使用 1 至 64 个字母、汉字、数字、空格、下划线或短横线作为项目名。')
  }
  if (type !== 'windows-app' && type !== 'console' && type !== 'dll') throw new Error('不支持的项目类型')
  return { name, type, platform: 'windows', uiProvider: type === 'windows-app' ? 'ycide.krnln.win32' : undefined }
}
