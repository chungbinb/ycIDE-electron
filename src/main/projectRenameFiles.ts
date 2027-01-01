import { access, readFile, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute, join, relative } from 'node:path'
import { validateExistingDirectory } from './security/pathGuard'

// 预览和提交共用工程清单，只取版本和写入权限，实际文本仍由编辑器按原编码加载。
export async function projectRenameFiles(directory: string, manifest: string) {
  const root = await validateExistingDirectory(directory)
  const physical = await realpath(root)
  if (!/^[^\/\\:]+\.epp$/i.test(manifest)) throw Error('需要当前工程的项目文件')
  async function inspect(name: string) {
    if (/[:\0]/.test(name) || isAbsolute(name) || name.split(/[\\/]/).includes('..')) throw Error('不支持工程外引用 ' + name)
    const path = join(root,name)
    const actual = await realpath(path)
    const rel = relative(physical,actual)
    if (isAbsolute(rel) || rel.startsWith('..') || relative(join(physical,name),actual)) throw Error('不支持链接文件 ' + name)
    const info = await stat(path)
    if (!info.isFile()) throw Error('无效工程文件 ' + name)
    const writable = !!(info.mode & 0o222) && await access(path,constants.W_OK).then(()=>true,()=>false)
    const bytes = await readFile(path)
    return { bytes, file: { name, path, writable, version: createHash('sha256').update(bytes).digest('hex') } }
  }
  const project = await inspect(manifest)
  const files = []
  const seen = new Set<string>()
  for (const line of project.bytes.toString('utf8').split(/\r?\n/)) {
    const name = /^File=[^|]+\|([^|]+)/i.exec(line.trim())?.[1]
    if (!name || !/\.(eyc|ecc|efw|egv|ell|ecs|edt)$/i.test(name)) continue
    const {file} = await inspect(name)
    const key = process.platform === 'win32' ? file.path.toLowerCase() : file.path
    if (seen.has(key)) throw Error('重复工程文件 ' + name)
    seen.add(key)
    files.push(file)
  }
  if (!files.length) throw Error('工程没有可重命名的源码或窗口')
  return { manifest: project.file.version, files }
}
