import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { checkRelease, decodeLatest } from './publish.mjs'

// 官网通过同版本的 1×1 PNG 确认可下载，无需开放跨域脚本或 JSON 读取。
const ready = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

// 同一版本重打时可能从 7z 回退到 ZIP。只接受本次构建实际写入的文件。
export function buildArchive(base, build) {
  const modified = ext => statSync(base + ext, { bigint: true, throwIfNoEntry: false })?.mtimeNs
  const before = new Map(['.7z', '.zip'].map(ext => [ext, modified(ext)]))
  build()
  const output = [...before.keys()].filter(ext => {
    const time = modified(ext)
    return time !== undefined && time !== before.get(ext)
  })
  if (output.length !== 1) throw Error('无法确定本次生成的完整包')
  return output[0]
}

// Windows 10 自带的 tar 可能未编入 LZMA。优先用打包时选定的 7-Zip 解开已核对摘要的本地归档。
export function extractArchive(file, destination, sevenZip) {
  const options = { stdio: 'inherit', windowsHide: true }
  if (existsSync(sevenZip)) {
    execFileSync(sevenZip, ['x', '-y', '-bso0', '-bsp0', '-o' + destination, file], options)
  } else {
    execFileSync('tar.exe', ['-xf', file, '-C', destination], options)
  }
}

export function archivePaths(channel, version, ext) {
  checkRelease(channel, version)
  if (!(channel === 'beta' ? /^\d+\.\d+\.\d+-beta\.\d+$/ : /^\d+\.\d+\.\d+$/).test(version) ||
      !['.7z', '.zip'].includes(ext)) throw Error('完整包通道、版本或格式不符')
  const folder = 'downloads/' + channel
  const file = 'ycIDE-win-x64-latest' + ext
  const marker = 'ready-' + version + ext + '.png'
  return { folder, file, marker, path: folder + '/' + file }
}

// 使用已通过本地构建记录校验的原始完整包。增量入口已经发布时也能单独重试。
export async function publishArchive({ store, channel, version, pub, local, digest, preview = false }) {
  const { folder, file, marker, path } = archivePaths(channel, version, extname(local))
  const size = statSync(local).size
  if (!size || !/^[a-f0-9]{64}$/.test(digest)) throw Error('完整包大小或摘要无效')
  const metadata = folder + '/latest.json'
  const info = Buffer.from(JSON.stringify({ version, channel, platform: 'win-x64', file, size, sha256: digest }))
  const previous = await store.readLatest(metadata)
  const same = previous?.equals(info) && await store.matches(path, digest)
  console.log('国内完整包', { path, version, size, uploadBytes: same ? 0 : size })
  if (preview) return
  async function checkCurrent() {
    const signed = await store.readLatest(channel + '/latest.json')
    if (!signed || decodeLatest(signed, pub, channel).version !== version)
      throw Error('线上增量版本与完整包不一致，停止替换')
  }
  async function beforeReplace() {
    await checkCurrent()
    // 固定链接即将换包，先撤去旧版本的就绪标记。此后中断只会让入口暂时不可用。
    await store.pruneDownloads(folder, name =>
      name !== marker && /^ready-\d+\.\d+\.\d+(?:-beta\.\d+)?\.(7z|zip)\.png$/.test(name))
  }
  if (same) await beforeReplace()
  else {
    await checkCurrent()
    await store.putArchive(path, local, digest, beforeReplace)
  }
  await checkCurrent()
  await store.pruneDownloads(folder, name => name !== file && /^ycIDE-win-x64-latest\.(7z|zip)$/.test(name))
  if (!previous?.equals(info)) await store.putMetadata(metadata, info)
  await store.putMetadata(folder + '/' + marker, ready)
  console.log('国内下载就绪 https://update.ycide.dev:65510/' + path + '?v=' + version)
}
