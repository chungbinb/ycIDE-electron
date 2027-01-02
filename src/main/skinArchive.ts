import { gifPixels } from '../shared/skinGif'
import AdmZip from 'adm-zip'
import { crc32, inflateRawSync, inflateSync } from 'node:zlib'
import { TextDecoder } from 'node:util'
import { resourcePath, skinFiles, validateSkin, type SkinBundle } from '../shared/skin'

const MiB = 1024 * 1024
export const maxArchiveBytes = 8 * MiB
const maxData = 12 * MiB
const maxCount = 96
function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

const files = new Set<string>(skinFiles.map((k) => k + '.json'))
// 本格式只读中央目录指向的普通文件。检查原始文件名，再解压到受限内存；从不将包内路径传给文件系统。
function readEntries(zip: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>(),
    names = new Set<string>()
  const end = zip.length - 22
  const invalid = '皮肤包目录无效，请重新导出标准 ZIP 文件。'
  requireValid(end >= 0 && zip.length <= maxArchiveBytes && zip.readUInt32LE(end) === 0x06054b50, invalid)
  const u16 = (i: number) => zip.readUInt16LE(i)
  const u32 = (i: number) => zip.readUInt32LE(i)
  const count = u16(end + 10)
  requireValid(
    !u32(end + 4) && !u16(end + 20) && count === u16(end + 8) && count > 0 && count <= maxCount,
    '皮肤包最多 96 项，不支持跨卷、注释或 ZIP64。'
  )
  const directory = u32(end + 16)
  requireValid(directory + u32(end + 12) === end, invalid)
  let pos = directory,
    total = 0
  const ranges: [number, number][] = []
  for (let index = 0; index < count; index++) {
    requireValid(pos + 46 <= end && u32(pos) === 0x02014b50, invalid)
    const flags = u16(pos + 8),
      method = u16(pos + 10),
      crc = u32(pos + 16),
      compressed = u32(pos + 20),
      size = u32(pos + 24)
    const nameSize = u16(pos + 28),
      attr = u32(pos + 38),
      offset = u32(pos + 42)
    const start = pos + 46
    const next = start + nameSize + u16(pos + 30) + u16(pos + 32)
    requireValid(next <= end && nameSize > 0 && nameSize <= 90 && u16(pos + 34) === 0, invalid)
    const raw = zip.subarray(start, start + nameSize),
      path = raw.toString('latin1')
    const folder = path === 'icons/' || path === 'images/'
    requireValid(
      folder || files.has(path) || resourcePath.test(path),
      '包含未允许的文件或路径，仅接受约定的 JSON 与本地 PNG、GIF。'
    )
    requireValid(!names.has(path.toLowerCase()), path + ' 重复，请只保留一个同名文件。')
    names.add(path.toLowerCase())
    const mode = (attr >>> 16) & 0xf000
    requireValid(
      (mode === 0 || mode === (folder ? 0x4000 : 0x8000)) && !(attr & 0x400) && (!(attr & 16) || folder),
      path + ' 不允许链接或特殊文件。'
    )
    requireValid(
      (flags & ~0x080e) === 0 && (method === 0 || method === 8),
      path + ' 请使用未加密的存储或 Deflate 格式。'
    )
    requireValid(
      offset + 30 <= directory &&
        u32(offset) === 0x04034b50 &&
        u16(offset + 6) === flags &&
        u16(offset + 8) === method &&
        u16(offset + 26) === nameSize &&
        zip.subarray(offset + 30, offset + 30 + nameSize).equals(raw),
      invalid
    )
    const data = offset + 30 + nameSize + u16(offset + 28)
    let after = data + compressed
    requireValid(after <= directory, invalid)
    if (flags & 8) {
      if (after + 4 <= directory && u32(after) === 0x08074b50) after += 4
      requireValid(
        after + 12 <= directory &&
          u32(after) === crc &&
          u32(after + 4) === compressed &&
          u32(after + 8) === size,
        invalid
      )
      after += 12
    } else
      requireValid(
        u32(offset + 14) === crc && u32(offset + 18) === compressed && u32(offset + 22) === size,
        invalid
      )
    ranges.push([offset, after])
    pos = next
    total += size
    requireValid(
      total <= maxData && size <= (folder ? 0 : files.has(path) ? 128 * 1024 : 2 * MiB),
      path + ' 超过体积限制，请精简资源。'
    )
    const payload = zip.subarray(data, data + compressed)
    let out: Buffer
    try {
      out = method === 0 ? payload : inflateRawSync(payload, { maxOutputLength: Math.max(1, size) })
    } catch {
      throw new Error(path + ' 解压失败或大小不符，请重新打包。')
    }
    requireValid(size === out.length && crc32(out) === crc, path + ' 文件校验失败。')
    if (!folder) entries.set(path, out)
  }
  let last = 0
  for (const [begin, finish] of ranges.sort((a, b) => a[0] - b[0])) {
    requireValid(begin === last, invalid)
    last = finish
  }
  requireValid(pos === end && last === directory, invalid)
  return entries
}

