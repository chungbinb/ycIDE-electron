import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../../', import.meta.url))
export const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
export const pkg = json(join(root, 'package.json'))

export function sevenZip() {
  for (const file of ['7z', 'C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe']) {
    try {
      execFileSync(file, ['i'], { windowsHide:true, stdio:'ignore' })
      return file
    } catch { /* 安装路径因环境而异 */ }
  }
  throw Error('解压 .7z 需要 7-Zip')
}

// 发行工作流在没有外置工具链的检出目录构建，压缩时也会排除 compiler/。
// 使用独立输出目录，不改写已有的 dist，不触发签名、上传或更新服务器操作。
export function buildCandidate(work) {
  const dist = join(work, 'dist')
  mkdirSync(dist)
  const config = structuredClone(pkg.build)
  config.directories.output = dist
  config.extraFiles = config.extraFiles.filter(file => file.to !== 'compiler')
  const file = join(work, 'builder.json')
  writeFileSync(file, JSON.stringify(config, null, 2))
  const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY:'false', YCIDE_RELEASE_CHANNEL:'internal' }
  const exec = (cmd, args) => execFileSync(cmd, args, { cwd:root, stdio:'inherit', windowsHide:true, env })
  const npm = process.env.npm_execpath || join(process.execPath, '..', 'node_modules/npm/bin/npm-cli.js')
  for (const script of ['prepare:eui:windows', 'build:updater', 'build']) {
    exec(process.execPath, [npm, 'run', script])
  }
  exec(process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'dir', '--x64', '--publish', 'never', '--config', file])
  const unpacked = join(dist, 'win-unpacked')
  if (!existsSync(join(unpacked, 'ycIDE.exe')) || existsSync(join(unpacked, 'compiler', 'zig', 'zig.exe'))) {
    throw Error('发行包布局有误 ' + unpacked)
  }
  exec(process.execPath, ['scripts/package-win-zip.mjs', '--dist=' + dist])
  const packages = readdirSync(dist).filter(name => /^ycIDE-win-unpacked-v.+\.(7z|zip)$/i.test(name))
  if (packages.length !== 1) throw Error('没有唯一的候选发行包 ' + dist)
  return { unpacked, archive:resolve(dist, packages[0]) }
}
