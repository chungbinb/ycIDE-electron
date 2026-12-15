import { resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { formatVersionDiagnostic, parseSourceVersion } from '../../shared/languageVersion'

interface ProjectSources {
  projectDir: string
  files: ReadonlyArray<{ fileName: string }>
}

/** 编辑器和清单的分隔符、大小写可能不同。只按项目内的完整路径匹配。 */
export function matchEditorFiles(project: ProjectSources, buffers?: ReadonlyMap<string, string>): Map<string, string> {
  const files = new Map<string, string>()
  if (!buffers?.size) return files
  const key = (file: string): string => {
    const path = resolve(project.projectDir, file.replace(/\\/g, '/'))
    return process.platform === 'win32' ? path.toLowerCase() : path
  }
  const byPath = new Map(Array.from(buffers, ([file, text]) => [key(file), text]))
  for (const { fileName } of project.files) {
    const text = byPath.get(key(fileName))
    if (text !== undefined) files.set(fileName, text)
  }
  return files
}

/** 旧转译路径分多遍扫描。对同一份源码快照做版本检查、符号收集与发射。 */
export function snapshotProjectSources(project: ProjectSources, buffers?: ReadonlyMap<string, string>): Map<string, string> {
  const files = matchEditorFiles(project, buffers)
  for (const { fileName } of project.files) {
    if (!/\.(eyc|ecc|egv|ecs|edt|ell|erc)$/i.test(fileName)) continue
    const path = resolve(project.projectDir, fileName)
    if (!files.has(fileName) && !existsSync(path)) continue
    const text = files.get(fileName) ?? readFileSync(path, 'utf8')
    const problem = parseSourceVersion(text).diagnostics[0]
    if (problem) throw new Error(formatVersionDiagnostic(fileName, problem))
    files.set(fileName, text)
  }
  return files
}
