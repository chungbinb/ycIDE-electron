import { memo } from 'react'
import './FileIcon.css'

// 只使用随程序构建的 SVG，文件名仅用于查找静态资源。
const assets = import.meta.glob<string>('../../assets/peach/{files,mono,common}/*.svg', {
  eager: true, query: '?raw', import: 'default',
})
const projectFiles = new Map<string, string>()
const commonFiles = new Map<string, string>()
const outlines = new Map<string, string>()
for (const [path, svg] of Object.entries(assets)) {
  const key = path.slice(path.lastIndexOf('/') + 1, -4)
  const group = path.includes('/files/') ? projectFiles : path.includes('/mono/') ? outlines : commonFiles
  group.set(key, svg)
}

export const fileIconNames = [...new Set([...projectFiles.keys(), ...commonFiles.keys()])]
const aliases = new Map(Object.entries({
  eyw: 'efw', typescript: 'ts', tsx: 'ts', javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js',
  py: 'python', markdown: 'md', txt: 'text', plaintext: 'text', yml: 'config', yaml: 'config',
  xml: 'config', ini: 'config', cc: 'cpp', cxx: 'cpp', htm: 'html',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image', webp: 'image', ico: 'image',
}))

export function fileIconKey(path: string, language = ''): string | undefined {
  const name = path.replace(/^.*[\\/]/, '').toLowerCase()
  if (/^\.git(ignore|attributes|modules)$/.test(name)) return 'git'
  if (/^licen[cs]e(\.|$)/.test(name)) return 'license'
  if (name === 'package-lock.json' || name.endsWith('.lock')) return 'lock'
  if (/^[jt]sconfig(\..*)?\.json$/.test(name)) return 'config'
  const tool = /^(eslint|playwright|vite|vitest)\.config\./.exec(name)
  if (tool) return tool[1]
  const ext = /\.([a-z0-9]+)$/.exec(name)?.[1]
  for (const candidate of [ext, language]) {
    if (!candidate) continue
    const key = aliases.get(candidate) ?? candidate
    if (projectFiles.has(key) || commonFiles.has(key)) return key
  }
}

export const FileIcon = memo(function FileIcon({ icon, symbol }: { icon: string; symbol?: string }): React.JSX.Element {
  const svg = projectFiles.get(icon) ?? commonFiles.get(icon) ?? commonFiles.get('text')!
  const outline = outlines.get(icon)
  return (
    <span className={symbol ? 'file-icon project-tree-icon' : 'file-icon'} data-symbol={symbol} data-file-icon={icon} aria-hidden="true">
      <span className={outline ? 'file-icon-color' : 'file-icon-common'} dangerouslySetInnerHTML={{ __html: svg }} />
      {outline && <span className="file-icon-outline" dangerouslySetInnerHTML={{ __html: outline }} />}
    </span>
  )
})
