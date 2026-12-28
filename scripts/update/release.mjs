import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkRelease } from './publish.mjs'

const [dir, commit, channel] = process.argv.slice(2)
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
checkRelease(channel, version)
const release = JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8'))
if (!/^[a-f0-9]{40}$/.test(commit) || release.commit !== commit) throw Error('GitHub 与 Gitee 提交不一致')
const base = 'ycIDE-win-unpacked-v' + version
if (![base + '.7z', base + '.zip'].includes(release.file) || !/^[a-f0-9]{64}$/.test(release.sha256))
  throw Error('Windows 附件名或 SHA-256 无效')
const notes = readFileSync('版本更新说明.md', 'utf8').split(/^## /m).slice(1)
  .find(section => section.split(/\r?\n/, 1)[0].includes('v' + version))
if (!notes) throw Error('缺少版本说明')
writeFileSync(join(dir, 'notes.md'), '## ' + notes.trim())
writeFileSync(join(dir, 'checksum'), release.sha256 + '  ' + release.file + '\n')
console.log(release.file)
