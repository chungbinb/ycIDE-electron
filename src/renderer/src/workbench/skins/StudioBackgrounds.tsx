import {
  backgroundAreas,
  backgroundFits,
  type BackgroundArea,
  type SkinBackground,
  type SkinBundle,
} from '../../../../shared/skin'
import { gifPixels } from '../../../../shared/skinGif'
import { areas } from './wallpaper'

const formats = ['png', 'jpeg', 'webp', 'bmp', 'avif', 'gif']
async function readBackground(file: File) {
  if (!formats.some((x) => file.type === 'image/' + x) || file.size > 16 * 1024 * 1024)
    throw Error('请选择不超过 16 MiB 的 PNG、JPEG、WebP、BMP、AVIF 或 GIF。')
  let animation: string | undefined
  if (file.type === 'image/gif') {
    if (file.size > 2 * 1024 * 1024) throw Error('GIF 最大 2 MiB，请压缩后再试。')
    gifPixels(new Uint8Array(await file.arrayBuffer()))
    animation = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(Error('无法读取动图'))
      reader.readAsDataURL(file)
    })
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('图片无法解码，请检查文件内容。')
  })
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    let scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    for (; ; scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const image = canvas.toDataURL()
      if (!image.startsWith('data:image/png;')) throw Error('图片转换失败。')
      if (image.length <= 22 + Math.floor((2 * 1024 * 1024 * 4) / 3)) return { image, animation }
    }
  } finally {
    bitmap.close()
  }
}

export function StudioBackgrounds({
  bundle,
  area,
  select,
  patch,
  run,
}: {
  bundle: SkinBundle
  area: BackgroundArea
  select: (area: BackgroundArea) => void
  patch: (fields: Partial<SkinBundle['definition']>, resources?: Record<string, string>) => void
  run: (fn: () => Promise<void>) => Promise<void>
}) {
  const { definition: d, images } = bundle
  const configs = d.style?.backgrounds ?? {}
  const bg = configs[area]
  function update(next?: SkinBackground, resources = images) {
    const backgrounds = { ...configs }
    if (next) backgrounds[area] = next
    else delete backgrounds[area]
    const style: NonNullable<typeof d.style> = { ...d.style, backgrounds }
    if (!Object.keys(backgrounds).length) delete style.backgrounds
    const keep = new Set([
      d.welcome?.banner,
      ...Object.values(backgrounds).flatMap((b) => [b.image, b.animation]),
    ])
    const clean = { ...resources }
    for (const name of [bg?.image, bg?.animation]) if (name && !keep.has(name)) delete clean[name]
    patch({ style }, clean)
  }
  function upload(file: File) {
    void run(async () => {
      const { image, animation } = await readBackground(file)
      const resources = { ...images }
      function add(data: string, ext: string) {
        const same = Object.keys(resources).find(
          (key) => key.startsWith('images/') && resources[key] === data
        )
        if (same) return same
        const name = 'images/' + area + '-' + crypto.randomUUID() + ext
        resources[name] = data
        return name
      }
      const next: SkinBackground = {
        fit: bg?.fit ?? 'cover',
        opacity: bg?.opacity ?? (area === 'workbench' ? 100 : 22),
        blur: bg?.blur ?? 0,
        saturation: bg?.saturation ?? 100,
        image: add(image, '.png'),
      }
      if (animation) next.animation = add(animation, '.gif')
      update(next, resources)
    })
  }
  const shared = configs.workbench
  return (
    <>
      <label>
        背景区域
        <select aria-label="背景区域" value={area} onChange={(e) => select(e.target.value as BackgroundArea)}>
          {areas.map((a) => (
            <option key={a} value={a}>
              {backgroundAreas[a]}
              {configs[a] ? '　●' : ''}
            </option>
          ))}
        </select>
      </label>
      {bg && <img className="st-wall-thumb" alt="背景静帧" src={images[bg.image]} />}
      <label className="st-file">
        {bg ? '更换背景图' : '选择背景图'}
        <input
          type="file"
          aria-label="上传背景图"
          accept={formats.map((x) => 'image/' + x).join(',')}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) upload(file)
          }}
        />
      </label>
      <small>PNG、JPG、WebP、BMP、AVIF 或 GIF。GIF 限 2 MiB，其余限 16 MiB。</small>
      {area !== 'workbench' && shared && (
        <button onClick={() => update({ ...shared, opacity: bg?.opacity ?? 22 })}>使用工作台图片</button>
      )}
      {area === 'ai' && !d.layout.aiOpen && (
        <button onClick={() => patch({ layout: { ...d.layout, aiOpen: true } })}>显示 AI 助手</button>
      )}
      {bg && (
        <>
          <label>
            显示方式
            <select
              aria-label="背景显示方式"
              value={bg.fit}
              onChange={(e) => update({ ...bg, fit: e.target.value as SkinBackground['fit'] })}
            >
              {Object.entries(backgroundFits).map(([k, name]) => (
                <option value={k} key={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ['opacity', '不透明度', 100, '%'],
              ['blur', '模糊', 40, 'px'],
              ['saturation', '饱和度', 200, '%'],
            ] as const
          ).map(([key, label, max, unit]) => (
            <label className="st-wall-value" key={key}>
              {label}
              <input
                type="range"
                aria-label={'背景' + label}
                min={0}
                max={max}
                value={bg[key]}
                onChange={(e) => update({ ...bg, [key]: +e.target.value })}
              />
              <span>
                {bg[key]}
                {unit}
              </span>
            </label>
          ))}
          {bg.animation && <small>GIF 原图随包分享。减少动态效果时使用静帧。</small>}
          <button onClick={() => update()}>移除本区背景</button>
        </>
      )}
    </>
  )
}
