const { mkdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { test, expect, _electron: electron } = require('@playwright/test')
const { closeAppDiscardingChanges } = require('./helpers/close-app')

test('长文件缩略图按住左键上下拖动，跨出轨道后松手停止', async ({}, info) => {
  const root = resolve(__dirname, '../..')
  const dir = info.outputPath('project')
  mkdirSync(dir, { recursive: true })
  const manifest = join(dir, '预览.epp')
  writeFileSync(manifest, 'Version=1\nProjectName=预览\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n')
  writeFileSync(join(dir, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n' +
    Array.from({length: 1800}, (_, i) => '调试输出 (' + i + ')').join('\n'))
  const app = await electron.launch({
    args: [root, '--user-data-dir=' + info.outputPath('profile'), manifest],
    cwd: root, env: { ...process.env, CI: '1' },
  })
  try {
    const win = await app.firstWindow()
    const track = win.locator('.eyc-minimap-track:visible').first()
    const wrapper = win.locator('.eyc-table-wrapper:visible').first()
    const ratio = () => wrapper.evaluate(el => el.scrollTop / (el.scrollHeight - el.clientHeight))
    await expect(track).toBeVisible()
    const box = await track.boundingBox()
    const x = box.x + box.width / 2
    const y = fraction => box.y + fraction * box.height
    const mouse = win.mouse
    await mouse.move(x, y(0.03))
    await mouse.down()
    await mouse.move(x, y(0.7), { steps: 7 })
    await expect.poll(ratio).toBeGreaterThan(0.6)
    await mouse.move(x - 100, y(0.25), { steps: 5 })
    await expect.poll(ratio).toBeLessThan(0.35)
    await mouse.move(x, y(0.995))
    await expect.poll(ratio).toBeGreaterThan(0.99)
    // 占位块切换成实际源码后再核对文末。滚动比例超过 99% 仍可能差十几行。
    const lastVisible = () => wrapper.evaluate(el => {
      const last = el.querySelector('[data-line-index="1802"]')
      if (!last || !last.textContent.includes('1799')) return false
      const box = el.getBoundingClientRect()
      const row = last.getBoundingClientRect()
      return row.top >= box.top && row.bottom <= box.bottom + 1 &&
        Math.abs(el.scrollHeight - el.scrollTop - el.clientHeight) <= 1
    })
    await expect.poll(lastVisible).toBe(true)
    const thumb = track.locator('.eyc-minimap-viewport')
    await expect.poll(async () => {
      const rect = await thumb.boundingBox()
      return Math.abs(rect.y + rect.height - y(1))
    }).toBeLessThan(2)
    await mouse.up()
    await mouse.move(x, y(0.1))
    expect(await ratio()).toBeGreaterThan(0.99)
    expect(await lastVisible()).toBe(true)
    // 占位行重排时反向拖动，旧的文末修正不能覆盖新的指针目标。
    await mouse.move(x, y(0.95))
    await mouse.down()
    for (const middle of [0.2, 0.5, 0.75]) {
      await mouse.move(x, y(middle))
      await mouse.move(x, y(0.995))
      await mouse.move(x, y(0.28))
      await win.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      expect(await ratio()).toBeGreaterThan(0.15)
      expect(await ratio()).toBeLessThan(0.4)
      await mouse.move(x, y(0.995))
      await expect.poll(lastVisible).toBe(true)
    }
    await mouse.up()
    await mouse.click(x, y(0.45))
    await expect.poll(ratio).toBeLessThan(0.5)
  } finally {
    await closeAppDiscardingChanges(app)
  }
})
