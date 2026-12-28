import { zstdDecompressSync } from 'node:zlib'
import { extname } from 'node:path'
import { archivePaths } from './archive.mjs'
import { decodeLatest, sha } from './publish.mjs'

export async function verifyOnline(channel, pub) {
  async function download(path, range) {
    const res = await fetch('https://update.ycide.dev:65510/' + path, {
      redirect:'error', signal:AbortSignal.timeout(300000), headers:range ? {Range: range} : {}
    })
    if (res.status !== (range ? 206 : 200)) throw Error(path + ' HTTP ' + res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  const info = decodeLatest(await download(channel + '/latest.json'),pub,channel)
  const bytes = await download(info.manifest)
  if (sha(bytes) !== info.manifestSha256) throw Error('清单摘要错误')
  const manifest = JSON.parse(bytes)
  if (['version','platform','channel','schema'].some(k => manifest[k] !== info[k]) ||
      manifest.compression !== 'zstd') throw Error('清单信息不匹配')
  const groups = Map.groupBy(manifest.files,f => f.object)
  const sample = manifest.files.find(f => f.compressedSize < f.objectSize)
  if (sample) {
    const frame = await download(sample.object,'bytes=' + sample.offset + '-' + (sample.offset + sample.compressedSize - 1))
    if (sha(frame) !== sample.compressedSha256) throw Error('Range 校验失败')
  }
  let total = 0
  for (const [path, files] of groups) {
    const pack = await download(path)
    if (path !== 'objects/v1/' + sha(pack) + '.pack') throw Error(path)
    total += pack.length
    for (const f of files) {
      const frame = pack.subarray(f.offset,f.offset + f.compressedSize)
      if (pack.length !== f.objectSize || frame.length !== f.compressedSize || sha(frame) !== f.compressedSha256)
        throw Error('压缩数据错误 ' + f.path)
      const raw = zstdDecompressSync(frame,{maxOutputLength:Math.max(1,f.size)})
      if (raw.length !== f.size || sha(raw) !== f.sha256) throw Error('解压校验失败 ' + f.path)
      if (f.blocks) {
        let cursor = 0
        for (const [i, [size, digest]] of f.blocks.entries()) {
          const chunk = zstdDecompressSync(frame.subarray(cursor, cursor + size), { maxOutputLength: 65536 })
          if (sha(chunk) !== digest || !chunk.equals(raw.subarray(i * 65536, (i + 1) * 65536)))
            throw Error('主程序分块校验失败 ' + i)
          cursor += size
        }
        if (cursor !== frame.length || f.blocks.length !== Math.ceil(raw.length / 65536))
          throw Error('主程序分块长度错误')
      }
    }
  }
  console.log('公网验签及解压校验通过',info.version,{files:manifest.files.length,packs:groups.size,total,range:!!sample})
  const archive = JSON.parse(await download('downloads/' + channel + '/latest.json'))
  const { folder, file, path, marker } = archivePaths(channel, info.version, extname(archive.file))
  if (archive.version !== info.version || archive.channel !== channel || archive.platform !== info.platform || archive.file !== file)
    throw Error('国内完整包与线上版本不一致')
  const url = path + '?v=' + info.version
  const packageData = await download(url)
  if (packageData.length !== archive.size || sha(packageData) !== archive.sha256)
    throw Error('国内完整包大小或摘要不匹配')
  if (!(await download(url, 'bytes=0-31')).equals(packageData.subarray(0, 32)))
    throw Error('国内完整包分段下载校验失败')
  if (!(await download(folder + '/' + marker)).subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    throw Error('国内下载就绪图片无效')
  console.log('国内完整包、分段下载及就绪图片校验通过', archive.version, archive.size, archive.sha256)
}
