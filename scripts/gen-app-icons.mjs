// 从蜜桃小狐的 SVG 原稿生成 Electron 和资源管理器图标。运行 node scripts/gen-app-icons.mjs。
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import png2icons from 'png2icons'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const assets = join(root, 'src/renderer/src/assets')
const source = join(assets, 'peach')
const resources = join(root, 'resources')
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]

function rasterize(name, size) {
  const density = name.startsWith('files/') ? 1152 : 180
  return sharp(join(source, name + '.svg'), { density }).resize(size, size).png().toBuffer()
}

// ICONDIR + ICONDIRENTRY。小尺寸单独绘制，避免直接缩小完整头像和字标。
async function writeIco(path, selectSource) {
  const images = await Promise.all(sizes.map(size => rasterize(selectSource(size), size)))
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach((image, i) => {
    const entry = 6 + i * 16
    header[entry] = header[entry + 1] = sizes[i] === 256 ? 0 : sizes[i]
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.length
  })
  writeFileSync(path, Buffer.concat([header, ...images]))
}

mkdirSync(join(resources, 'file-icons'), { recursive: true })
await writeIco(join(resources, 'icon.ico'), size => size <= 32 ? 'app/small' : size <= 64 ? 'app/avatar' : 'app/desktop')
writeFileSync(join(resources, 'icon.png'), await rasterize('app/desktop', 512))
writeFileSync(join(resources, 'icon.icns'), png2icons.createICNS(await rasterize('app/desktop', 1024), png2icons.BILINEAR, 0))
writeFileSync(join(assets, 'icons/YcideLogo.png'), await rasterize('app/avatar', 512))

for (const file of readdirSync(join(source, 'files'))) {
  if (!file.endsWith('.svg')) continue
  const ext = file.slice(0, -4)
  await writeIco(join(resources, 'file-icons', ext + '.ico'), () => 'files/' + ext)
}
