// 从受控文件清单生成 Linux 部署包，不读取本机凭据、论坛目录或生产配置。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cwd = join(root, 'server/ai-gateway')
const name = 'ycide-ai-gateway'
const version = '1.0.1'
const dist = join(root, 'dist')
const stage = mkdtempSync(join(tmpdir(), 'ycide-ai-package-'))
const go = (...args) => execFileSync('go', args, {
  cwd, windowsHide: true, encoding: 'utf8',
  env: { ...process.env, GOOS: 'linux', GOARCH: 'amd64', CGO_ENABLED: '0', GOWORK: 'off' },
})
const sha = data => createHash('sha256').update(data).digest('hex')
const file = join(dist, `${name}-linux-amd64-${version}.zip`)
const plain = path => Buffer.from(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'))

try {
  go('build', '-buildvcs=false', '-mod=readonly', '-trimpath', '-ldflags=-s -w', '-o', join(stage, name), '.')
  const binary = readFileSync(join(stage, name))
  if (binary.readUInt32BE() !== 0x7f454c46 || binary[4] !== 2 || binary.readUInt16LE(18) !== 62) {
    throw new Error('构建结果不是 Linux x86-64 ELF')
  }
  const files = new Map([[name, binary]])
  for (const f of ['install.sh', 'nginx.conf', 'ycide-ai.service']) {
    files.set(f, plain(join(cwd, 'deploy', f)))
  }
  files.set('README.md', plain(join(root, 'docs/ai-gateway.md')))
  files.set('licenses/go.txt', plain(join(go('env', 'GOROOT').trim(), 'LICENSE')))
  for (const module of ['github.com/go-sql-driver/mysql', 'filippo.io/edwards25519']) {
    const dir = go('list', '-mod=readonly', '-m', '-f', '{{.Dir}}', module).trim()
    files.set('licenses/' + module.split('/').at(-1) + '.txt', plain(join(dir, 'LICENSE')))
  }
  files.set('SHA256SUMS', Buffer.from([...files].map(([f, data]) => sha(data) + '  ' + f + '\n').join('')))
  const archive = new AdmZip()
  for (const [fileName, data] of files) {
    const executable = fileName === name || fileName === 'install.sh'
    const entry = archive.addFile(name + '/' + fileName, data, '', executable ? 0o100755 : 0o100644)
    entry.header.time = new Date(2026, 0, 1)
  }
  mkdirSync(dist, { recursive: true })
  archive.writeZip(file)
  const saved = new AdmZip(file)
  if (saved.getEntryCount() !== files.size) throw new Error('文件数量不符')
  for (const [fileName, data] of files) {
    if (!saved.readFile(name + '/' + fileName)?.equals(data)) throw new Error('文件校验失败 ' + fileName)
  }
  console.log(file)
  console.log('SHA-256', sha(readFileSync(file)))
} finally {
  rmSync(stage, { recursive: true, force: true })
}
