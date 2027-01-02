// 对两个已解压的可信 Windows 发行包做离线往返测试，工程和用户目录均为副本。
import assert from 'node:assert/strict'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import { isolatedEnv, compile } from './desktop.mjs'
import { save, fileHash } from './archive.mjs'

const [before, after, parent] = process.argv.slice(2)
assert(before && after && parent, '请指定旧版、候选包、输出目录')
mkdirSync(parent, { recursive: true })
const work = mkdtempSync(join(resolve(parent), 'upgrade-'))
console.log(work)
const project = join(work, '标准计算器')
const code = '_启动窗口.eyc',
  form = '_启动窗口.efw',
  epp = '标准计算器.epp'
mkdirSync(project)
const source = [code, form, epp].map((name) => {
  const dest = join(project, name)
  copyFileSync(resolve('examples/standard-calculator', name), dest)
  return [dest, fileHash(dest)]
})
save(join(project, '.ycide-session.json'), {
  openTabs: [join(project, code), join(project, form)],
  activeTabPath: join(project, code),
})
const env = isolatedEnv(work),
  profile = join(work, 'profile')
const home = 'ycide.default',
  classic = 'ycide.classic',
  sample = 'example.gallery.minimal'
const installed = join(profile, 'skins', sample + '.ycskin')
const report = { boots: [], cycles: [], machines: [] }
async function boot(label, folder, check, flags = [], user = profile) {
  console.log(label)
  const app = await electron.launch({
    executablePath: resolve(folder, 'ycIDE.exe'),
    cwd: resolve(folder),
    env,
    timeout: 45000,
    args: [
      '--ycide-verify-distribution',
      '--user-data-dir=' + user,
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
      ...flags,
      join(project, epp),
    ],
  })
  let page
  try {
    const identity = await app.evaluate(({ app }) => [app.isPackaged, app.getPath('userData'), process.arch])
    assert.deepEqual(identity, [true, user, 'x64'])
    page = await app.firstWindow()
    await app.context().setOffline(true)
    page.setDefaultTimeout(8000)
    await expect(page.locator('.editor-tab')).toHaveCount(2, { timeout: 15000 })
    await check(page, app)
    await app.evaluate(({ session }) => session.defaultSession.flushStorageData())
  } catch (err) {
    await page?.screenshot({ path: join(work, label + '-error.png') }).catch(() => {})
    throw err
  } finally {
    if (label === 'safe' && page) {
      const closed = app.waitForEvent('close', { timeout: 10000 })
      await app.evaluate(({ app }) => {
        setTimeout(() => app.exit(0), 0)
      })
      await closed
    } else await app.close()
  }
  for (const [path, digest] of source) assert.equal(fileHash(path), digest, path)
  report.boots.push(label)
  save(join(work, 'result.json'), report)
}
async function prefs(page) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const settings = await window.api.settings.get()
        return [
          (await window.api.theme.getCurrent()).effectiveThemeId,
          settings.editorFontSize,
          settings.editorLineHeight,
          (localStorage.getItem('ycide.recentOpened.v1') || '').includes('标准计算器'),
        ]
      })
    )
    .toEqual(['默认浅色', 17, 23, true])
}
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const current = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('ycide.workbench.skin.v1') || '{}').id)
async function library(page, id) {
  await page.locator('.titlebar-menu-item>button').filter({ hasText: '查看' }).click()
  await page.locator('.titlebar-dropdown:visible').getByRole('menuitem', { name: '皮肤与布局…' }).click()
  const dialog = page.getByRole('dialog', { name: '皮肤与布局' })
  await dialog.locator('[data-skin-id="' + id + '"]').click()
  await expect(dialog.locator('.skin-picture')).toBeVisible()
  return dialog
}
async function apply(page, id) {
  const dialog = await library(page, id)
  const start = performance.now()
  await button(dialog, '预览').click()
  await button(page.locator('.skin-preview'), '保留').click()
  await expect.poll(() => current(page)).toBe(id)
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))
  )
  return Math.round(performance.now() - start)
}
await boot('old', before, async (page) => {
  await page.evaluate(async () => {
    await window.api.settings.save({ editorFontSize: 17, editorLineHeight: 23 })
    await window.api.theme.setCurrent('默认浅色')
    localStorage.setItem('ycide.activityBar.side.v1', 'right')
    localStorage.setItem('ycide.aiPanel.open.v1', 'true')
    localStorage.setItem('ycide.aiPanel.width.v1', '346')
    localStorage.setItem('ycide.output.tabs.placement', 'bottom')
    localStorage.setItem('ycide.editor.tabbar.position', 'top')
  })
  await prefs(page)
})
const backup = join(work, 'backup')
cpSync(profile, backup, { recursive: true })
await boot('upgrade', after, async (page, app) => {
  await prefs(page)
  for (const selector of ['.activity-bar-right', '.output-edge-bottom', '.editor-tabs-top'])
    await expect(page.locator(selector)).toBeVisible()
  await expect.poll(() => page.locator('.ai-panel').evaluate((el) => el.offsetWidth)).toBe(346)
  const active = page.locator('.editor-tab.active')
  const first = await active.textContent()
  await page.keyboard.press('Control+Tab')
  await expect.poll(() => active.textContent()).not.toBe(first)
  await page.keyboard.press('Control+Shift+Tab')
  await expect.poll(() => active.textContent()).toBe(first)
  report.presets = await page.evaluate(async () => {
    const { data } = await window.api.skins.list()
    return Promise.all(
      data.map(async (item) => {
        const id = item.manifest?.id ?? item.id
        if (!(await window.api.skins.read(id)).ok) throw Error('无法读取 ' + id)
        return id
      })
    )
  })
  assert.equal(report.presets.length, 24)
  await page.screenshot({ path: join(work, 'upgraded.png') })
  for (const arch of ['x86', 'x64']) {
    const result = await compile(page, project, arch, undefined, code)
    assert(result.success, JSON.stringify(result))
    const exe = readFileSync(result.outputFile)
    const machine = exe.readUInt16LE(exe.readUInt32LE(60) + 4)
    assert.equal(machine, arch === 'x86' ? 0x14c : 0x8664)
    report.machines.push(machine.toString(16))
  }
  const cdp = await page.context().newCDPSession(page)
  const counters = async () => {
    await page.waitForTimeout(600)
    await cdp.send('HeapProfiler.collectGarbage')
    const dom = await cdp.send('Memory.getDOMCounters')
    const native = await app.evaluate(({ BrowserWindow, screen }) => [
      BrowserWindow.getAllWindows().length,
      ...['display-added', 'display-removed', 'display-metrics-changed'].map((k) => screen.listenerCount(k)),
    ])
    return { ...dom, native }
  }
  await apply(page, classic)
  await apply(page, home)
  report.counters = [await counters()]
  for (let i = 1; i <= 20; i++) {
    report.cycles.push(await apply(page, i % 2 ? classic : home))
    if (i % 10 === 0) report.counters.push(await counters())
  }
  for (const row of report.counters) assert.deepEqual(row.native, report.counters[0].native)
  console.log(report.counters)
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, resolve('docs/skins/minimal.ycskin'))
  const result = await page.evaluate(async () => {
    const incoming = await window.api.skins.pick()
    if (!incoming.ok) return incoming
    return window.api.skins.install(incoming.data.token, 'install')
  })
  assert(result.ok, JSON.stringify(result).slice(0, 200))
  assert(existsSync(installed))
  await apply(page, sample)
})
const saved = readFileSync(installed)
await boot('offline', after, async (page) => {
  await expect.poll(() => current(page)).toBe(sample)
  await expect(page.locator('.layout-warning')).toHaveCount(0)
  assert.deepEqual(readFileSync(installed), saved)
})
const upgraded = join(work, 'upgraded')
cpSync(profile, upgraded, { recursive: true })
await boot('rollback', before, prefs, [], upgraded)
assert.deepEqual(readFileSync(join(upgraded, 'skins', sample + '.ycskin')), saved)
await boot('backup', before, prefs, [], backup)
writeFileSync(installed, 'damaged')
await boot('corrupt', after, async (page) => {
  await expect(page.locator('.layout-warning')).toContainText('已恢复默认界面')
  await expect(page.locator('.activity-bar')).toBeVisible()
  assert.equal(readFileSync(installed, 'utf8'), 'damaged')
})
writeFileSync(installed, saved)
await boot('uninstall', after, async (page) => {
  await apply(page, sample)
  const dialog = await library(page, sample)
  await button(dialog, '卸载').click()
  await button(dialog, '确认卸载').click()
  await expect(dialog).toHaveCount(0)
  assert(!existsSync(installed))
  await expect.poll(() => current(page)).toBe(home)
  await apply(page, classic)
})
async function fallback(page) {
  await expect(page.locator('.layout-warning')).toContainText('已跳过')
  await expect(page.locator('.activity-bar')).toBeVisible()
}
await boot(
  'safe',
  after,
  async (page) => {
    await fallback(page)
    await page.evaluate(() => {
      localStorage.setItem(
        'ycide.workbench.skin.v1',
        JSON.stringify({ id: 'ycide.classic', palette: 'ycide.classic' })
      )
      localStorage.setItem('ycide.workbench.skin.starting.v1', 'ycide.classic')
    })
  },
  ['--safe-skin']
)
await boot('interrupted', after, async (page) => {
  await fallback(page)
  await expect.poll(() => current(page)).toBe(home)
  await page.evaluate(() => {
    localStorage.setItem('ycide.workbench.layout.v1.default', '{')
    localStorage.setItem(
      'ycide.workbench.skin.v1',
      JSON.stringify({ id: 'unavailable.plugin.skin', palette: 'user' })
    )
  })
})
await boot('missing', after, async (page) => {
  await expect(page.locator('.activity-bar')).toBeVisible()
  await expect.poll(() => current(page)).toBe(home)
})
// 只改测试进程对工作区的查询，不改操作系统显示配置。
await boot(
  'displays',
  after,
  async (page, app) => {
    const popup = app.waitForEvent('window', { timeout: 8000 })
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('menu:action', { command: 'window:detach', args: [] })
    )
    const child = await popup
    await expect(child.locator('.editor-floating-header')).toBeVisible()
    const childId = await (await app.browserWindow(child)).evaluate((w) => w.id)
    report.display = await app.evaluate(({ screen, BrowserWindow }, id) => {
      const child = BrowserWindow.fromId(id)
      const displays = screen.getAllDisplays().map((d) => ({ area: d.workArea, scale: d.scaleFactor }))
      const original = screen.getDisplayMatching
      const left = Math.min(...displays.map((d) => d.area.x))
      const area = { x: left - 1366, y: 0, width: 1366, height: 728 }
      const secondary = {
        ...screen.getPrimaryDisplay(),
        id: -123,
        scaleFactor: 1.5,
        bounds: { ...area, height: 768 },
        workArea: area,
      }
      if (child.isMaximized()) child.unmaximize()
      child.setBounds({ x: left - 250, y: 40, width: 1000, height: 650 })
      let placed
      try {
        screen.getDisplayMatching = (rect) => (rect.x < left ? secondary : original.call(screen, rect))
        screen.emit('display-metrics-changed', {}, secondary, ['workArea', 'scaleFactor'])
        placed = child.getBounds()
      } finally {
        screen.getDisplayMatching = original
        screen.emit('display-removed', {}, secondary)
      }
      return { displays, area, placed }
    }, childId)
    const { area, placed } = report.display
    assert(
      placed.x >= area.x - 1 && placed.x + placed.width <= area.x + area.width + 1,
      JSON.stringify(report.display)
    )
    await expect
      .poll(() =>
        app.evaluate(({ screen, BrowserWindow }) =>
          BrowserWindow.getAllWindows().every((win) => {
            const r = win.getBounds(),
              a = screen.getDisplayMatching(r).workArea
            return (
              r.x >= a.x - 1 &&
              r.y >= a.y - 1 &&
              r.x + r.width <= a.x + a.width + 1 &&
              r.y + r.height <= a.y + a.height + 1
            )
          })
        )
      )
      .toBe(true)
    await expect(child.locator('.editor-floating-header')).toBeVisible()
  },
  [],
  join(work, 'display-profile')
)
console.log(report.boots)
