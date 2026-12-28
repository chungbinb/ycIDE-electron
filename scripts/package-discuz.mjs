// 只打包白名单文件，绝不包含论坛配置、测试账号或本地开发工具。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const id = process.argv[2] || 'ycide'
if (!['ycide', 'ycideai'].includes(id)) throw new Error('支持的插件为 ycide、ycideai')
const source = join(repo, 'server/discuz', id)
const manifest = `discuz_plugin_${id}.json`
const plugin = JSON.parse(readFileSync(join(source, manifest), 'utf8')).Data.plugin
if (plugin.identifier !== id || !/^\d+\.\d+\.\d+$/.test(plugin.version)) throw new Error('无效的插件标识或版本')
const entries = id === 'ycideai' ? [
  manifest, 'index.htm', 'api.inc.php', 'portal.inc.php', 'ticket.php',
] : [
  manifest, 'index.htm', 'account.css', 'api.inc.php', 'auth.php', 'page.php',
  'authorize.inc.php', 'devices.inc.php', 'install.php', 'uninstall.php'
]
const assets = new Map(entries.map(name => [name, readFileSync(join(source, name))]))
assets.set('logo.svg', readFileSync(join(repo, 'src/renderer/src/assets/peach/app/small.svg')))
const folder = join(repo, 'dist')
if (!existsSync(folder)) mkdirSync(folder, { recursive: true })
const file = join(folder, `${id}-discuz-x5-${plugin.version}.zip`)
const archive = new AdmZip()
for (const [name, data] of assets) {
  const entry = archive.addFile(id + '/' + name, data, '', 0o100644)
  entry.header.time = new Date(2026, 0, 1)
}
archive.writeZip(file)
const output = new AdmZip(file)
if (output.getEntryCount() !== assets.size) throw new Error('安装包文件数不符')
for (const [name, data] of assets) {
  if (!output.readFile(id + '/' + name)?.equals(data)) throw new Error('安装包校验失败 ' + name)
}
console.log(file)
console.log('SHA-256', createHash('sha256').update(readFileSync(file)).digest('hex'))