// 只接受可控体积的静态 PNG。校验行跨度和解码上限，拒绝额外的数据流和动画。
function pngPixels(png: Buffer, filename: string) {
  const message = filename + ' 请使用完整的非交错静态 PNG，图标最大 256，其他图片最大 2048 像素。'
  const limit = filename.startsWith('icons/') ? 256 : 2048
  requireValid(png.length >= 45 && png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', message)
  let pos = 8,
    w = 0,
    h = 0,
    rowBytes = 0,
    finished = false,
    palette = false
  const data: Buffer[] = []
  while (pos + 12 <= png.length && !finished) {
    const length = png.readUInt32BE(pos)
    const start = pos + 8,
      end = start + length
    requireValid(
      end + 4 <= png.length && crc32(png.subarray(pos + 4, end)) === png.readUInt32BE(end),
      message
    )
    const chunk = png.toString('latin1', pos + 4, start)
    if (pos === 8) {
      requireValid(chunk === 'IHDR' && length === 13, message)
      w = png.readUInt32BE(start)
      h = png.readUInt32BE(start + 4)
      const bits = png[start + 8],
        kind = png[start + 9]
      const channels = [1, 0, 3, 1, 2, 0, 4][kind]
      palette = kind === 3
      requireValid(
        w &&
          h &&
          w <= limit &&
          h <= limit &&
          channels &&
          (bits === 8 || ((kind === 0 || palette) && [1, 2, 4].includes(bits))) &&
          !png[start + 10] &&
          !png[start + 11] &&
          !png[start + 12],
        message
      )
      rowBytes = 1 + Math.ceil((w * channels * bits) / 8)
    } else if (chunk === 'IDAT') data.push(png.subarray(start, end))
    else if (chunk === 'PLTE') {
      requireValid(!data.length && length > 0 && length <= 768 && length % 3 === 0, message)
      palette = false
    } else if (chunk === 'IEND') {
      requireValid(length === 0, message)
      finished = true
    } else
      requireValid(
        ['tRNS', 'bKGD', 'gAMA', 'pHYs', 'sRGB', 'cHRM', 'sBIT', 'tIME', 'eXIf'].includes(chunk) &&
          length <= 4096,
        message
      )
    pos = end + 4
  }
  requireValid(finished && !palette && pos === png.length && data.length > 0, message)
  try {
    const stride = inflateSync(Buffer.concat(data), { maxOutputLength: h * rowBytes })
    requireValid(stride.length === h * rowBytes, message)
    for (let y = 0; y < h; y++) requireValid(stride[y * rowBytes] <= 4, message)
  } catch {
    throw new Error(message)
  }
  return w * h
}

export function parseSkinArchive(zip: Buffer, version: string): SkinBundle {
  const entries = readEntries(zip)
  const parts: Record<string, unknown> = {},
    images: Record<string, string> = {}
  let pixels = 0
  for (const [path, bytes] of entries) {
    if (path.endsWith('.json')) {
      try {
        parts[path.slice(0, -5)] = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      } catch {
        throw new Error(path + ' 请检查 UTF-8 编码和 JSON 格式。')
      }
    } else {
      const gif = path.endsWith('.gif')
      pixels += gif ? gifPixels(bytes) : pngPixels(bytes, path)
      requireValid(pixels <= 8 * 1024 * 1024, '图片总像素数过大，请缩小图片。')
      images[path] = (gif ? 'data:image/gif;base64,' : 'data:image/png;base64,') + bytes.toString('base64')
    }
  }
  const definition = validateSkin(parts, version, new Set(Object.keys(images)))
  return { definition, images, builtin: false }
}
export function buildSkinArchive(bundle: SkinBundle, version: string): Buffer {
  const zip = new AdmZip()
  validateSkin(bundle.definition, version, new Set(Object.keys(bundle.images)))
  for (const key of skinFiles) {
    const item = bundle.definition[key]
    if (item !== undefined) zip.addFile(key + '.json', Buffer.from(JSON.stringify(item, null, 2) + '\n'))
  }
  for (const [name, url] of Object.entries(bundle.images)) {
    const prefix = name.endsWith('.gif') ? 'data:image/gif;base64,' : 'data:image/png;base64,'
    requireValid(resourcePath.test(name) && url.startsWith(prefix), '图片资源格式无效')
    zip.addFile(name, Buffer.from(url.slice(prefix.length), 'base64'))
  }
  const raw = zip.toBuffer()
  parseSkinArchive(raw, version)
  return raw
}
