import { build } from 'esbuild'
import { readdirSync, readFileSync, mkdirSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename, dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'

const run = new Set(process.argv.slice(2))
const catalog = JSON.parse(readFileSync('resources/native/catalog.json', 'utf8'))
const rows = readFileSync('docs/支持库运行进度.md', 'utf8').split('\n')
const projects = new Map()
for (const row of rows) {
  const paths = [...row.matchAll(/\(\.\.\/(examples\/[^)]+\.epp)\)/g)]
  for (const [index, [, path]] of paths.entries()) {
    const library = row.split('|')[3].trim()
    const id = index ? library + '-' + (index + 1) : library
    if (!/^[a-z0-9-]+$/.test(id) || projects.has(id)) throw new Error('示例标识无效或重复 ' + id)
    projects.set(id, path)
  }
}
for (const id of run) if (!projects.has(id)) throw new Error('没有该示例 ' + id)

function execute(id, projectDir, executable) {
  const form = readdirSync(projectDir).find(file => file.endsWith('.efw'))
  const options = { cwd: projectDir, encoding: 'utf8', windowsHide: true, timeout: 15000 }
  if (!form) return spawnSync(executable, [], options)
  const { controls } = JSON.parse(readFileSync(join(projectDir, form), 'utf8').replace(/^\uFEFF/, ''))
  const buttons = {
    figures: [[3, '全选按钮']], echartbar: [[5, '标注按钮']],
    'ecompress-2': [[8, '执行'], [9, '中止演示']],
  }
  for (const [index, name] of buttons[id] ?? []) {
    if (controls[index - 1]?.name !== name) throw new Error('请重新核对窗口探针按钮位置 ' + name)
  }
  const count = controls.filter(c => {
    const lib = catalog[c.libraryId?.replace(/^ycide\./, '')]
    return lib?.units?.find(u => u.name === c.type)?.className !== ''
  }).length
  return spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', resolve('scripts/native/check-window.ps1'),
    executable, String(count), id,
  ], options)
}

const directory = mkdtempSync(join(tmpdir(), 'yc-check-'))
try {
  const module = join(directory, 'check.cjs')
  await build({ entryPoints: ['src/main/compilers/native/build.ts'], outfile: module, platform: 'node',
    bundle: true, define: { __dirname: JSON.stringify(resolve('src/main/compilers/native')) } })
  const { buildNativeProject } = createRequire(import.meta.url)(module)
  let compiled = 0, passed = 0
  for (const [id, path] of projects) {
    const projectDir = join(directory, id)
    mkdirSync(projectDir)
    for (const file of readdirSync(dirname(path))) {
      if (/\.(eyc|edt|egv|efw|epp|xml)$/i.test(file)) copyFileSync(join(dirname(path), file), join(projectDir, file))
    }
    const result = buildNativeProject({ projectDir, projectFile: basename(path), checkOnly: !run.has(id) })
    if (!result.success) {
      console.log(id, result.error)
      if (!['cnvpe', 'wnet'].includes(id) || run.has(id)) process.exitCode = 1
      continue
    }
    compiled++
    if (!run.has(id)) {
      console.log(id, 'OK')
      continue
    }
    const p = execute(id, projectDir, result.outputFile)
    if (p.status === 0) passed++
    else process.exitCode = 1
    console.log(id, p.status, JSON.stringify(p.stdout?.trim().slice(0, 150)), p.error?.message || p.stderr?.slice(0, 300) || '')
  }
  console.log('编译通过', compiled + '/' + projects.size, '正常退出', passed + '/' + run.size)
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 5 })
}
