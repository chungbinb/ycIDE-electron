import { app } from 'electron'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { validatePluginManifest } from '../shared/plugin/manifest'
import { getUserPluginsDir } from './plugins/electronPluginHost'

const valid = (s: string) => /^[a-z0-9_-][a-z0-9_.-]{0,119}$/i.test(s) &&
  !s.endsWith('.') && !/^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(s)

function checkDirectory(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error('目录无效或为链接。')
  return !!stat
}

function read(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) throw new Error('仅支持 1 MiB 以内的普通文件。')
  return readFileSync(path, 'utf8')
}

export async function devTool(name: string, args: Record<string, string>, approve: (title: string) => Promise<void>, task:import('./mcpProtocol').McpTask) {
  const base = app.getAppPath()
  if (name === 'verify_compiler') {
    if (app.isPackaged) throw new Error('需要源码开发版。')
    await approve('运行原生编译器测试？这会执行本地仓库代码。')
    task.progress('运行原生编译器、窗口和计算器测试')
    return new Promise(resolve => execFile(process.execPath, [join(base, 'node_modules/vitest/vitest.mjs'), 'run', '--pool=threads',
      'tests/unit/nativeCompiler.spec.ts', 'tests/unit/nativeWindowCompiler.spec.ts', 'tests/unit/calculatorBuild.spec.ts'],
    { cwd: base, signal:task.signal, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: 90000 },
    (error, stdout, stderr) => resolve({ passed: !error, output: (stdout + stderr + (error?.message || '')).slice(-16000) })).stdout?.on('data',chunk=>{
      const count=String(chunk).match(/\d+ passed/)
      if(count)task.progress('测试进度 '+count[0])
    }))
  }
  const plugin = args.scope === 'plugin'
  if (!plugin && (args.scope !== 'compiler' || app.isPackaged)) throw new Error('请选择 plugin 或源码开发版的 compiler。')
  const root = plugin ? getUserPluginsDir() : join(base, 'src/main/compilers/native')
  if (!plugin) {
    for (const dir of ['src', 'src/main', 'src/main/compilers']) checkDirectory(join(base, dir))
  }
  const exists = checkDirectory(root)
  const allowed = (file: string) => valid(file) && (plugin ? /\.(js|cjs|mjs|json|css|md)$/i : /\.ts$/i).test(file)
  if (name === 'dev_list') {
    if (!exists) return []
    if (!plugin) return readdirSync(root).filter(allowed)
    return readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && valid(d.name))
      .flatMap(d => readdirSync(join(root, d.name)).filter(allowed).map(f => d.name + '/' + f))
  }
  const parts = args.path.split('/')
  if (parts.length !== (plugin ? 2 : 1) || !parts.every(valid) || !allowed(parts[parts.length - 1])) throw new Error('不支持此文件路径。')
  if (plugin && !/^(?!ycide\.)[a-z0-9-]+\.[a-z0-9-]+$/.test(parts[0])) throw new Error('用户插件目录格式应为 发布者.插件名。')
  const dir = plugin ? join(root, parts[0]) : root
  checkDirectory(dir)
  const file = join(root, ...parts)
  const original = read(file)
  if (name === 'dev_read') return original
  const { oldText, newText } = args
  if (original === null ? oldText !== '' : !oldText || !original.includes(oldText) || original.indexOf(oldText) !== original.lastIndexOf(oldText)) {
    throw new Error('新文件要求 oldText 为空，已有文件要求唯一匹配。')
  }
  const updated = original === null ? newText : original.replace(oldText, () => newText)
  if (Buffer.byteLength(updated) > 1024 * 1024) throw new Error('文件过大。')
  if (/\.json$/i.test(file)) {
    const json = JSON.parse(updated)
    if (parts[1].toLowerCase() === 'plugin.json') {
      const result = validatePluginManifest(json)
      if (!result.ok) throw new Error(result.errors.join('\n'))
      if (result.manifest.id !== parts[0] || result.manifest.id.startsWith('ycide.') || result.manifest.builtin) {
        throw new Error('插件 ID 必须与目录同名，不能使用内置插件标记或官方命名空间。')
      }
    }
  }
  await approve('允许写入可执行代码？加载插件或重新构建后代码将以你的身份运行。\n' + file)
  checkDirectory(root)
  checkDirectory(dir)
  if (read(file) !== original) throw new Error('文件已更改，请重新读取。')
  mkdirSync(dir, { recursive: true })
  if (original === null) writeFileSync(file, updated, { flag: 'wx' })
  else {
    const tmp = file + '.' + randomUUID()
    writeFileSync(tmp, updated, { flag: 'wx' })
    try { renameSync(tmp, file) } catch (e) { unlinkSync(tmp); throw e }
  }
  return { path: args.path, created: original === null }
}
