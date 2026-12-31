import { defaultModuleOptions } from './modules'
export const createProjectTool = {
  name: 'create_project',
  description: '在默认或已授权的项目父目录（path 为可选绝对路径）新建并打开 Windows 项目，不覆盖已有文件。name 为项目名称，type 为 windows-app（Win32 窗口）、console（控制台）、dll（动态库）或 module（yc 模块）。',
  inputSchema: {
    type: 'object',
    properties: { path: { type: 'string' }, name: { type: 'string' }, type: { type: 'string', enum: ['windows-app', 'console', 'dll', 'module'] }, language: { type: 'integer', enum: [2,3] }, format: {type:'string',enum:['yec','ycm','both']} },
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
  if (type !== 'windows-app' && type !== 'console' && type !== 'dll' && type !== 'module') throw new Error('不支持的项目类型')
  if (type === 'module') {
    const {language=2, format='yec'} = args
    if ((language!==2 && language!==3) || (format!=='ycm' && format!=='yec' && format!=='both')) throw Error('无效的语言版本或模块格式')
    return {name,type,platform:'windows',module:{...defaultModuleOptions,language,format} as typeof defaultModuleOptions}
  }
  return { name, type, platform: 'windows', uiProvider: type === 'windows-app' ? 'ycide.krnln.win32' : undefined }
}
