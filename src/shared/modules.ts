export interface ModuleSymbol {
  name: string
  category: string
  description: string
  ownerTypeName: string
  returnType: string
  params: {name: string; type: string; description: string; optional: boolean; isVariable: boolean; isArray: boolean}[]
  members?: { name: string; type: string; description: string }[]
  resourceSize?: number
  resourceType?: '图片' | '声音'
  callable: boolean
  sourceAvailable?: boolean
  publicSource?: string
}
export interface ModuleInfo {
  formatVersion?: number
  architectures?: ('x86' | 'x64')[]
  language?: 2 | 3
  metadata?: { name: string; author: string; version: string; description: string }
  path: string
  name: string
  dependencies: string[]
  symbols: ModuleSymbol[]
  error?: string
}
export type ModuleAction = 'list' | 'add' | 'remove' | 'replace'
export interface ModuleState { enabled: boolean; modules: ModuleInfo[] }

export interface ModuleProjectOptions {
  language: 2 | 3
  format: 'yec' | 'ycm' | 'both'
  version: string
  author: string
  description: string
}
export const defaultModuleOptions: ModuleProjectOptions = {
  language: 2, format: 'yec', version: '1.0.0', author: '', description: '',
}

export function moduleTemplate(language: 2 | 3 = 2) {
  return ['.版本 ' + language, '.程序集 程序集1', '', '.子程序 求和, 整数型, 公开, 返回两个整数的和',
    '.参数 数值1, 整数型', '.参数 数值2, 整数型', '', '返回 (数值1 + 数值2)', ''].join('\n')
}

export function moduleTestTemplate(language: 2|3) {
  return ['.版本 '+language,'.程序集 模块测试','','.子程序 _启动子程序, 整数型',
    '标准输出 (, 求和 (19, 23))','返回 (0)',''].join('\n')
}
