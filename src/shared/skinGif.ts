// 在送入图片解码器之前检查画布、帧区域和累计解码成本。GIF 只允许用作背景。
export function gifPixels(bytes: Uint8Array) {
  const invalid = () => {
    throw Error('请使用完整的 GIF，长边不超过 2048，最多 240 帧且总画布不超过 6400 万像素。')
  }
  const u16 = (i: number) => bytes[i] | (bytes[i + 1] << 8)
  const palette = (flag: number) => (flag & 128 ? 6 << (flag & 7) : 0)
  const w = u16(6),
    h = u16(8)
  if (!/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6))) || !w || !h || w > 2048 || h > 2048)
    invalid()
  let p = 13 + palette(bytes[10]),
    frames = 0
  while (p < bytes.length) {
    const kind = bytes[p++]
    if (kind === 0x3b && frames && p === bytes.length) return w * h
    if (kind === 0x21) {
      p++ // 扩展标记，扩展数据同样使用子块编码
    } else if (kind === 0x2c) {
      const fw = u16(p + 4),
        fh = u16(p + 6)
      if (!fw || !fh || u16(p) + fw > w || u16(p + 2) + fh > h || ++frames > 240 || frames * w * h > 64000000)
        invalid()
      p += 9 + palette(bytes[p + 8])
      if (bytes[p] < 2 || bytes[p] > 8 || !bytes[p + 1]) invalid()
      p++
    } else invalid()
    while (p < bytes.length && bytes[p]) p += 1 + bytes[p]
    p++
  }
  return invalid()
}
