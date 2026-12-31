import { existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { readWindowUiProject } from '../../shared/plugin/windowUiProviders'

// 项目文件条目
interface ProjectFileEntry {
  type: string
  fileName: string
  flag: number
}

// 项目信息
export interface ProjectInfo {
  moduleTest?:string
  moduleOptions?: import('../../shared/modules').ModuleProjectOptions
  modules?: string[]
  moduleResources?: Map<string,Buffer>
  uiProvider?: string
  uiProviderApiVersion?: number
  uiProviderPluginVersion?: string
  projectName: string
  outputType: string
  startFromEntry?: boolean
  legacyReferenceTemps?: boolean
  legacyByteText?: boolean
  platform: string
  files: ProjectFileEntry[]
  projectDir: string
}

// 解析 .epp 项目文件
export function parseEppFile(eppPath: string): ProjectInfo | null {
  if (!existsSync(eppPath)) return null
  const content = readFileSync(eppPath, 'utf-8')
  const lines = content.split('\n').map(l => l.trim())
  const info: Record<string, string> = {}
  const files: ProjectFileEntry[] = []
  for (const line of lines) {
    if (line.startsWith('#') || line === '') continue
    if (line.startsWith('File=')) {
      const parts = line.substring(5).split('|')
      if (parts.length >= 2) {
        files.push({
          type: parts[0],
          fileName: parts[1],
          flag: parts[2] ? parseInt(parts[2], 10) : 0
        })
      }
    } else {
      const eqIdx = line.indexOf('=')
      if (eqIdx > 0) {
        info[line.substring(0, eqIdx)] = line.substring(eqIdx + 1)
      }
    }
  }
  return {
    moduleTest: info.ModuleTest,
    moduleOptions: info.ModuleOptions ? JSON.parse(info.ModuleOptions) : undefined,
    modules: lines.filter(line => line.startsWith('Module=')).map(line => line.slice(7).trim()),
    projectName: info['ProjectName'] || '',
    outputType: info['OutputType'] || 'WindowsApp',
    startFromEntry:info['StartFromEntry']==='1',
    legacyReferenceTemps: info['LegacyReferenceTemps']==='1',
    legacyByteText: info['LegacyTextCodePage']==='936',
    platform: info['Platform'] || 'x64',
    ...readWindowUiProject(content),
    files,
    projectDir: dirname(eppPath)
  }
}
