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
}
export interface ModuleInfo {
  metadata?: { name: string; author: string; version: string; description: string }
  path: string
  name: string
  dependencies: string[]
  symbols: ModuleSymbol[]
  error?: string
}
export type ModuleAction = 'list' | 'add' | 'remove' | 'replace'
export interface ModuleState { enabled: boolean; modules: ModuleInfo[] }
