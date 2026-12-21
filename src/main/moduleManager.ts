import { Worker } from 'node:worker_threads'
import { join, basename, extname } from 'node:path'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, lstatSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { moduleBytes, modulePath } from './modules'
import type { ModuleInfo, ModuleAction, ModuleState } from '../shared/modules'

function inspect(path: string, bytes: Buffer): Promise<ModuleInfo> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'module-worker.js'), {
      workerData: { path, bytes }, resourceLimits: { maxOldGenerationSizeMb: 256 },
    })
    const timer = setTimeout(() => {
      reject(Error('模块解析超时'))
      void worker.terminate()
    }, 15000)
    worker.once('error', reject)
    worker.once('message', result => result.error ? reject(Error(result.error)) : resolve(result.info))
    worker.once('exit', () => { clearTimeout(timer); reject(Error('解析进程已退出')) })
  })
}

export async function manageModules(
  root: string, action: ModuleAction, current: string, enabled: () => boolean,
  choose: () => Promise<string | undefined>, parse = inspect,
): Promise<ModuleState> {
  const off = { enabled: false, modules: [] }
  if (!enabled()) return off
  const projects = readdirSync(root).filter(f => /\.epp$/i.test(f))
  if (projects.length !== 1) throw Error('模块引用需要目录中有且仅有一个工程文件')
  const project = join(root, projects[0])
  if (!lstatSync(project).isFile()) throw Error('工程文件无效')
  const original = readFileSync(project, 'utf8')
  const newline = original.includes('\r\n') ? '\r\n' : '\n'
  const lines = original.split(/\r?\n/)
  const refs = () => lines.filter(l => l.trim().startsWith('Module=')).map(l => l.trim().slice(7).trim())
  const modules: ModuleInfo[] = []
  let added: ModuleInfo | undefined
  if (action !== 'list') {
    const index = lines.findIndex(l => l.trim().startsWith('Module=') && l.trim().slice(7).trim() === current)
    if (action !== 'add' && index < 0) throw Error('模块引用已改变，请刷新')
    let copy: { file: string; bytes: Buffer } | undefined
    if (action === 'remove') lines.splice(index, 1)
    else if (action === 'add' || action === 'replace') {
      const selected = await choose()
      if (!enabled()) return off
      if (selected) {
        const bytes = moduleBytes(selected)
        const id = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
        const ext = extname(selected)
        const ref = 'modules/' + basename(selected, ext).replace(/-[a-f0-9]{12}$/, '') + '-' + id + ext
        if (refs().includes(ref) && current !== ref) throw Error('已引用此模块')
        added = await parse(ref, bytes)
        if (!enabled()) return off
        mkdirSync(join(root, 'modules'), { recursive: true })
        const file = modulePath(root, ref)
        if (existsSync(file)) {
          if (!moduleBytes(file).equals(bytes)) throw Error('同名模块内容已改变')
        } else copy = { file, bytes }
        if (action === 'replace') lines[index] = 'Module=' + ref
        else lines.push('Module=' + ref)
      }
    } else throw Error('未知模块操作')
    if (added || action === 'remove') {
      if (original !== readFileSync(project, 'utf8')) throw Error('工程文件已改变，请刷新后重试')
      if (copy) writeFileSync(copy.file, copy.bytes, { flag: 'wx' })
      const tmp = project + '.' + randomUUID() + '.tmp'
      try {
        writeFileSync(tmp, lines.join(newline), { flag: 'wx' })
        renameSync(tmp, project)
      } finally { rmSync(tmp, { force: true }) }
    }
  }
  for (const path of refs()) {
    if (!enabled()) return off
    try {
      const item = path === added?.path ? added : await parse(path, moduleBytes(modulePath(root, path)))
      item.name = item.name.replace(/-[a-f0-9]{12}$/, '')
      modules.push(item)
    } catch (error) {
      modules.push({ name: basename(path), path, dependencies: [], symbols: [], error: String(error) })
    }
  }
  return enabled() ? { enabled: true, modules } : off
}
