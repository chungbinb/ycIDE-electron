import { parseLines, splitCSV } from '../../components/Editor/eycBlocks'

export interface ProjectSubprogram {
  name: string
  projectInternal?: boolean
  assembly: string
  filePath: string
  line: number
  returnType: string
  description: string
  params: Array<{ name: string; type: string }>
}

export function projectSourcePath(projectDir: string, fileName: string): string {
  const separator = projectDir.includes('/') ? '/' : '\\'
  return projectDir.replace(/[\\/]+$/, '') + separator + fileName.replace(/[\\/]/g, separator)
}

export function sourcePathKey(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  return /^[a-z]:\/|^\/\//i.test(normalized) ? normalized.toLowerCase() : normalized
}

export function collectProjectCallables(sources: Array<{ filePath: string; text: string }>) {
  const subprograms: ProjectSubprogram[] = []
  const classes = new Map<string, ProjectSubprogram[]>()
  for (const { filePath, text } of sources) {
    const isClass = /\.ecc$/i.test(filePath)
    let assembly = ''
    let current: ProjectSubprogram | undefined
    for (const [index, line] of parseLines(text).entries()) {
      if (line.type !== 'assembly' && line.type !== 'sub' && line.type !== 'subParam') continue
      const fields = splitCSV(line.raw.trim().replace(/^\.\S+\s+/, ''), true).map(field => field.trim())
      if (line.type === 'assembly') {
        assembly = fields[0] || ''
        current = undefined
        if (isClass && assembly && !classes.has(assembly)) classes.set(assembly, [])
      } else if (line.type === 'sub') {
        const [name, returnType = '', visibility, ...restFields] = fields
        // 备注可能在第 4 段（公开, 保留, 备注）或第 3 段：取后续非空字段拼接，避免丢掉备注
        const description = restFields.map(field => field.trim()).filter(Boolean).join(', ')
        current = undefined
        const projectInternal = !isClass && visibility === '工程内'
        if (name && (visibility === '公开' || projectInternal) && (!isClass || assembly)) {
          current = { name, projectInternal, assembly, filePath, line: index + 1, returnType, description, params: [] }
          if (isClass) classes.get(assembly)!.push(current)
          else subprograms.push(current)
        }
      } else if (current && fields[0]) {
        current.params.push({ name: fields[0], type: fields[1] || '整数型' })
      }
    }
  }
  return { subprograms, classes: Array.from(classes, ([name, methods]) => ({ name, methods })) }
}
