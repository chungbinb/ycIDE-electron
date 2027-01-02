const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const { scene, launch, frame, nativeSize, screenshot, button, popup, edit } = require('./workbench-fixture')

const choice = 'ycide.workbench.skin.v1'
const classic = 'ycide.classic'
const classicChoice = { id: classic, palette: classic }
const key = 'ycide.recentOpened.v1'
const manager = (page) => page.getByRole('dialog', { name: '皮肤与布局' })
const preview = (page) => page.locator('.skin-preview')
const toolbar = (page, id) => page.locator('.skin-toolbar [data-command="' + id + '"]')
const menu = async (page, group, label) => {
  const entry = page.locator('.titlebar-menu-item>button').filter({ hasText: group })
  await entry.click()
  await page.locator('.titlebar-dropdown:visible').getByRole('menuitem', { name: label }).click()
}
const local = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), key)
async function library(page, id = classic) {
  await menu(page, '查看', '皮肤与布局…')
  const dialog = manager(page)
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-skin-id="' + id + '"]').click()
  await expect(dialog.locator('.skin-picture')).toBeVisible()
  return dialog
}
async function start(page, id, colors = 'skin', mode = false) {
  const dialog = await library(page, id)
  await dialog.getByRole('combobox', { name: '配色' }).selectOption(colors)
  if (mode) await dialog.getByRole('checkbox', { name: '保留当前文档模式' }).check()
  await button(dialog, '预览').click()
  await expect(preview(page)).toBeVisible()
}
async function finish(page, keep = true) {
  await button(preview(page), keep ? '保留' : '还原').click()
  await expect(preview(page)).toHaveCount(0)
}
async function apply(page, id = classic, colors = 'skin', mode = false) {
  await start(page, id, colors, mode)
  await finish(page)
  await expect.poll(async () => (await local(page, choice))?.id).toBe(id)
}
async function shot(page, info, name) {
  await page.mouse.move(1, 1)
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await screenshot(page, info, name)
}
const defaultSize = (app) => nativeSize(app, 1412, 1048)

function history(fixture) {
  const entries = [
    'egrid/销售表',
    'deelxregex/订单提取',
    'native-json/JSON解析器',
    'codestyleedit/代码定位',
    'cncalendar/春节和闰月',
    'eimgconverter/图像转换',
    'edatastructure/节点与容器',
  ]
  const projects = entries.map((name) => ({
    type: 'project',
    path: path.resolve(__dirname, '../../examples', name + '.epp'),
    label: path.basename(name) + '.epp',
  }))
  return [
    { type: 'project', path: fixture.project, label: '工作台.epp' },
    ...projects,
    { type: 'file', path: fixture.a, label: '计算.eyc' },
  ]
}
test('经典起始页、真实项目历史、预览和单独换色', async ({}, info) => {
  test.setTimeout(75000)
  const data = scene(info)
  const list = history(data)
  const original = fs.readFileSync(data.project)
  await launch(
    info,
    data,
    async ({ app, page }) => {
      await defaultSize(app)
      await page.evaluate(() => window.api.theme.setCurrent('默认深色'))
      await page.reload()
      await expect(page.locator('.activity-bar')).toBeVisible()
      await shot(page, info, 'modern')
      await library(page)
      await expect(manager(page).locator('.skin-picture img')).toHaveJSProperty('naturalWidth', 1412)
      await shot(page, info, 'manager')
      await closeManager(page)
      await page.evaluate(([key, entries]) => localStorage.setItem(key, JSON.stringify(entries)), [key, list])
      await page.reload()
      await expect(page.getByRole('menuitem', { name: '查看(V)' })).toBeVisible()
      const dialog = await library(page)
      await button(dialog, '预览').click()
      await expect(preview(page)).toBeVisible()
      await expect(page.locator('.skin-welcome')).toBeVisible()
      await expect(page.locator('.recent-open')).toHaveCount(list.length - 1)
      await expect(page.locator('.latest-note')).toContainText('v0.')
      await expect(page.locator('.dock-tabs.dock-bottom').first()).toBeVisible()
      await expect(page.locator('.skin-toolbar')).toBeVisible()
      await expect(toolbar(page, 'file:save')).toBeDisabled()
      await expect(toolbar(page, 'file:newProject')).toHaveAttribute('title', /Ctrl\+Alt\+Shift\+N/)
      await expect(toolbar(page, 'debug:run')).toBeDisabled()
      await expect(page.getByRole('button', { name: '左对齐', exact: true })).toBeDisabled()
      await expect(page.locator('.activity-bar')).toBeHidden()
      await shot(page, info, 'preview')
      await finish(page)
      expect(await local(page, choice)).toEqual(classicChoice)
      await shot(page, info, 'classic-welcome')
      const geometry = await page.evaluate(() => {
        const visible = (selector) => {
          const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect()
          return { x, y, width, height }
        }
        return {
          width: innerWidth,
          height: innerHeight,
          documents: visible('.skin-welcome'),
          output: visible('[data-dock-view="output"]'),
          bar: visible('.skin-toolbar'),
          flow: document.documentElement.style.getPropertyValue('--flow-line-main'),
        }
      })
      fs.writeFileSync(info.outputPath('geometry.json'), JSON.stringify(geometry, null, 2))
      expect(geometry.documents.x / geometry.width).toBeCloseTo(0.21, 1)
      expect(geometry.documents.y).toBeGreaterThan(115)
      expect(geometry.documents.y).toBeLessThan(140)
      expect(geometry.output.width / geometry.width).toBeGreaterThan(0.98)
      expect((geometry.height - geometry.output.y) / geometry.height).toBeCloseTo(0.18, 1)
      expect(geometry.flow.toLowerCase()).toBe('#293d88')
      await page.locator('.welcome-news summary').filter({ hasText: '最近版本更新内容' }).click()
      await expect(page.locator('.local-release').first()).toBeVisible()
      await page.locator('.welcome-news summary').filter({ hasText: '最近版本更新内容' }).click()
      await start(page, classic, 'dark')
      await finish(page)
      await shot(page, info, 'classic-dark')
      await start(page, 'ycide.default', 'keep')
      await expect(page.locator('.activity-bar')).toBeVisible()
      await finish(page, false)
      await expect(page.locator('.skin-welcome')).toBeVisible()
      await page.locator('.recent-actions').getByText('清空').click()
      await button(page, '确认清空').click()
      await expect(page.locator('.recent-open')).toHaveCount(0)
      expect((await local(page, key)).map((x) => x.path)).toEqual([data.a])
      expect(fs.readFileSync(data.project)).toEqual(original)
    },
    { empty: true }
  )
})

test('经典编辑、源码导航、平铺及查看入口', async ({}, info) => {
  test.setTimeout(75000)
  const data = scene(info)
  await launch(info, data, async ({ app, page, command }) => {
    await defaultSize(app)
    await apply(page)
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await shot(page, info, 'first')
    await menu(page, '窗口', '最大化或还原当前文档')
    await shot(page, info, 'classic-editor')
    await expect(page.locator('.skin-navigate select').first()).toHaveValue('0')
    await page.locator('.skin-navigate select').first().selectOption({ label: '乙程序集' })
    await expect(page.locator('.mdi-frame.is-active')).toContainText('计算乙')
    await page.locator('.skin-navigate select').last().selectOption({ label: '校验' })
    await expect(page.locator('.skin-navigate select').last()).toHaveValue('5')
    await toolbar(page, 'window:columns').click()
    await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
    await shot(page, info, 'classic-tiles')
    await frame(page, '主窗').locator('.mdi-caption').dblclick()
    await expect(page.locator('.mdi-frame.is-active .vd-canvas-scroll')).toBeVisible()
    await shot(page, info, 'classic-designer')
    await menu(page, '窗口', '起始页')
    await expect(page.locator('.skin-welcome')).toBeVisible()
    await page.getByText('返回工作台', { exact: false }).click()
    await expect(page.locator('.skin-welcome')).toHaveCount(0)
    await command('view:account')
    await expect(page.locator('.community-panel')).toBeVisible()
    await page.keyboard.press('Escape')
    await menu(page, '查看', '搜索项目')
    await expect(page.locator('.sidebar-tree-search-input:visible').first()).toBeFocused()
  })
})

const AdmZip = require('adm-zip')
const home = 'ycide.default'
const savedLayout = (id) => 'ycide.workbench.layout.v1.skin-' + id
const setPicker = (app, target) =>
  app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
  }, target)
const workbench = async (page) => {
  await page.bringToFront()
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
}
const closeManager = async (page) => {
  await button(manager(page), '关闭对话框').click()
  await expect(manager(page)).toHaveCount(0)
}

async function writeExport(page, app, target, id = classic) {
  const dialog = await library(page, id)
  await setPicker(app, target)
  await button(dialog, '导出…').click()
  await expect(dialog.getByRole('status')).toContainText('已导出')
  await closeManager(page)
  return new AdmZip(target)
}
async function importAndConfirm(page, app, target, which = '确认安装') {
  const dialog = await library(page, home)
  await setPicker(app, target)
  await button(dialog, '导入皮肤包…').click()
  await button(dialog, which).click()
  await expect(dialog.getByRole('status')).toContainText(/已安装|已升级/)
  await closeManager(page)
}
function packageFor(base, dest, id = 'samples.test', version = '1.0.0', mutate = () => {}) {
  const archive = new AdmZip(base)
  const manifest = JSON.parse(archive.readAsText('manifest.json'))
  Object.assign(manifest, { id, name: '第二套布局', version, author: '本地测试' })
  archive.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)))
  mutate(archive)
  archive.writeZip(dest)
}

test('皮肤包导入导出、冲突、升级、损坏恢复、修复与卸载', async ({}, info) => {
  test.setTimeout(110000)
  const data = scene(info)
  const id = 'samples.test'
  const base = info.outputPath('易语言经典.ycskin')
  const pack = info.outputPath('本地布局.ycskin')
  let installed = ''
  await launch(info, data, async ({ page, app }) => {
    const zip = await writeExport(page, app, base)
    expect(JSON.parse(zip.readAsText('manifest.json')).id).toBe(classic)
    expect(zip.getEntries().length).toBe(10)
    expect(zip.readFile('preview.png')).toEqual(
      fs.readFileSync(path.resolve(__dirname, '../../src/shared/skins/ycide.classic/preview.png'))
    )
    expect(zip.readAsText('layout.json')).not.toContain('工作台')
    const dialog = await library(page, classic)
    await expect(button(dialog, '卸载')).toHaveCount(0)
    await button(dialog, '导入皮肤包…').click()
    await expect(dialog).toContainText('内置皮肤只读')
    await dialog.getByRole('textbox', { name: '副本名称' }).fill('个人副本')
    await button(dialog, '保存副本').click()
    await expect(dialog.locator('.skin-heading')).toContainText('个人副本')
    await button(dialog, '另存副本').click()
    await dialog.getByRole('textbox', { name: '副本名称' }).fill('个人副本')
    await button(dialog, '保存副本').click()
    await expect(dialog.getByRole('status')).toContainText('已有同名')
    await button(dialog, '取消').click()
    await button(dialog, '卸载').click()
    await button(dialog, '确认卸载').click()
    await closeManager(page)
    const custom = (archive) => {
      const update = (file, patch) =>
        archive.updateFile(
          file + '.json',
          Buffer.from(JSON.stringify({ ...JSON.parse(archive.readAsText(file + '.json')), ...patch }))
        )
      update('layout', { documents: 'tabs', showActivity: true, activity: 'right', toolbar: 'bottom' })
      update('windows', { buttons: 'left', showTabs: true })
      update('menus', { order: ['view', 'file', 'window'], extra: { view: ['file:save'] } })
      update('toolbars', { rows: [['file:save', '|', 'view:ai', 'view:skins', '|', 'targets']] })
      update('theme', { base: '缺失的个人主题' })
      update('style', { icons: { 'file:save': 'icons/save.png' } })
      archive.addFile(
        'icons/save.png',
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64'
        )
      )
    }
    packageFor(base, pack, id, '1.0.0', custom)
    await importAndConfirm(page, app, pack)
    await apply(page, id)
    await expect(page.locator('.layout-warning')).toContainText('关联主题')
    await button(page, '知道了').click()
    await expect(toolbar(page, 'file:save').locator('img')).toHaveJSProperty('naturalWidth', 1)
    await expect(page.locator('.titlebar-menu-item>button').first()).toHaveText('V.查看')
    await expect(page.locator('.activity-bar-right')).toBeVisible()
    await expect(page.locator('.editor-tab:visible')).toHaveCount(3)
    await expect(page.locator('.skin-toolbar')).toBeVisible()
    const boxes = await page.evaluate(() =>
      ['.titlebar-controls', '.titlebar-icon', '.app-body', '.toolbar'].map((s) => {
        const { x, y } = document.querySelector(s).getBoundingClientRect()
        return { x, y }
      })
    )
    expect(boxes[0].x).toBeLessThan(boxes[1].x)
    expect(boxes[3].y).toBeGreaterThan(boxes[2].y)
    installed = path.join(await app.evaluate(({ app }) => app.getPath('userData')), 'skins', id + '.ycskin')
    expect(path.resolve(installed).toLowerCase()).toBe(
      path.resolve(data.profile, 'skins', id + '.ycskin').toLowerCase()
    )
    const old = fs.readFileSync(installed)
    packageFor(base, pack, id, '1.1.0', (archive) => archive.addFile('index.html', Buffer.from('<b>bad</b>')))
    await setPicker(app, pack)
    await library(page, id)
    await button(dialog, '导入皮肤包…').click()
    await expect(dialog.getByRole('status')).toContainText('未允许')
    expect(fs.readFileSync(installed)).toEqual(old)
    await closeManager(page)
    packageFor(base, pack, id, '1.1.0', (zip) => {
      custom(zip)
      zip.updateFile(
        'theme.json',
        Buffer.from(
          JSON.stringify({
            base: '默认浅色',
            gradients: {
              base: { type: 'linear-right', enabled: true, secondColors: { '--titlebar-bg': '#c2daf1' } },
            },
            flowLine: {
              mode: 'single',
              single: { mainColor: '#3256DE' },
              multi: {
                mainColor: '#024688',
                depthHueStep: 8,
                depthSaturationStep: -4,
                depthLightnessStep: 3,
              },
            },
          })
        )
      )
      zip.updateFile('toolbars.json', Buffer.from(JSON.stringify({ rows: [['view:ai', 'targets']] })))
    })
    await importAndConfirm(page, app, pack, '确认升级')
    expect(JSON.parse(new AdmZip(installed).readAsText('manifest.json')).version).toBe('1.1.0')
    expect((await local(page, choice)).version).toBe('1.0.0')
    await start(page, id)
    await expect(toolbar(page, 'file:save')).toHaveCount(0)
    const appearance = await page.evaluate(() =>
      ['--titlebar-bg-gradient', '--flow-line-main'].map((k) =>
        document.documentElement.style.getPropertyValue(k)
      )
    )
    expect(appearance[0]).toContain('linear-gradient')
    expect(appearance[1].toLowerCase()).toBe('#3256de')
    await finish(page, false)
    await expect(toolbar(page, 'file:save')).toBeVisible()
  })
  await launch(
    info,
    data,
    async ({ page }) => {
      await expect(toolbar(page, 'file:save')).toBeVisible()
      expect((await local(page, choice)).version).toBe('1.0.0')
      const dialog = await library(page, id)
      await expect(dialog.locator('.skin-heading')).toContainText('v1.1.0')
      await expect(dialog.locator('[data-skin-id="' + id + '"]')).toContainText('使用中 v1.0.0')
      await button(dialog, '预览').click()
      await finish(page)
      expect((await local(page, choice)).version).toBe('1.1.0')
      await expect(toolbar(page, 'file:save')).toHaveCount(0)
      fs.writeFileSync(installed, '损坏的本地副本')
    },
    { restoredSkin: true }
  )
  await launch(info, data, async ({ page }) => {
    await expect(page.locator('.layout-warning')).toContainText('已恢复默认界面')
    await expect(page.locator('.activity-bar')).toBeVisible()
    await button(page, '知道了').click()
    await menu(page, '查看', '皮肤与布局…')
    const dialog = manager(page)
    await dialog.locator('[data-skin-id="' + id + '"]').click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(button(dialog, '预览')).toBeDisabled()
    await button(dialog, '修复').click()
    await button(dialog, '确认修复').click()
    await expect(dialog.locator('.skin-heading')).toContainText('v1.0.0')
    await closeManager(page)
    await apply(page, id)
    await library(page, id)
    await button(dialog, '卸载').click()
    await button(dialog, '确认卸载').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.skin-toolbar')).toHaveCount(0)
    expect(fs.existsSync(installed)).toBe(false)
    expect(fs.existsSync(pack)).toBe(true)
    expect((await local(page, choice)).id).toBe(home)
  })
})

test('切换中继续编辑、输入法保护、取消、异常和真实倒计时', async ({}, info) => {
  test.setTimeout(75000)
  const data = scene(info)
  await launch(info, data, async ({ page, command }) => {
    const before = fs.readFileSync(data.a)
    const dialog = await library(page)
    await page.evaluate(() => window.dispatchEvent(new CompositionEvent('compositionstart')))
    await button(dialog, '预览').click()
    await expect(button(dialog, '预览')).toBeDisabled()
    await expect(preview(page)).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new CompositionEvent('compositionend')))
    await expect(preview(page)).toBeVisible()
    const a = frame(page, '甲组')
    await edit(a, '计算甲', '预览改名')
    await expect(page.locator('.titlebar-title')).toContainText('工作台')
    await expect(page.locator('.titlebar-title')).toContainText('*')
    await expect(page.locator('.skin-navigate select').last()).toContainText('预览改名')
    await finish(page, false)
    await expect(page.locator('.eyc-table-editor')).toContainText('预览改名')
    expect(await local(page, choice)).toBe(null)
    expect(await local(page, savedLayout(classic))).toBe(null)
    await command('edit:undo')
    await expect(page.locator('.eyc-table-editor')).toContainText('计算甲')
    await command('edit:redo')
    await expect(page.locator('.eyc-table-editor')).toContainText('预览改名')
    await start(page, classic)
    await page.evaluate(() => window.dispatchEvent(new Event('error')))
    await expect(preview(page)).toHaveCount(0)
    await expect(page.locator('.layout-warning')).toContainText('异常')
    await button(page, '知道了').click()
    const time = Date.now()
    await start(page, classic)
    await edit(frame(page, '甲组'), '预览改名', '等待超时')
    await command('window:layout')
    const layout = page.getByRole('dialog', { name: '布局与面板' })
    await expect(layout).toBeVisible()
    await expect(preview(page)).toContainText('等待还原', { timeout: 26500 })
    await expect(layout).toBeVisible()
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await button(layout, '关闭对话框').click()
    await expect(preview(page)).toHaveCount(0)
    expect(Date.now() - time).toBeGreaterThan(19000)
    await expect(page.locator('.eyc-table-editor')).toContainText('等待超时')
    expect(fs.readFileSync(data.a)).toEqual(before)
    expect(await local(page, choice)).toBe(null)
    await command('file:save')
    await expect.poll(() => fs.readFileSync(data.a, 'utf8')).toContain('等待超时')
  })
})

test('确认重启、未确认退出、安全启动和异常启动标记', async ({}, info) => {
  test.setTimeout(75000)
  const data = scene(info)
  await launch(info, data, async ({ page }) => {
    await apply(page, classic, 'skin', true)
    await expect(page.locator('.editor-tab:visible')).toHaveCount(3)
    await menu(page, '窗口', /多文档模式/)
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await toolbar(page, 'window:columns').click()
    await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
    await page.locator('#output-tab-compile').click()
    expect((await local(page, savedLayout(classic))).outputTab).toBe('compile')
    await start(page, home)
    expect(await local(page, choice)).toEqual(classicChoice)
  })
  await launch(
    info,
    data,
    async ({ page }) => {
      await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
      await expect(page.locator('#output-tab-compile')).toHaveAttribute('aria-selected', 'true')
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('ycide.workbench.skin.starting.v1')))
        .toBe('')
      expect(await local(page, choice)).toEqual(classicChoice)
    },
    { restoredSkin: true }
  )
  await launch(
    info,
    data,
    async ({ page }) => {
      await expect(page.locator('.layout-warning')).toContainText('已跳过')
      await expect(page.locator('.activity-bar')).toBeVisible()
      await page.evaluate(
        ([key, value]) => {
          localStorage.setItem(key, JSON.stringify(value))
          localStorage.setItem('ycide.workbench.skin.starting.v1', value.id)
        },
        [choice, classicChoice]
      )
    },
    { safeSkin: true }
  )
  await launch(info, data, async ({ page }) => {
    await expect(page.locator('.layout-warning')).toContainText('已跳过')
    await expect(page.locator('.activity-bar')).toBeVisible()
    expect((await local(page, choice)).id).toBe(home)
  })
})

function showcase(info) {
  const src = path.resolve(__dirname, '../../examples/standard-calculator')
  const projectDir = info.outputPath('标准计算器')
  const profile = info.outputPath('示例设置')
  for (const folder of [profile, projectDir]) fs.mkdirSync(folder, { recursive: true })
  const copy = (name) => {
    const dest = path.join(projectDir, name)
    fs.copyFileSync(path.join(src, name), dest)
    return dest
  }
  const project = copy('标准计算器.epp'),
    form = copy('_启动窗口.efw'),
    file = copy('_启动窗口.eyc')
  fs.writeFileSync(
    path.join(projectDir, '.ycide-session.json'),
    JSON.stringify({ openTabs: [file, form], activeTabPath: file })
  )
  return { project, profile, file, form }
}
const rootColor = (page, token = '--bg-primary') =>
  page.evaluate(
    (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim().toLowerCase(),
    token
  )
async function maximize(page) {
  const active = page.locator('.mdi-frame.is-active')
  await expect(active).toBeVisible()
  if ((await active.getAttribute('data-maximized')) !== 'true')
    await active.locator('.mdi-caption').dblclick()
  await expect(active).toHaveAttribute('data-maximized', 'true')
  await expect(page.locator('.skin-document-buttons')).toBeVisible()
}

test('计算器示例的经典表格、设计器、平铺和独立 AI 窗口', async ({}, info) => {
  test.setTimeout(80000)
  const data = showcase(info)
  const before = fs.readFileSync(data.form)
  await launch(
    info,
    data,
    async ({ app, page, command }) => {
      await defaultSize(app)
      await apply(page)
      await maximize(page)
      const selected = page.locator('.mdi-frame.is-active')
      await expect(selected.locator('.eyc-table-editor')).toBeVisible()
      await expect(selected.locator('.eyc-minimap,.eyc-var-panel,.eyc-var-panel-collapsed')).toHaveCount(0)
      await expect(page.locator('.titlebar-title')).toContainText('标准计算器')
      await selected.locator('.eyc-code-line').filter({ hasText: '暂存数' }).first().click()
      await expect(page.locator('.skin-navigate select').last()).toHaveValue('4')
      await shot(page, info, 'classic-editor')
      await command('window:layout')
      const layout = page.getByRole('dialog', { name: '布局与面板' })
      await layout.getByLabel('显示小地图').check()
      await layout.getByLabel('显示变量摘要').check()
      await button(layout, '完成').click()
      await expect(selected.locator('.eyc-minimap')).toBeVisible()
      await expect(selected.locator('.eyc-var-panel,.eyc-var-panel-collapsed')).toBeVisible()
      await command('window:layout')
      await layout.getByLabel('显示小地图').uncheck()
      await layout.getByLabel('显示变量摘要').uncheck()
      await button(layout, '完成').click()
      await toolbar(page, 'window:columns').click()
      const design = page.locator('.mdi-frame').filter({ has: page.locator('.vd-control') })
      const control = (name) => design.locator('.vd-control[aria-label="' + name + '"]')
      const plus = control('清除全部')
      await expect(plus).toBeVisible()
      await plus.click()
      await page.locator('[data-dock-tab=property]').click()
      await expect(plus).toHaveClass(/vd-control-selected/)
      await button(design, '缩放到适应窗口').click()
      await shot(page, info, 'classic-tiles')
      await maximize(page)
      await expect(plus).toHaveClass(/vd-control-selected/)
      await shot(page, info, 'classic-designer')
      const coords = () =>
        design
          .locator('.vd-control')
          .evaluateAll((items) =>
            items.map((e) => [
              e.getAttribute('aria-label'),
              e.offsetLeft,
              e.offsetTop,
              e.offsetWidth,
              e.offsetHeight,
            ])
          )
      const baseline = await coords()
      expect(baseline.length).toBeGreaterThan(15)
      await start(page, home, 'keep')
      await expect(page.locator('.activity-bar')).toBeVisible()
      expect(await rootColor(page)).toBe('#efefef')
      await finish(page, false)
      await expect(plus).toHaveClass(/vd-control-selected/)
      expect(await coords()).toEqual(baseline)
      await control('百分比').click()
      await control('清除输入').click({ modifiers: ['Shift'] })
      await expect(page.locator('.skin-design-tools [aria-label="左对齐"]')).toBeEnabled()
      await expect(page.locator('.skin-design-tools [aria-label="水平等距"]')).toBeDisabled()
      const left = (label) => control(label).evaluate((element) => element.offsetLeft)
      const firstLeft = await left('百分比')
      expect(await left('清除输入')).toBeGreaterThan(firstLeft)
      await page.locator('.skin-design-tools [aria-label="左对齐"]').click()
      await expect.poll(() => left('清除输入')).toBe(firstLeft)
      await command('edit:undo')
      await expect.poll(coords).toEqual(baseline)
      await control('百分比').click()
      await control('清除输入').click({ modifiers: ['Shift'] })
      await control('退格').click({ modifiers: ['Shift'] })
      await page.locator('.skin-design-tools [aria-label="水平等距"]').click()
      await expect.poll(coords).not.toEqual(baseline)
      await command('edit:undo')
      await expect.poll(coords).toEqual(baseline)
      expect(fs.readFileSync(data.form)).toEqual(before)
      await menu(page, '查看', 'AI 助手')
      const input = page.getByLabel('聊天输入')
      await input.fill('请解释标准计算器中“清除输入”和“清除全部”的区别。')
      const ai = await popup(app, () => page.locator('.ai-window-action').click())
      await expect(ai.getByLabel('聊天输入')).toHaveValue(/请解释标准计算器/)
      await expect(ai.locator('html')).toHaveClass(/skin-bevel/)
      await shot(ai, info, 'classic-ai')
      const initial = await ai.evaluate(() => [screenX, screenY, outerWidth, outerHeight])
      await workbench(page)
      await command('theme:apply', '默认深色')
      await expect.poll(() => rootColor(ai)).not.toBe('#efefef')
      await expect.poll(() => rootColor(ai)).toBe(await rootColor(page))
      await expect(ai.locator('html')).toHaveClass(/skin-bevel/)
      await expect(plus).toBeVisible()
      expect(await coords()).toEqual(baseline)
      expect(await ai.evaluate(() => [screenX, screenY, outerWidth, outerHeight])).toEqual(initial)
      await start(page, home)
      await expect(ai.locator('html')).not.toHaveClass(/skin-bevel/)
      await finish(page, false)
      await expect(ai.locator('html')).toHaveClass(/skin-bevel/)
      await expect(ai.getByLabel('聊天输入')).toHaveValue(/请解释标准计算器/)
      await ai.locator('.ai-window-action').click()
      await expect.poll(() => ai.isClosed()).toBe(true)
      if (!(await input.isVisible())) await menu(page, '查看', 'AI 助手')
      await expect(input).toHaveValue(/请解释标准计算器/)
      expect(fs.readFileSync(data.form)).toEqual(before)
    },
    { expectedTabs: 2 }
  )
})

for (const [arch, gui, panels] of [
  ['x86', false],
  ['x64', false],
  ['x86', true],
  ['x64', true],
  ['x64', false, true],
])
  test(
    (panels ? 'SK8 多面板断点和调用表 ' : '经典工具栏编译和调试 ') + arch + (gui ? ' 窗口工程' : ''),
    async ({}, info) => {
      const caller = gui ? '__启动窗口_创建完毕' : '_启动子程序'
      test.setTimeout(115000)
      const dir = info.outputPath('订单计算')
      const profile = info.outputPath('调试设置')
      for (const folder of [profile, dir]) fs.mkdirSync(folder, { recursive: true })
      const project = path.join(dir, '订单计算.epp')
      const file = path.join(dir, '订单处理.eyc')
      if (gui) {
        const form = JSON.parse(
          fs.readFileSync(path.resolve('tests/fixtures/compiler-matrix/window/_启动窗口.efw'), 'utf8')
        )
        fs.writeFileSync(
          path.join(dir, '_启动窗口.efw'),
          JSON.stringify({ ...form, sourceFile: '订单处理.eyc' })
        )
      }
      fs.writeFileSync(
        project,
        'ProjectName=订单计算\nCompiler=ycide.native\nOutputType=' +
          (gui ? 'WindowsApp\nUiProvider=ycide.krnln.win32\nFile=EFW|_启动窗口.efw|0' : 'WindowsConsole') +
          '\nPlatform=' +
          arch +
          '\nFile=EYC|订单处理.eyc|1\n'
      )
      fs.writeFileSync(
        file,
        [
          '.版本 2',
          '.程序集 订单处理',
          '.子程序 ' + caller + (gui ? '' : ', 整数型'),
          '.局部变量 数量, 整数型',
          '.局部变量 单价, 整数型',
          '.局部变量 金额, 整数型',
          '数量 ＝ 12',
          '单价 ＝ 35',
          '金额 ＝ 计算金额 (数量, 单价)',
          gui ? '销毁 ()' : '返回 (0)',
          '.子程序 计算金额, 整数型',
          '.参数 件数, 整数型',
          '.参数 价格, 整数型',
          '.局部变量 小计, 整数型',
          '.局部变量 优惠, 整数型',
          '小计 ＝ 价格 × 件数',
          '优惠 ＝ 0',
          '.如果真 (小计 ≥ 300)',
          '    优惠 ＝ 20',
          '.如果真结束',
          '返回 (小计 － 优惠)',
        ].join('\n')
      )
      fs.writeFileSync(
        path.join(dir, '.ycide-session.json'),
        JSON.stringify({ openTabs: [file], activeTabPath: file })
      )
      await launch(
        info,
        { profile, project },
        async ({ app, page, command }) => {
          await defaultSize(app)
          await apply(page, panels ? 'ycide.panels' : classic)
          if (!panels) await maximize(page)
          const archSelect = page.getByRole('combobox', { name: '目标架构' })
          await expect(archSelect).toHaveValue(arch)
          await expect(toolbar(page, 'debug:run')).toBeEnabled({ timeout: 30000 })
          await expect(toolbar(page, 'debug:stepOver')).toBeDisabled()
          // 先在实际源码中引入诊断，验证固定页与错误定位，再修复并进入调试。
          const badRow = page.locator('[data-line-index="6"] .eyc-code-line').first()
          const replaceLine = async (text) => {
            await badRow.dblclick()
            const input = badRow.locator('.eyc-inline-input')
            await expect(input).toBeFocused()
            // 表格在挂载后的下一帧恢复光标，等它完成再全选替换。
            await input.evaluate(
              () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            )
            await input.selectText()
            await page.keyboard.insertText(text)
            await expect(input).toHaveValue(text)
          }
          await replaceLine('未定义的测试命令 ()')
          await page.locator('.output-pin').click()
          await page.locator('#output-tab-search1').click()
          await expect(page.locator('.output-alert')).toBeVisible()
          await toolbar(page, 'debug:run').click()
          await expect(page.locator('#output-tab-search1')).toHaveAttribute('aria-selected', 'true')
          await page.locator('.output-alert').click()
          await page.locator('.output-problem-row').first().click()
          await expect(page.locator('[data-line-index="6"].highlight-flash')).toBeVisible()
          await replaceLine('数量 = 12')
          await page.locator('.output-pin').click()
          await expect(page.locator('#output-tab-problems')).toHaveText('问题')
          await page.locator('.eyc-code-line').filter({ hasText: '返回' }).last().click()
          await toolbar(page, 'debug:toggleBreakpoint').click()
          await expect(page.locator('.eyc-breakpoint-dot.active')).toHaveCount(1)
          const splitter = page.locator('.dock-divider.output-resizer:visible').last()
          await require('./workbench-fixture').drag(page, splitter, 0, -222)
          await toolbar(page, 'debug:run').click()
          const panel = page.locator('#output-panel-debug')
          await expect(panel).toContainText(caller, { timeout: 30000 })
          await expect(panel).toContainText('计算金额')
          await expect(panel).toContainText('420')
          await expect(toolbar(page, 'debug:stepOver')).toBeEnabled()
          await expect(toolbar(page, 'debug:run')).toHaveAttribute('aria-label', '继续运行')
          await expect(toolbar(page, 'debug:run')).toBeEnabled()
          const build = path.join(dir, 'build', 'native', 'windows-' + arch)
          // 窗口工程还会部署 yc-core-host.exe，只核对工程生成的目标程序。
          const bytes = fs.readFileSync(path.join(build, '订单计算.exe'))
          expect(bytes.readUInt16LE(bytes.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
          await panel.getByPlaceholder('例如 表[2] + 点.横').fill('小计 - 优惠')
          await panel.getByText('添加监视').click()
          await expect(panel.locator('.debug-tools')).toContainText('400')
          await panel.evaluate((el) => {
            el.scrollTop = 0
          })
          await shot(page, info, (panels ? 'panels-debug-' : 'classic-debug-') + arch)
          await start(page, home, 'keep')
          await finish(page, false)
          await expect(panel.locator('.debug-tools')).toContainText('400')
          await page.locator('#output-tab-stack').click()
          const frames = page.locator('#output-panel-stack button')
          await expect(frames).toHaveCount(2)
          await frames.last().click()
          await expect(frames.last()).toHaveAttribute('aria-pressed', 'true')
          await page.locator('#output-tab-watch').click()
          await expect(page.locator('#output-panel-watch')).not.toContainText('400')
          await page.locator('#output-tab-stack').click()
          await frames.first().click()
          await expect(frames.first()).toHaveAttribute('aria-pressed', 'true')
          await page.locator('#output-tab-variables').click()
          await expect(page.locator('#output-panel-variables')).toContainText('420')
          await page.locator('#output-tab-conditions').click()
          await expect(page.locator('#output-panel-conditions input').first()).toBeVisible()
          await page.locator('#output-tab-watch').click()
          await expect(page.locator('#output-panel-watch')).toContainText('400')
          await page.locator('.output-pin').click()
          if (arch === 'x86') await toolbar(page, 'debug:stop').click()
          else await toolbar(page, 'debug:run').click()
          await expect(toolbar(page, 'debug:stop')).toBeDisabled()
          await expect(toolbar(page, 'debug:stepInto')).toBeDisabled()
          await expect(page.locator('#output-panel-watch')).toContainText('等待暂停')
          await expect(page.locator('#output-panel-watch')).not.toContainText('400')
          const settings = await popup(app, () => command('tools:settings'))
          const compiler = 'select[title^="默认编译器"]'
          await settings.locator(compiler).selectOption('ycide.zig')
          await settings.locator('.settings-btn-primary').click()
          await expect.poll(() => settings.isClosed()).toBe(true)
          await workbench(page)
          const reopened = await popup(app, () => command('tools:settings'))
          await expect(reopened.locator(compiler)).toHaveValue('ycide.zig')
          expect(fs.readFileSync(project, 'utf8')).toContain('Compiler=ycide.native')
          await reopened.close()
        },
        { expectedTabs: 1 }
      )
    }
  )

test('动态命令、窄窗口溢出、分离编辑器与设置窗口同步', async ({}, info) => {
  test.setTimeout(80000)
  const data = scene(info)
  await launch(info, data, async ({ app, page, command }) => {
    await defaultSize(app)
    const editor = await popup(app, () => command('window:detach'))
    await expect(editor.locator('.eyc-table-editor')).toBeVisible()
    await edit(editor, '计算甲', '窗口草稿')
    await workbench(page)
    const settings = await popup(app, () => command('tools:settings'))
    await expect(settings.locator('.settings-dialog')).toBeVisible()
    await workbench(page)
    const positions = async () =>
      Promise.all(
        [editor, settings].map((p) => p.evaluate(() => [screenX, screenY, outerWidth, outerHeight]))
      )
    const before = await positions()
    await apply(page)
    for (const p of [editor, settings]) {
      await expect(p.locator('html')).toHaveClass(/skin-bevel/)
      expect(await rootColor(p)).toBe('#efefef')
    }
    expect(await positions()).toEqual(before)
    await expect(editor.locator('.eyc-table-editor')).toContainText('窗口草稿')
    await command('theme:apply', '默认深色')
    for (const p of [editor, settings]) await expect.poll(() => rootColor(p)).not.toBe('#efefef')
    expect(await positions()).toEqual(before)
    await settings.close()
    await workbench(page)
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.debug', false))
    await expect(toolbar(page, 'debug:run')).toHaveCount(0)
    await expect(page.locator('.titlebar-menu-item>button').filter({ hasText: 'R.运行' })).toHaveCount(0)
    await expect(toolbar(page, 'pause')).toHaveCount(0)
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.debug', true))
    await expect(toolbar(page, 'debug:run')).toBeVisible()
    await nativeSize(app, 720, 625)
    await page.setViewportSize({ width: 720, height: 625 })
    const overflow = button(page, '更多工具')
    await expect(overflow).toBeVisible()
    await overflow.click()
    await expect(page.getByLabel('目标架构', { exact: true })).toBeVisible()
    await page.getByLabel('目标架构', { exact: true }).selectOption('x86')
    await expect(page.getByLabel('目标架构', { exact: true })).toHaveValue('x86')
    await overflow.click()
    await menu(page, '窗口', '恢复 ycIDE 默认界面')
    await expect.poll(() => editor.isClosed()).toBe(true)
    await expect(page.locator('.activity-bar')).toBeVisible()
    await expect(page.locator('.eyc-table-editor')).toContainText('窗口草稿')
    expect((await local(page, choice)).id).toBe(home)
  })
})

test('主题草稿可继续、放弃和保存，取消预览后恢复原配色', async ({}, info) => {
  test.setTimeout(65000)
  const data = scene(info)
  const {
    openThemeManager,
    setColorTokenByLabel,
    themeListItem,
    acceptNextDialog,
  } = require('./helpers/theme-token-coverage-fixtures')
  await launch(info, data, async ({ page, app, command }) => {
    const draft = async (value) => {
      await openThemeManager({ window: page })
      await setColorTokenByLabel(page, '基础文本/背景-主文本', value)
      await expect.poll(() => rootColor(page, '--text-primary')).toBe(value)
    }
    const decide = (decision) =>
      page.evaluate((d) => {
        window.__ycideTestThemeDraftCloseDecision = async (intent) => {
          window.__decisions = [...(window.__decisions || []), intent]
          return d
        }
      }, decision)
    const current = () => page.evaluate(async () => (await window.api.theme.getCurrent()).effectiveThemeId)
    await command('theme:apply', '默认深色')
    await expect.poll(current).toBe('默认深色')
    const before = await rootColor(page, '--text-primary')
    await draft('#563498')
    await decide('continue')
    const dialog = await library(page)
    await button(dialog, '预览').click()
    await expect.poll(() => page.evaluate(() => window.__decisions)).toEqual(['close-button'])
    await expect(preview(page)).toHaveCount(0)
    expect(await rootColor(page, '--text-primary')).toBe('#563498')
    await decide('discard')
    if (!(await dialog.isVisible())) await library(page)
    await button(dialog, '预览').click()
    await expect(preview(page)).toBeVisible()
    await finish(page, false)
    expect(await rootColor(page, '--text-primary')).toBe(before)
    expect(await current()).toBe('默认深色')
    await draft('#1a3456')
    await decide('save')
    await start(page, classic)
    await finish(page, false)
    const saved = await current()
    expect(saved).not.toBe('默认深色')
    expect(await rootColor(page, '--text-primary')).toBe('#1a3456')
    const theme = () => page.evaluate((name) => window.api.theme.load(name), saved)
    const original = await theme()
    await apply(page)
    expect(await current()).toBe(saved)
    expect(await theme()).toEqual(original)
    expect(await rootColor(page, '--text-primary')).toBe('#141414')
    // 用真实主题 IO 和菜单验证皮肤、主题的配置边界。只替换系统的文件选择框。
    await command('tools:themeManager')
    const renamed = '工作台配色'
    const target = info.outputPath('工作台配色.ycide-theme.json')
    const context = async (theme) => {
      await themeListItem(page, theme).first().click({ button: 'right' })
      await expect(page.locator('.theme-manager-context-menu')).toBeVisible()
    }
    await context(saved)
    await button(page, '重命名').click()
    const rename = page.locator('.theme-manager-list-rename-input')
    await rename.fill(renamed)
    await rename.press('Enter')
    await expect.poll(current).toBe(renamed)
    await setPicker(app, target)
    await context(renamed)
    await button(page, '导出主题').click()
    await expect.poll(() => fs.existsSync(target)).toBe(true)
    const exported = fs.readFileSync(target, 'utf8')
    expect(JSON.parse(exported).theme.colors['--text-primary'].toLowerCase()).toBe('#1a3456')
    await context(renamed)
    acceptNextDialog(page)
    await button(page, '删除主题').click()
    await expect(themeListItem(page, renamed)).toHaveCount(0)
    await expect.poll(() => rootColor(page, '--text-primary')).toBe('#141414')
    await context('默认浅色')
    await button(page, '导入主题').click()
    await button(page, '确认导入').click()
    await button(page, '保持当前').click()
    await expect(themeListItem(page, renamed)).toBeVisible()
    await start(page, classic, 'keep')
    await expect.poll(() => rootColor(page, '--text-primary')).toBe('#141414')
    await command('tools:themeManager')
    await expect(page.getByText('请先保留或还原皮肤，再编辑主题。')).toBeVisible()
    await finish(page)
    await command('theme:apply', renamed)
    await expect.poll(() => rootColor(page, '--text-primary')).toBe('#1a3456')
    expect(fs.readFileSync(target, 'utf8')).toBe(exported)
    expect((await local(page, choice)).palette).toBe('user')
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
  })
})

test('本地起始页的打开、新建、失效记录与重新打开', async ({}, info) => {
  test.setTimeout(60000)
  const data = scene(info)
  await launch(
    info,
    data,
    async ({ app, page }) => {
      // 模拟已经授权、随后被删除的项目。未授权路径应保持“未知”，不自动探测。
      const missing = path.join(data.profile, '失效.epp')
      await page.evaluate(
        ([key, values]) => localStorage.setItem(key, JSON.stringify(values)),
        [key, [{ type: 'project', path: missing, label: '不存在的项目' }, ...history(data)]]
      )
      await page.reload()
      await apply(page)
      const welcome = page.locator('.skin-welcome')
      await expect(welcome.locator('li.missing')).toHaveCount(1)
      await button(welcome, '移除 不存在的项目').click()
      await expect(welcome.locator('li.missing')).toHaveCount(0)
      expect((await local(page, key)).some((i) => i.path === missing)).toBe(false)
      await button(welcome, '新建…').click()
      await expect(page.getByText('新建项目', { exact: true }).first()).toBeVisible()
      await page.keyboard.press('Escape')
      if (await page.getByText('新建项目', { exact: true }).first().isVisible())
        await button(page, '取消').last().click()
      await setPicker(app, data.project)
      await button(welcome, '打开…').click()
      await expect(page.locator('.mdi-frame')).toHaveCount(3)
      await expect(welcome).toHaveCount(0)
      await edit(frame(page, '甲组'), '计算甲', '重开未保存')
      await menu(page, '窗口', '起始页')
      await expect(welcome).toBeVisible()
      await welcome.locator('.recent-open').filter({ hasText: '工作台' }).click()
      await expect(welcome).toHaveCount(0)
      await expect(page.locator('.mdi-frame')).toHaveCount(3)
      await expect(frame(page, '甲组')).toContainText('重开未保存')
      expect(fs.readFileSync(data.a, 'utf8')).toContain('计算甲')
    },
    { empty: true }
  )
})

test('经典界面的 Git 表格差异、安全重命名、模块和支持库查看器', async ({}, info) => {
  test.setTimeout(70000)
  const data = scene(info)
  const root = path.dirname(data.project)
  const git = (...args) =>
    require('node:child_process').execFileSync('git', args, {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: info.outputPath('isolated.gitconfig'),
        GIT_CONFIG_NOSYSTEM: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  fs.mkdirSync(path.join(root, 'modules'), { recursive: true })
  fs.writeFileSync(
    path.join(root, 'modules/报价.ycm'),
    '.模块版本 1\n.子程序 查询单价, 整数型, 公开\n返回 (42)'
  )
  fs.appendFileSync(data.project, 'Module=modules/报价.ycm\n')
  const name = '甲组/计算.eyc'
  const base = [
    '.版本 2',
    '.程序集 订单处理',
    '.子程序 计算金额, 整数型, 公开',
    '.局部变量 数量, 整数型',
    '数量 ＝ 5',
    '返回 (数量 × 查询单价 ())',
  ].join('\n')
  fs.writeFileSync(data.a, base)
  git('init', '-b', 'main')
  git('add', '--', name)
  git('-c', 'user.name=ycIDE', '-c', 'user.email=unused@example.invalid', 'commit', '-m', '本地测试')
  fs.writeFileSync(data.a, base.replace('＝ 5', '＝ 10'))
  await launch(info, data, async ({ page, app, command }) => {
    await defaultSize(app)
    await apply(page)
    await maximize(page)
    await menu(page, '查看', /源代码管理/)
    const panel = page.locator('.git-panel')
    await expect(panel.locator('.git-heading strong')).toHaveText('main')
    await panel
      .getByRole('button', { name: /比较更改 .*计算.eyc/ })
      .first()
      .click()
    const review = page.locator('.review-dialog')
    await expect(review).toContainText('计算金额')
    await expect(review).toContainText('数量')
    await shot(page, info, 'classic-git')
    await page.keyboard.press('Escape')
    await expect(review).toHaveCount(0)
    await command('view:project')
    async function select(index, name) {
      const row = page
        .locator('.mdi-frame.is-active [data-line-index="' + index + '"] .eyc-code-line')
        .first()
      await row.dblclick()
      await row.locator('input').evaluate((el, label) => {
        const start = el.value.indexOf(label)
        if (start < 0) throw Error(label)
        el.focus()
        el.setSelectionRange(start, start + label.length)
      }, name)
    }
    await select(4, '数量')
    await page.keyboard.press('F2')
    const rename = page.locator('.rename-panel')
    await expect(rename).toBeVisible()
    await rename.getByLabel('新名称').fill('件数')
    await expect(rename.locator('.rename-apply')).toBeEnabled()
    await shot(page, info, 'classic-rename')
    await page.keyboard.press('Escape')
    await expect(rename).toHaveCount(0)
    await select(5, '查询单价')
    const moduleWindow = await popup(app, () => page.keyboard.press('F12'))
    await expect(moduleWindow.locator('.mp-name').first()).toHaveText('查询单价')
    await expect(moduleWindow.locator('article pre')).toContainText('返回 (42)')
    await expect(moduleWindow.locator('html')).toHaveClass(/skin-bevel/)
    await shot(moduleWindow, info, 'classic-module')
    await moduleWindow.close()
    await workbench(page)
    const moduleOption = page.locator('.skin-navigate option').filter({ hasText: '只读模块' })
    await page
      .locator('.skin-navigate select')
      .first()
      .selectOption(await moduleOption.getAttribute('value'))
    const readOnly = await popup(app, () =>
      page.locator('.skin-navigate select').last().selectOption({ label: '查询单价' })
    )
    await expect(readOnly.locator('article pre')).toContainText('返回 (42)')
    // 窗口可能在 keydown 中关闭，导致 Playwright 无法派发 keyup。
    await readOnly.keyboard.press('Alt+ArrowLeft').catch((error) => {
      if (!readOnly.isClosed()) throw error
    })
    await expect.poll(() => readOnly.isClosed()).toBe(true)
    await workbench(page)
    await page.locator('[data-dock-tab=library]').click()
    await page.getByText('支持库查看器', { exact: true }).first().click()
    const viewer = page.locator('.library-public')
    await viewer.getByRole('searchbox').fill('qwbzj')
    await expect(viewer.locator('article .mp-name').first()).toHaveText('取文本中间')
    await viewer.getByRole('button', { name: '取文本中间', exact: true }).first().click()
    await expect(viewer.locator('article table').first()).toContainText('参数名')
    const child = await popup(app, () => viewer.getByText('独立窗口').click())
    await expect(child.locator('html')).toHaveClass(/skin-bevel/)
    await expect(child.locator('.mp-name').first()).toHaveText('取文本中间')
    await expect(child.getByRole('searchbox')).toHaveValue('qwbzj')
    await shot(child, info, 'classic-library')
    await workbench(page)
    await start(page, home)
    await expect(child.locator('html')).not.toHaveClass(/skin-bevel/)
    await finish(page, false)
    await expect(child.locator('html')).toHaveClass(/skin-bevel/)
    await child.getByText('停靠到主窗口').click()
    await expect(viewer.getByRole('searchbox')).toHaveValue('qwbzj')
    expect(fs.readFileSync(data.a, 'utf8')).toBe(base.replace('＝ 5', '＝ 10'))
  })
})

test('经典皮肤的显示比例、按钮状态、高对比与复位入口', async ({}, info) => {
  test.setTimeout(60_000)
  const data = scene(info)
  await launch(
    info,
    data,
    async ({ page, app }) => {
      await apply(page)
      const welcome = page.locator('.skin-welcome')
      for (const [width, height] of [
        [1366, 768],
        [1920, 1080],
      ]) {
        await nativeSize(app, width, height)
        await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
        await expect(welcome).toBeInViewport({ ratio: 0.98 })
        await expect(toolbar(page, 'tools:settings')).toBeInViewport()
        await expect(page.locator('.skin-navigate select').last()).toBeInViewport()
        await expect(page.locator('#output-tab-hint')).toBeInViewport()
        const content = await welcome.boundingBox()
        expect(content.x / width).toBeCloseTo(0.21, 1)
        expect(content.y).toBeLessThan(140)
        expect(content.height).toBeGreaterThan(height * 0.55)
      }
      await nativeSize(app, 1366, 768)
      const open = toolbar(page, 'file:openProject'),
        save = toolbar(page, 'file:save')
      await expect(save).toBeDisabled()
      const background = () => open.evaluate((b) => getComputedStyle(b).backgroundColor)
      const base = await background()
      await open.hover()
      await expect.poll(background).not.toBe(base)
      const hover = await background()
      await page.mouse.down()
      try {
        await expect.poll(background).not.toBe(hover)
      } finally {
        await page.mouse.move(1, 1)
        await page.mouse.up()
      }
      await page.keyboard.press('Tab')
      await open.focus()
      await expect(open).toBeFocused()
      await expect.poll(() => open.evaluate((b) => getComputedStyle(b).outlineStyle)).not.toBe('none')
      await page.emulateMedia({ forcedColors: 'active' })
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      await expect(save).toHaveCSS('opacity', '1')
      const hint = page.locator('#output-tab-hint')
      await expect(hint).toHaveAttribute('aria-selected', 'true')
      await expect(hint).toHaveCSS('forced-color-adjust', 'none')
      await expect(page.locator('.welcome-top')).toHaveCSS('background-image', 'none')
      await shot(page, info, 'classic-contrast')
      await page.emulateMedia({ forcedColors: 'none' })
      await page.locator('#output-tab-problems').click()
      await expect(page.locator('#output-tab-problems')).toHaveAttribute('aria-selected', 'true')
      await menu(page, '窗口', '复位当前布局')
      await expect(hint).toHaveAttribute('aria-selected', 'true')
      expect(await local(page, choice)).toEqual(classicChoice)
      const dialog = await library(page, classic)
      await button(dialog, '恢复默认界面').click()
      await button(dialog, '确认恢复').click()
      await expect(page.locator('.activity-bar')).toBeVisible()
      await expect(page.locator('.skin-toolbar')).toHaveCount(0)
    },
    { empty: true }
  )
})

test('切换时保留真实终端进程、AI 流和未保存编辑，写配置失败也可恢复', async ({}, info) => {
  test.setTimeout(85_000)
  const data = scene(info)
  await launch(info, data, async ({ app, page, command }) => {
    // 仅在隔离客户端替换模型服务，保留实际会话组件、IPC、流事件和停靠逻辑。
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('ai:chatStream')
      ipcMain.handle(
        'ai:chatStream',
        (event, _, requestId) =>
          new Promise((resolve) => {
            event.sender.send('ai:chatStream:chunk', { requestId, delta: '已读取' })
            ipcMain.once('skin:test:finish', () => {
              event.sender.send('ai:chatStream:chunk', { requestId, delta: '，已核对' })
              resolve({ ok: true, message: '已读取，已核对' })
            })
          })
      )
    })
    const state = () => page.evaluate(() => window.api.terminal.getSnapshot())
    const send = (text) => page.evaluate((cmd) => window.api.terminal.send(cmd), text)
    await defaultSize(app)
    await page.locator('#output-tab-terminal').click()
    try {
      const cmd = process.platform === 'win32'
      await expect.poll(async () => (await state()).running).toBe(true)
      expect(
        await send(cmd ? 'set YCIDE_SKIN_SESSION=terminal_alive' : 'export YCIDE_SKIN_SESSION=terminal_alive')
      ).toMatchObject({ ok: true })
      await expect
        .poll(async () => (await state()).output.join(''))
        .toContain('YCIDE_SKIN_SESSION=terminal_alive')
      await command('view:ai')
      const input = page.getByLabel('聊天输入')
      await input.fill('只读核对')
      await input.press('Enter')
      const response = page.locator('.ai-msg-assistant')
      await expect(response).toHaveText('已读取')
      await input.fill('输入中的问题')
      await start(page, classic)
      await edit(frame(page, '甲组'), '计算甲', '保留编辑')
      await finish(page, false)
      await expect(response).toHaveText('已读取')
      await expect(input).toHaveValue('输入中的问题')
      await expect(page.locator('.eyc-table-editor')).toContainText('保留编辑')
      await start(page, classic)
      await page.evaluate((key) => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function (k, v) {
          if (k === key) throw new DOMException('模拟配置容量不足', 'QuotaExceededError')
          return set.call(this, k, v)
        }
        window.__restoreStorage = () => {
          Storage.prototype.setItem = set
        }
      }, choice)
      try {
        await finish(page)
      } finally {
        await page.evaluate(() => window.__restoreStorage())
      }
      await expect(page.locator('.layout-warning')).toContainText('配置写入失败')
      await button(page, '知道了').click()
      expect(await local(page, choice)).toBeNull()
      expect(await local(page, savedLayout(classic))).toBeNull()
      await expect(input).toHaveValue('输入中的问题')
      await apply(page)
      await expect(frame(page, '甲组')).toContainText('保留编辑')
      expect(await app.evaluate(({ ipcMain }) => ipcMain.listenerCount('skin:test:finish'))).toBe(1)
      await app.evaluate(({ ipcMain }) => ipcMain.emit('skin:test:finish'))
      await command('view:ai')
      await expect(response).toHaveText('已读取，已核对')
      await expect(input).toHaveValue('输入中的问题')
      expect(
        await send(cmd ? 'echo kept-%YCIDE_SKIN_SESSION%' : 'echo kept-$YCIDE_SKIN_SESSION')
      ).toMatchObject({ ok: true })
      await expect.poll(async () => (await state()).output.join('')).toContain('kept-terminal_alive')
      await page.locator('#output-tab-terminal').click()
      await expect(page.locator('.output-terminal-xterm')).toBeVisible()
    } finally {
      if ((await state()).running) await send('exit')
      await expect.poll(async () => (await state()).running).toBe(false)
    }
  })
})

test('连续 20 次切换或取消，校验文档、撤销、主题与窗口数', async ({}, info) => {
  test.setTimeout(100_000)
  const data = scene(info)
  const disk = fs.readFileSync(data.a)
  await launch(info, data, async ({ page, app, command }) => {
    await defaultSize(app)
    const windows = app.windows().length
    const bg = await rootColor(page)
    await apply(page)
    await toolbar(page, 'window:columns').click()
    await edit(frame(page, '甲组'), '计算甲', '保留二十次')
    let saved = classic
    const samples = []
    for (let n = 0; n < 20; n++) {
      const target = saved === classic ? home : classic
      const now = Date.now()
      await start(page, target)
      const previewed = Date.now()
      if (n % 5 === 0) {
        await page.keyboard.press('Escape')
        await expect(preview(page)).toHaveCount(0)
      } else {
        await finish(page)
        saved = target
      }
      samples.push({
        target,
        preview: previewed - now,
        settle: Date.now() - previewed,
        kept: saved === target,
      })
      expect((await local(page, choice)).id).toBe(saved)
      const mdi = saved === classic
      expect(await rootColor(page)).toBe(mdi ? '#efefef' : bg)
      await expect(page.locator('.skin-toolbar')).toHaveCount(mdi ? 1 : 0)
      await expect(page.locator('.mdi-frame:visible')).toHaveCount(mdi ? 3 : 0)
      await expect(page.locator('.editor-tab')).toHaveCount(3)
      await expect(page.locator('.eyc-table-editor:visible').filter({ hasText: '保留二十次' })).toHaveCount(1)
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      expect(app.windows().length).toBe(windows)
    }
    fs.writeFileSync(info.outputPath('switches.json'), JSON.stringify(samples))
    await command('edit:undo')
    await expect(frame(page, '甲组')).toContainText('计算甲')
    await command('edit:redo')
    await expect(frame(page, '甲组')).toContainText('保留二十次')
    expect(fs.readFileSync(data.a)).toEqual(disk)
  })
})

test('经典工作台键盘切文档、移动分隔条和返回默认界面', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ page, app }) => {
    await defaultSize(app)
    await apply(page)
    const caption = page.locator('.mdi-frame.is-active .mdi-caption')
    const current = await caption.innerText()
    await page.keyboard.press('Control+Tab')
    await expect.poll(() => caption.innerText()).not.toBe(current)
    await page.keyboard.press('Control+Shift+Tab')
    await expect.poll(() => caption.innerText()).toBe(current)
    const splitter = page.locator('.sidebar-resizer.dock-divider:visible').first()
    const size = async () => Number(await splitter.getAttribute('aria-valuenow'))
    const origin = await size()
    await splitter.press('ArrowRight')
    await expect.poll(size).toBe(origin + 16)
    await splitter.press('Shift+ArrowLeft')
    await expect.poll(size).toBe(origin + 15)
    await page.getByRole('menuitem', { name: 'W.窗口' }).focus()
    await page.keyboard.press('ArrowDown')
    const homeAction = page.getByRole('menuitem', { name: '恢复 ycIDE 默认界面' })
    await expect(homeAction).toBeVisible()
    for (let i = 0; i < 10 && !(await homeAction.evaluate((b) => b === document.activeElement)); i++)
      await page.keyboard.press('ArrowDown')
    await expect(homeAction).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.activity-bar')).toBeVisible()
    await expect(page.locator('.skin-toolbar')).toHaveCount(0)
    await expect(page.locator('.editor-tab:visible')).toHaveCount(3)
  })
})

for (const appearance of ['默认界面', '经典浅色', '经典深色'])
  test(appearance + '下编辑表头、撤销和 F12 往返', async ({}, info) => {
    const data = scene(info)
    const disk = fs.readFileSync(data.a)
    await launch(info, data, async ({ page, app, command }) => {
      await defaultSize(app)
      if (appearance !== '默认界面') await apply(page, classic, appearance === '经典深色' ? 'dark' : 'skin')
      await command('window:columns')
      const a = frame(page, '甲组'),
        b = frame(page, '乙组')
      await expect(a).toBeVisible()
      await edit(a, '计算甲', '修改名称')
      await command('edit:undo')
      await expect(a.locator('tr.eyc-data-row')).toContainText(['计算甲'])
      const line = b.locator('[data-line-index="5"] .eyc-code-line').first()
      await line.dblclick()
      const field = line.locator('.eyc-inline-input')
      await expect(field).toBeFocused()
      await field.evaluate((el) => el.setSelectionRange(0, 3))
      const icons = []
      if (appearance === '默认界面') {
        for (const selector of ['.toolbar .vs-icon svg', '.editor-tab-icon [data-file-icon="eyc"] svg']) {
          icons.push(await page.locator(selector).first().elementHandle())
        }
      }
      await page.keyboard.press('F12')
      await expect(a).toHaveClass(/is-active/)
      await page.keyboard.press('Alt+ArrowLeft')
      await expect(b).toHaveClass(/is-active/)
      await expect(field).toBeFocused()
      await expect
        .poll(() => field.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)))
        .toBe('计算甲')
      for (const icon of icons) expect(await icon.evaluate((el) => el.isConnected)).toBe(true)

      // 复制目标只写入隔离测试页，不触碰用户剪贴板。
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            readText: async () => '',
            writeText: async (text) => {
              window.testCopied = text
            },
          },
        })
      })
      await b.locator('[data-line-index="3"] .eyc-code-line').first().click({ button: 'right' })
      const copy = page.locator('.eyc-editor-context-menu-item').filter({ hasText: 'C.复制' })
      await expect(copy).toBeEnabled()
      await copy.click()
      await expect.poll(() => page.evaluate(() => window.testCopied)).toContain('22')
      expect(fs.readFileSync(data.a)).toEqual(disk)
    })
  })

test('SK6 工程导航、双搜索、固定和内部剪辑', async ({}, info) => {
  const data = scene(info)
  const extra = path.join(path.dirname(data.project), '订单.eyc')
  const source = '.版本 2\n.程序集 订单\n.子程序 测试订单\n调试输出 (321)'
  fs.writeFileSync(extra, source)
  fs.appendFileSync(data.project, 'File=EYC|订单.eyc|0\n')
  await launch(info, data, async ({ app, page }) => {
    await defaultSize(app)
    await apply(page)
    await page.keyboard.press('Alt+f')
    await expect(page.locator('[data-menu-id="file"]')).toBeVisible()
    await page.keyboard.press('Escape')
    const groups = page.locator('.skin-navigate select').first()
    await expect(groups).toContainText('订单')
    await page.locator('.output-pin').click()
    const one = page.locator('#output-panel-search1')
    const two = page.locator('#output-panel-search2')
    await page.locator('#output-tab-search1').click()
    await one.locator('select').selectOption('open')
    await one.locator('input').fill('调试输出')
    await one.locator('input').press('Enter')
    await expect(one.locator('.workspace-list button')).toHaveCount(160)
    await one.locator('.workspace-list button').last().click()
    await expect(page.locator('.mdi-frame.is-active')).toContainText('调试输出 (159)')
    await page.locator('#output-tab-search2').click()
    await two.locator('input').fill('321')
    await two.locator('input').press('Enter')
    await expect(two.locator('.workspace-list button')).toHaveCount(1)
    fs.writeFileSync(extra, '\n' + source)
    await two.locator('.workspace-list button').click()
    await expect(page.locator('.mdi-frame.is-active')).toContainText('测试订单')
    await expect(page.locator('.skin-navigate select').last()).toHaveValue('4')
    await page.locator('#output-tab-search1').click()
    await expect(one.locator('select')).toHaveValue('open')
    await expect(one.locator('input')).toHaveValue('调试输出')
    await expect(one.locator('.workspace-list button').last()).toHaveAttribute('aria-pressed', 'true')
    expect(await one.locator('.workspace-list').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await groups.selectOption({ label: '乙程序集' })
    await page.locator('#output-tab-clips').click()
    const clips = page.locator('#output-panel-clips')
    await expect(clips.locator('input')).not.toBeChecked()
    await clips.locator('input').check()
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: async () => '', writeText: async () => {} },
      })
    )
    await page
      .locator('.mdi-frame.is-active [data-line-index="3"] .eyc-code-line')
      .first()
      .click({ button: 'right' })
    await page.locator('.eyc-editor-context-menu-item').filter({ hasText: 'C.复制' }).click()
    await expect(clips.locator('.workspace-list')).toContainText('22')
    await groups.selectOption({ label: '甲程序集' })
    await expect(page.locator('.mdi-frame.is-active')).toContainText('计算甲')
    await clips.getByText('粘贴', { exact: true }).click()
    await expect(page.locator('.mdi-frame.is-active')).toContainText('22')
    await clips.getByText('删除', { exact: true }).click()
    await expect(clips.locator('.workspace-list')).toBeEmpty()
  })
})

test('SK6 同名程序集、未打开源码、最小化与分离搜索往返', async ({}, info) => {
  const data = scene(info)
  const folder = path.dirname(data.project)
  for (const name of ['甲组', '乙组']) {
    fs.writeFileSync(
      path.join(folder, name, '库存.eyc'),
      '.版本 2\n.程序集 仓库\n.子程序 查询' + name + '\n调试输出 (888)'
    )
    fs.appendFileSync(data.project, 'File=EYC|' + name + '/库存.eyc|0\n')
  }
  await launch(info, data, async ({ app, page, command }) => {
    await defaultSize(app)
    await apply(page)
    await command('window:columns')
    const groups = page.locator('.skin-navigate select').first()
    const duplicates = groups.locator('option').filter({ hasText: '仓库' })
    await expect(duplicates).toHaveCount(2)
    const option = duplicates.filter({ hasText: '乙组' })
    await groups.selectOption(await option.getAttribute('value'))
    await expect(page.locator('.mdi-frame.is-active')).toContainText('查询乙组')
    await expect(page.locator('.skin-navigate select').last()).toContainText('查询乙组')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(page.locator('.mdi-frame.is-active')).toContainText('计算甲')
    await page.locator('.output-pin').click()
    await page.locator('#output-tab-search1').click()
    const search = page.locator('#output-panel-search1')
    await search.locator('input').fill('查询乙组')
    await search.locator('input').press('Enter')
    const hit = search.locator('.workspace-list button')
    await hit.click()
    await expect(page.locator('.mdi-frame.is-active')).toContainText('查询乙组')
    await command('window:minimize')
    await expect(page.locator('.editor-tab[data-minimized=true]')).toHaveCount(1)
    await hit.click()
    await expect(page.locator('.editor-tab[data-minimized=true]')).toHaveCount(0)
    const child = await popup(app, () => command('window:detach'))
    await expect(child.locator('.eyc-table-editor')).toContainText('查询乙组')
    await workbench(page)
    await groups.selectOption({ label: '甲程序集' })
    await hit.click()
    await expect.poll(() => child.evaluate(() => document.hasFocus())).toBe(true)
    await edit(child, '查询乙组', '改名草稿')
    await workbench(page)
    await expect(page.locator('.skin-navigate select').last()).toContainText('改名草稿')
    await hit.click()
    await expect(search.getByRole('status')).toContainText('重新搜索')
    await command('window:recall')
    expect(fs.readFileSync(path.join(folder, '乙组', '库存.eyc'), 'utf8')).toContain('查询乙组')
  })
})

test('SK7 拖放布局、独立撤销、预览、导出并在新配置导入', async ({}, info) => {
  const data = scene(info),
    target = info.outputPath('云端工作台.ycskin')
  let id, tree
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1500, 940)
    await setPicker(app, target)
    const dialog = await library(page, home)
    await button(dialog, '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    const click = (name) => button(studio, name).click()
    await studio.getByLabel('皮肤名称').fill('云端工作台')
    const docs = studio.locator('[data-zone=documents]')
    const rect = await docs.boundingBox()
    await studio
      .locator('[data-view=property]')
      .dragTo(docs, { targetPosition: { x: rect.width - 16, y: rect.height / 2 } })
    const property = studio.locator('[data-zone=property]')
    await expect(property).toBeVisible()
    expect((await property.boundingBox()).x).toBeGreaterThan((await docs.boundingBox()).x)
    await click('撤销')
    await expect(property).toHaveCount(0)
    await click('重做')
    await expect(property).toBeVisible()
    await click('锁定')
    await click('左侧')
    await expect(studio.getByRole('status')).toContainText('锁定')
    await click('解锁')
    await click('外观')
    await studio.getByLabel('主题配色').selectOption('默认浅色')
    await click('布局')
    await studio.getByLabel('样例状态').selectOption('调试')
    await click('保存草稿')
    await expect(studio.getByRole('status')).toContainText('草稿已保存')
    await shot(page, info, 'skin-studio')
    await click('放大样例')
    await expect(studio.locator('.st-tree')).toBeHidden()
    await expect(studio.locator('.st-log')).toContainText('420')
    await click('退出样例')
    await click('导出皮肤包')
    await expect(studio.getByRole('status')).toContainText('已导出')
    const zip = new AdmZip(target)
    id = JSON.parse(zip.readAsText('manifest.json')).id
    tree = JSON.parse(zip.readAsText('layout.json')).tree
    expect(zip.readFile('preview.png').length).toBeGreaterThan(300)
    expect(
      zip
        .getEntries()
        .map((f) => f.entryName)
        .sort()
    ).toEqual(['layout.json', 'manifest.json', 'preview.png', 'theme.json'])
    expect(JSON.stringify(tree)).not.toContain('甲组')
    await click('新建')
    await expect(property).toHaveCount(0)
    await click('打开草稿')
    await expect(property).toBeVisible()
    await click('导入')
    await expect(studio.getByRole('status')).toContainText('已导入')
    await click('另存到皮肤库')
    await expect(dialog.getByRole('status')).toContainText('已加入皮肤库')
    await closeManager(page)
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
  })
  const profile = info.outputPath('新配置')
  fs.mkdirSync(profile, { recursive: true })
  await launch(info, { ...data, profile }, async ({ app, page }) => {
    await importAndConfirm(page, app, target)
    await apply(page, id)
    const result = await page.evaluate((id) => window.api.skins.read(id), id)
    expect(result.data.definition.layout.tree).toEqual(tree)
    await expect(page.locator('[data-dock-view=property]')).toBeVisible()
    const live = await page.locator('[data-dock-view=property]').boundingBox()
    expect(live.x).toBeGreaterThan((await page.locator('[data-dock-view=documents]').boundingBox()).x)
  })
})

test('SK7 MDI 工程树右置、左下输出、PNG 命令、独立窗口和二次导出', async ({}, info) => {
  const data = scene(info)
  const file = info.outputPath('工作台.ycskin'),
    copy = info.outputPath('二次导出.ycskin')
  const studioOf = (page) => page.getByRole('dialog', { name: '可视化皮肤设计器' })
  let id
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1500, 940)
    const dialog = await library(page, home)
    await button(dialog, '设计皮肤').click()
    const studio = studioOf(page)
    const click = (name) => button(studio, name).click()
    const leaf = (id) => studio.locator('[data-view="' + id + '"]')
    await studio.getByLabel('皮肤名称').fill('云端工作台 · 分区')
    await leaf('project').click()
    await page.keyboard.press('Alt+ArrowRight')
    const docs = studio.locator('[data-zone=documents]')
    expect((await studio.locator('[data-zone=project]').boundingBox()).x).toBeGreaterThan(
      (await docs.boundingBox()).x
    )
    const left = studio.locator('[data-zone=library]')
    const rect = await left.boundingBox()
    await leaf('output').dragTo(left, { targetPosition: { x: rect.width / 2, y: rect.height - 10 } })
    await expect(studio.locator('[data-zone=output]')).toBeVisible()
    await studio.getByLabel('文档模式').selectOption('mdi')
    await studio.getByLabel('分割尺寸').fill('40')
    await expect(studio.locator('.st-mdi')).toBeVisible()
    await click('外观')
    await studio.getByLabel('分离窗标题').selectOption('accent')
    await expect(studio.locator('.st-detached')).toBeVisible()
    await studio.getByLabel('子窗口').selectOption('framed')
    await studio.getByLabel('主题配色').selectOption('默认浅色')
    await studio.getByLabel('样例状态').selectOption('编辑')
    await click('命令')
    await click('新增行')
    const add = async (name) => {
      await studio.getByPlaceholder('搜索命令或 ID').fill(name)
      await studio.locator('.st-catalog button').click()
    }
    await add('window:columns')
    await add('分隔线')
    await expect(button(studio, '导出皮肤包')).toBeDisabled()
    await add('debug:stepInto')
    await studio
      .getByLabel('替换图标 window:columns')
      .setInputFiles(path.resolve('src/shared/skins/ycide.classic/preview.png'))
    await expect(studio.locator('.st-entries img')).toBeVisible()
    await click('主菜单')
    await studio.getByLabel('助记符').check()
    await studio.getByLabel('Alt +').fill('E')
    await expect(studio.getByRole('status')).toContainText('助记符')
    await studio.getByLabel('Alt +').fill('Z')
    await click('布局')
    await studio.getByLabel('样例状态').selectOption('调试')
    await click('放大样例')
    await shot(page, info, 'skin-studio-preview')
    await studio.getByLabel('画布宽度').selectOption('640')
    await expect(studio.locator('.st-status')).toContainText('已折叠')
    await studio.getByLabel('配色模拟').selectOption('深色模拟')
    await expect(studio.locator('.st-sheet')).toHaveCSS('background-color', 'rgb(27, 33, 48)')
    await click('放大')
    await expect(studio.getByTitle('适应画布')).toHaveText('110%')
    await studio.getByLabel('样例状态').selectOption('报错')
    await expect(studio.locator('.st-code.fault')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(studio.locator('.st-tree')).toBeVisible()
    await setPicker(app, file)
    await click('导出皮肤包')
    await expect(studio.getByRole('status')).toContainText('已导出')
    const archive = new AdmZip(file)
    id = JSON.parse(archive.readAsText('manifest.json')).id
    expect(JSON.parse(archive.readAsText('toolbars.json')).rows[1]).toEqual([
      'window:columns',
      '|',
      'debug:stepInto',
    ])
    expect(archive.readFile('icons/window-columns.png').length).toBeGreaterThan(100)
    await click('关闭对话框')
    await click('取消')
    await click('关闭对话框')
    await click('放弃修改')
    await closeManager(page)
  })
  const profile = info.outputPath('独立配置')
  fs.mkdirSync(profile)
  await launch(info, { ...data, profile }, async ({ app, page, command }) => {
    await nativeSize(app, 1500, 940)
    await importAndConfirm(page, app, file)
    await apply(page, id)
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    const box = (v) => page.locator('[data-dock-view="' + v + '"]').boundingBox()
    const project = await box('project'),
      docs = await box('documents'),
      output = await box('output'),
      libraryBox = await box('library')
    expect(project.x).toBeGreaterThan(docs.x)
    expect(output.x).toBeLessThan(docs.x)
    expect(output.y).toBeGreaterThan(libraryBox.y)
    expect(Math.abs(libraryBox.height / (output.height + libraryBox.height) - 0.4)).toBeLessThan(0.04)
    await page.keyboard.press('Alt+z')
    await expect(page.locator('[data-menu-id=file]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toolbar(page, 'window:columns').locator('img')).toBeVisible()
    await toolbar(page, 'window:columns').click()
    await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
    await shot(page, info, 'skin-studio-applied')
    const child = await popup(app, () => command('window:detach'))
    await expect(child.locator('.editor-floating-header')).toHaveCSS('border-top-width', '3px')
    await child.getByText('停靠到主窗口').click()
    await workbench(page)
    const second = await writeExport(page, app, copy, id)
    const original = new AdmZip(file)
    for (const part of [
      'layout.json',
      'toolbars.json',
      'windows.json',
      'menus.json',
      'style.json',
      'icons/window-columns.png',
    ]) {
      if (part.endsWith('.json'))
        expect(JSON.parse(second.readAsText(part))).toEqual(JSON.parse(original.readAsText(part)))
      else expect(second.readFile(part)).toEqual(original.readFile(part))
    }
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.debug', false))
    await expect(toolbar(page, 'debug:stepInto')).toHaveCount(0)
    await button(await library(page, id), '设计皮肤').click()
    const studio = studioOf(page)
    await expect(studio.getByRole('status')).toContainText('插件或命令不可用')
    await studio.locator('details summary').click()
    await expect(studio.locator('details')).toContainText('debug:stepInto')
  })
})
test('SK7 意外退出后恢复草稿且与工程编辑隔离', async ({}, info) => {
  const data = scene(info)
  const enter = async (page) => {
    await button(await library(page, home), '设计皮肤').click()
    return page.getByRole('dialog', { name: '可视化皮肤设计器' })
  }
  await launch(info, data, async ({ page }) => {
    const studio = await enter(page)
    await studio.getByLabel('皮肤名称').fill('未保存布局')
    await expect
      .poll(async () => (await local(page, 'ycide.skinStudio.v1.recovery'))?.bundle.definition.manifest.name)
      .toBe('未保存布局')
  })
  await launch(info, data, async ({ page }) => {
    const studio = await enter(page)
    await button(studio, '恢复草稿').click()
    await expect(studio.getByLabel('皮肤名称')).toHaveValue('未保存布局')
    await studio.locator('.st-tree button').filter({ hasText: '文档区' }).click()
    await page.keyboard.press('Delete')
    await expect(studio.getByRole('status')).toContainText('不能删除')
    await button(studio, '保存草稿').click()
    await expect.poll(() => local(page, 'ycide.skinStudio.v1.recovery')).toBeNull()
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
  })
})

const sk8Ids = ['default', 'classic', 'panels', 'focus', 'ai', 'dual']
async function keyboardMenu(page, key, label) {
  await page.keyboard.press('Alt+' + key)
  const item = page.getByRole('menuitem', { name: label })
  await expect(item).toBeVisible()
  for (let i = 0; i < 35 && !(await item.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('ArrowDown')
  await expect(item).toBeFocused()
  await page.keyboard.press('Enter')
}
for (const kind of sk8Ids)
  test('SK8 预设调整重启、窄屏与恢复 ' + kind, async ({}, info) => {
    const data = showcase(info)
    const id = 'ycide.' + kind
    const original = fs.readFileSync(data.project)
    const tabs = { expectedTabs: 2 }
    const status = kind !== 'focus'
    fs.writeFileSync(
      path.join(data.profile, 'theme-config.json'),
      JSON.stringify({ version: 2, currentThemeId: '默认深色', themePayloads: {} })
    )
    await launch(
      info,
      data,
      async ({ app, page, command }) => {
        await nativeSize(app, 1500, 940)
        await apply(page, id)
        const view = (v) => page.locator('[data-dock-view="' + v + '"]')
        await expect(page.locator('.statusbar')).toBeVisible({ visible: status })
        if (kind === 'classic') await maximize(page)
        if (kind === 'focus') {
          await expect(page.locator('.activity-bar')).toBeHidden()
          await expect(view('project')).toBeHidden()
        }
        if (kind === 'panels') {
          await page.locator('.editor-tab:has([data-file-icon="efw"]) .editor-tab-label').click()
          await expect(view('project')).toBeVisible()
          await expect(view('property')).toBeVisible()
          await button(page, '缩放到适应窗口').click()
          await button(page, '缩小 10%').click()
          await page.locator('.vd-control[aria-label="清除全部"]').first().click()
          await expect(page.locator('#output-tab-stack')).toBeVisible()
        }
        if (kind === 'dual') {
          await toolbar(page, 'window:columns').click()
          await expect(page.locator('.mdi-frame:visible')).toHaveCount(2)
          await button(page, '缩放到适应窗口').click()
        }
        if (kind === 'ai') {
          await expect(page.getByLabel('AI 模式')).toBeVisible()
          await expect(page.locator('.ai-change-bar')).toHaveCount(0)
          await page.getByLabel('AI 模式').selectOption('edit')
          await app.evaluate(({ ipcMain }) => {
            ipcMain.removeHandler('ai:proposeEditStream')
            ipcMain.handle('ai:proposeEditStream', (_event, request) => ({
              ok: true,
              filePath: request.filePath,
              originalContent: request.fileContent,
              diff: '',
              summary: '已将输入上限调整为 12 位，保留原有的错误和结果状态处理。',
              proposedContent: request.fileContent.replace('15', '12'),
            }))
          })
          const input = page.getByLabel('编辑指令')
          await input.fill('把计算器的输入上限从 15 位改为 12 位。')
          await input.press('Enter')
          await expect(page.getByRole('group', { name: 'AI 修改预览' })).toContainText('12')
        }
        if (kind === 'ai' && (await view('output').isVisible())) {
          await command('view:output')
          await expect(view('output')).toBeHidden()
        }
        await shot(page, info, 'preset-' + kind)
        if (kind === 'ai') {
          await page.getByTitle('撤销更改', { exact: true }).click()
          await expect(page.locator('.ai-change-bar')).toHaveCount(0)
          await toolbar(page, 'git:open').click()
          await expect(view('git')).toBeVisible()
          await page.evaluate(() => window.api.plugins.setEnabled('ycide.git', false))
          await expect(toolbar(page, 'git:open')).toHaveCount(0)
          await expect(view('git')).toHaveCount(0)
          await page.evaluate(() => window.api.plugins.setEnabled('ycide.git', true))
          await expect(toolbar(page, 'git:open')).toBeVisible()
          if (!(await view('git').isVisible())) await toolbar(page, 'git:open').click()
          await expect(view('git')).toBeVisible()
        }
        if (kind === 'dual') {
          const child = await popup(app, () => toolbar(page, 'window:detach').click())
          await expect(child.locator('.editor-floating-header')).toBeVisible()
          await workbench(page)
          await toolbar(page, 'window:recall').click()
          await expect.poll(() => child.isClosed()).toBe(true)
          await expect(page.locator('.mdi-frame')).toHaveCount(2)
        }
        await nativeSize(app, 780, 620)
        await expect(page.locator('[data-dock-view=documents]')).toBeVisible()
        await nativeSize(app, 1500, 940)
        await command('window:layout')
        const dialog = page.getByRole('dialog', { name: '布局与面板' })
        await dialog.getByLabel('显示状态栏').setChecked(!status)
        await button(dialog, '完成').click()
        await expect(page.locator('.statusbar')).toBeVisible({ visible: !status })
        await expect
          .poll(
            async () =>
              (await local(page, kind === 'default' ? 'ycide.workbench.layout.v1.default' : savedLayout(id)))
                ?.status
          )
          .toBe(!status)
      },
      tabs
    )
    await launch(
      info,
      data,
      async ({ page }) => {
        await expect.poll(async () => (await local(page, choice))?.id).toBe(id)
        await expect(page.locator('.statusbar')).toBeVisible({ visible: !status })
        if (kind === 'focus') {
          await keyboardMenu(page, 'v', '项目管理器')
          await expect(page.locator('[data-dock-view=project]')).toBeVisible()
          const line = page.locator('.eyc-code-line:visible').filter({ hasText: '显示屏' }).first()
          await line.dblclick()
          const field = line.locator('.eyc-inline-input')
          await expect(field).toBeFocused()
          await field.fill('显示屏.标题 = “1234”')
          await field.press('Enter')
          await page.keyboard.press('Control+s')
          await expect.poll(() => fs.readFileSync(data.file, 'utf8')).toContain('1234')
          await keyboardMenu(page, 'w', '恢复 ycIDE 默认界面')
          await expect.poll(async () => (await local(page, choice))?.id).toBe(home)
        } else await apply(page, home)
        await expect(page.locator('.activity-bar')).toBeVisible()
        await expect(page.locator('.editor-tab:visible')).toHaveCount(2)
      },
      { ...tabs, restoredSkin: kind === 'classic' || kind === 'focus' }
    )
    expect(fs.readFileSync(data.project)).toEqual(original)
  })

test('SK8 AI 只在主动提交后预览并定位，撤销及保留均不改磁盘', async ({}, info) => {
  const data = scene(info)
  const original = fs.readFileSync(data.a)
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1500, 940)
    await app.evaluate(({ ipcMain }) => {
      globalThis.sk8Requests = 0
      ipcMain.removeHandler('ai:proposeEditStream')
      ipcMain.handle('ai:proposeEditStream', (_e, request) => {
        globalThis.sk8Requests++
        return {
          ok: true,
          filePath: request.filePath,
          originalContent: request.fileContent,
          diff: '',
          summary: '示例调整',
          proposedContent: request.fileContent.replace('11', '42'),
        }
      })
    })
    await apply(page, 'ycide.ai')
    await page.getByLabel('AI 模式').selectOption('edit')
    const input = page.getByLabel('编辑指令')
    expect(await app.evaluate(() => globalThis.sk8Requests)).toBe(0)
    for (const action of ['撤销更改', '保留更改']) {
      await input.fill('把计算甲的返回值改成 42')
      await input.press('Enter')
      const card = page.getByRole('group', { name: 'AI 修改预览' })
      await expect(card).toContainText('42')
      await expect(card).toContainText('11')
      await expect(page.locator('.eyc-code-line:visible').first()).toContainText('42')
      await shot(page, info, 'ai-review')
      await card.getByRole('button').first().click()
      await expect(page.locator('[data-line-index="3"].highlight-flash')).toBeVisible()
      await page.getByTitle(action, { exact: true }).click()
      await expect(card).toHaveCount(0)
      await expect(page.locator('.eyc-code-line:visible').first()).toContainText(
        action === '保留更改' ? '42' : '11'
      )
    }
    expect(await app.evaluate(() => globalThis.sk8Requests)).toBe(2)
    expect(fs.readFileSync(data.a)).toEqual(original)
  })
})

test('SK8 插件贡献皮肤的禁用、启用、升级与卸载回退', async ({}, info) => {
  const data = scene(info),
    pluginId = 'sample.gallery',
    id = pluginId + '.panels'
  const folder = path.join(data.profile, 'plugins', pluginId)
  const base = info.outputPath('base.ycskin')
  const write = (version) => {
    fs.mkdirSync(folder, { recursive: true })
    packageFor(base, path.join(folder, 'layout.ycskin'), id, version)
    fs.writeFileSync(
      path.join(folder, 'plugin.json'),
      JSON.stringify({
        id: pluginId,
        publisher: 'sample',
        displayName: '本地界面',
        version,
        contributes: { skins: [{ id, path: 'layout.ycskin' }] },
      })
    )
  }
  await launch(info, data, async ({ page, app }) => {
    await writeExport(page, app, base, 'ycide.panels')
    write('1.0.0')
    const list = async () => page.evaluate(async () => (await window.api.skins.list()).data)
    const state = async () => (await list()).find((x) => x.id === id)
    const reload = () => page.evaluate(() => window.api.plugins.reload())
    const enable = (on) =>
      page.evaluate(([pluginId, on]) => window.api.plugins.setEnabled(pluginId, on), [pluginId, on])
    const fallback = async () => {
      await expect.poll(async () => (await local(page, choice))?.id).toBe(home)
      await expect(page.locator('.skin-toolbar')).toHaveCount(0)
      await expect(page.locator('.layout-warning')).toContainText('插件皮肤')
      await button(page, '知道了').click()
      await expect(page.locator('.editor-tab:visible')).toHaveCount(3)
    }
    await reload()
    await expect.poll(async () => (await state())?.pluginId).toBe(pluginId)
    const dialog = await library(page, id)
    await expect(dialog.locator('.skin-heading')).toContainText(pluginId)
    await expect(button(dialog, '卸载')).toHaveCount(0)
    await closeManager(page)
    await apply(page, id)
    await expect(toolbar(page, 'debug:run')).toBeVisible()
    await enable(false)
    await fallback()
    expect(await state()).toBeUndefined()
    await enable(true)
    await apply(page, id)
    write('2.0.0')
    await reload()
    await fallback()
    expect((await state()).manifest.version).toBe('2.0.0')
    await apply(page, id)
    const result = await page.evaluate((id) => window.api.plugins.uninstall(id), pluginId)
    expect(result.ok, result.error).toBe(true)
    await fallback()
    expect(await state()).toBeUndefined()
  })
})

test('SK8 本地分享、修改再导出，在新配置禁用插件后导入与卸载', async ({}, info) => {
  const data = scene(info)
  const id = 'demo.shared.paper'
  const original = info.outputPath('base.ycskin'),
    file = info.outputPath('sample.ycskin'),
    copy = info.outputPath('copy.ycskin')
  await launch(info, data, async ({ page, app }) => {
    await writeExport(page, app, original, 'ycide.panels')
    packageFor(original, file, id)
    await importAndConfirm(page, app, file)
    await button(await library(page, id), '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    await setPicker(app, file)
    await button(studio, '导入').click()
    await expect(studio.getByRole('status')).toContainText('已导入设计')
    await studio.getByLabel('皮肤名称').fill('纸张工作台')
    await button(studio, '外观').click()
    await expect(studio.getByLabel('分享 ID')).toHaveValue(id)
    await studio.getByLabel('分享版本').fill('1.1.0')
    await studio.getByLabel('作者').fill('示例作者')
    await setPicker(app, copy)
    await button(studio, '导出皮肤包').click()
    await expect(studio.getByRole('status')).toContainText('已导出')
    await button(studio, '关闭对话框').click()
    await button(studio, '放弃修改').click()
    await closeManager(page)
    const dialog = await library(page, id)
    await button(dialog, '导入皮肤包…').click()
    await expect(dialog).toContainText('作者不同')
    await expect(button(dialog, '确认升级')).toHaveCount(0)
    await button(dialog, '取消').click()
    await closeManager(page)
  })
  const profile = info.outputPath('分享接收端')
  fs.mkdirSync(profile)
  await launch(info, { ...data, profile }, async ({ page, app }) => {
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.debug', false))
    await importAndConfirm(page, app, copy)
    await apply(page, id)
    await expect(toolbar(page, 'debug:run')).toHaveCount(0)
    await expect(page.locator('[data-dock-view=project]')).toBeVisible()
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.debug', true))
    await expect(toolbar(page, 'debug:run')).toBeVisible()
    await apply(page, home)
    const dialog = await library(page, id)
    await expect(dialog.locator('.skin-heading')).toContainText('纸张工作台')
    await expect(dialog.locator('.skin-heading')).toContainText('1.1.0')
    await button(dialog, '卸载').click()
    await button(dialog, '确认卸载').click()
    await expect(dialog.locator('[data-skin-id="' + id + '"]')).toHaveCount(0)
    await closeManager(page)
  })
})

test('蓝色工作台导入后快捷提问保留草稿，切回默认清除专属外观', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ page, app }) => {
    const base = info.outputPath('base.ycskin')
    const file = info.outputPath('blue.ycskin')
    const id = 'sample.blue'
    await writeExport(page, app, base, 'ycide.ai')
    packageFor(base, file, id, '1.0.0', (zip) => {
      zip.addFile('style.json', Buffer.from(JSON.stringify({ finish: 'studio' })))
    })
    await importAndConfirm(page, app, file)
    await apply(page, id)
    const draft = page.locator('.ai-textarea-composer')
    await draft.fill('现有草稿')
    await page.locator('.studio-chat-start button').first().click()
    await expect(draft).toHaveValue('现有草稿\n找出耗时操作并给出优化建议')
    await expect(draft).toBeFocused()
    await expect(page.locator('html.skin-blue-workbench')).toHaveCount(1)
    await apply(page, home)
    await expect(page.locator('html.skin-blue-workbench, .studio-chat-start')).toHaveCount(0)
  })
})

test('现代与怀旧预设可连续切换、适应窄屏并恢复默认工作台', async ({}, info) => {
  test.setTimeout(90000)
  const data = scene(info)
  await launch(info, data, async ({ page, app }) => {
    for (const kind of ['factory', 'orbit', 'jade', 'nebula', 'win98', 'meadow', 'turbo', 'amber']) {
      await nativeSize(app, 1440, 900)
      await apply(page, 'ycide.' + kind)
      if (kind === 'orbit') {
        await expect(page.locator('.ai-panel-left')).toBeVisible()
        await expect(page.locator('.studio-chat-start button')).toHaveCount(3)
      }
      if (kind === 'win98') await expect(page.locator('.mdi-frame')).toHaveCount(3)
      if (kind === 'factory') await expect(page.locator('.sidebar:visible')).toHaveCount(2)
      await nativeSize(app, 1050, 696)
      await expect(page.locator('.editor-tab')).toHaveCount(3)
      await expect(page.locator('.editor:visible').first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await apply(page, home)
    await expect(page.locator('html.skin-terminal')).toHaveCount(0)
    await expect(page.locator('.activity-bar')).toBeVisible()
  })
})

test('内置 VS 2022 蓝色使用宿主命令图标，重启后保留左右面板', async ({}, info) => {
  const data = scene(info)
  for (const restart of [false, true]) {
    await launch(info, data, async ({ page, app }) => {
      await nativeSize(app, 1440, 900)
      if (!restart) await apply(page, 'ycide.studio')
      await expect(page.locator('html.skin-blue-workbench')).toHaveCount(1)
      await expect(toolbar(page, 'file:save').locator('svg')).toBeVisible()
      await expect(page.locator('.skin-toolbar [data-command] > img')).toHaveCount(0)
      await expect(page.locator('[data-dock-view="project"]')).toBeVisible()
      await expect(page.locator('.ai-panel')).toBeVisible()
      await expect(page.locator('.studio-chat-start button')).toHaveCount(3)
      if (restart) await apply(page, home)
    })
  }
})

test('移动工坊与桌面系统预设保留真实控件、窗口操作及窄屏布局', async ({}, info) => {
  test.setTimeout(90000)
  const data = showcase(info)
  await launch(info, data, async ({ app, page }) => {
    const root = page.locator('html')
    for (const id of ['mobile', 'macos', 'liquid', 'win2000', 'silver', 'aero', 'metro', 'win10', 'win11']) {
      await nativeSize(app, 1440, 900)
      await apply(page, 'ycide.' + id)
      await expect(root).toHaveAttribute('data-skin-finish', id)
      if (id === 'mobile') {
        await expect(toolbar(page, 'file:save')).toContainText('保存')
        await button(page, '收起面板').click()
        await expect(page.locator('.sidebar:visible, .output-panel:visible')).toHaveCount(0)
        await button(page, '展开面板').click()
        await expect(page.locator('.output-panel')).toBeVisible()
        await page.locator('.editor-tab:has([data-file-icon="efw"])').click()
        await expect(page.locator('.vd-form-canvas')).toBeVisible()
        await page.locator('.editor-tab:has([data-file-icon="eyc"])').click()
        await expect(page.locator('.eyc-table-editor:visible')).toHaveCSS('background-color', 'rgb(16, 26, 46)')
      }
      if (id === 'macos' || id === 'liquid') {
        const controls = page.locator('.titlebar-controls')
        expect((await controls.boundingBox()).x).toBeLessThan(32)
        await checkButtonOrder(page, true)
        const maximize = controls.getByRole('button', { name: '最大化' })
        const maximized = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized())
        await maximize.click()
        await expect.poll(maximized).toBe(true)
        await maximize.click()
        await expect.poll(maximized).toBe(false)
      }
      await nativeSize(app, 900, 660)
      await expect(page.locator('.editor-tab')).toHaveCount(2)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await apply(page, home)
    await expect(root).not.toHaveAttribute('data-skin-finish', /.+/)
  }, { expectedTabs: 2 })
})

test('液态玻璃程序坞可向上展开，切回顶部后重启保留位置', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ app, page, command }) => {
    await nativeSize(app, 1440, 900)
    await apply(page, 'ycide.liquid')
    const bar = page.locator('.skin-toolbar')
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'bottom')
    expect((await bar.boundingBox()).y).toBeGreaterThan(700)
    const run = toolbar(page, 'debug:run')
    const tile = (el) => getComputedStyle(el, '::before').backgroundColor
    expect(await run.evaluate(tile)).not.toBe(await toolbar(page, 'file:openProject').evaluate(tile))
    await run.hover()
    await expect
      .poll(() => run.evaluate((el) => getComputedStyle(el).getPropertyValue('--dock-size').trim()))
      .toBe('1.34')
    await nativeSize(app, 780, 620)
    await page.setViewportSize({ width: 780, height: 620 })
    const more = button(page, '更多工具')
    await more.click()
    await expect(toolbar(page, 'tools:settings')).toBeVisible()
    expect((await bar.locator('.skin-strip').boundingBox()).y).toBeLessThan((await bar.boundingBox()).y)
    await page.keyboard.press('Escape')
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await command('window:layout')
    const dialog = page.getByRole('dialog', { name: '布局与面板' })
    const position = dialog.getByLabel('工具栏')
    await position.selectOption('bottom')
    await expect(run).toHaveCSS('width', '33px')
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'bottom')
    await position.selectOption('dock')
    await expect(run).toHaveCSS('width', '50px')
    await position.selectOption('top')
    await button(dialog, '完成').click()
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'top')
    await expect.poll(async () => (await local(page, savedLayout('ycide.liquid')))?.toolbar).toBe('top')
  })
  await launch(info, data, async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('data-skin-finish', 'liquid')
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'top')
    expect((await page.locator('.skin-toolbar').boundingBox()).y).toBeLessThan(100)
    await apply(page, home)
  })
})

test('分区背景与 GIF 静帧随皮肤导出，在新配置导入、重启和还原', async ({}, info) => {
  test.setTimeout(90000)
  const data = scene(info)
  const target = info.outputPath('海岸.ycskin')
  const gif = Buffer.from(
    'R0lGODlhAQABAIAAAExpcf8AACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFFgAAACwAAAAAAQABAAACAkwBACH5BAUWAAAALAAAAAABAAEAgExpcQAA/wICTAEAOw==',
    'base64'
  )
  let id
  await launch(info, data, async ({ page, app }) => {
    await nativeSize(app, 1500, 940)
    await setPicker(app, target)
    const dialog = await library(page, 'ycide.liquid')
    await button(dialog, '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    const click = (name) => button(studio, name).click()
    await click('背景')
    const area = studio.getByLabel('背景区域')
    await area.selectOption('sidebar')
    const sharp = require('sharp')
    for (const format of ['png', 'jpeg', 'webp', 'avif', 'bmp']) {
      const buffer =
        format === 'bmp'
          ? Buffer.from(
              '424d3a00000000000000360000002800000001000000010000000100180000000000040000000000000000000000000000000000000000ff0000',
              'hex'
            )
          : await sharp({ create: { width: 4, height: 4, channels: 3, background: '#22aaee' } })
              .toFormat(format)
              .toBuffer()
      await studio
        .getByLabel('上传背景图')
        .setInputFiles({ name: 'sample.' + format, mimeType: 'image/' + format, buffer })
      await expect(studio.locator('.st-wall-thumb')).toHaveAttribute('src', /^data:image\/png;/)
      await click('移除本区背景')
      await expect(studio.locator('.st-wall-thumb')).toHaveCount(0)
    }
    await studio
      .getByLabel('上传背景图')
      .setInputFiles({ name: 'test.gif', mimeType: 'image/gif', buffer: gif })
    await expect(studio.locator('.st-sheet')).toHaveClass(/wall-sidebar/)
    await studio.getByLabel('背景显示方式').selectOption('stretch')
    await studio.getByLabel('背景模糊').press('ArrowRight')
    await studio.getByLabel('背景不透明度').press('ArrowRight')
    await area.selectOption('ai')
    await click('使用工作台图片')
    await click('显示 AI 助手')
    await expect(studio.locator('.st-ai')).toBeVisible()
    await click('导出皮肤包')
    await expect(studio.getByRole('status')).toContainText('已导出')
    const zip = new AdmZip(target)
    id = JSON.parse(zip.readAsText('manifest.json')).id
    const walls = JSON.parse(zip.readAsText('style.json')).backgrounds
    expect(walls.sidebar).toMatchObject({ fit: 'stretch', blur: 1, opacity: 23 })
    expect(zip.readFile(walls.sidebar.animation)).toEqual(gif)
    expect(walls.ai.image).toEqual(walls.workbench.image)
    expect(zip.readFile(walls.editor.image)).toEqual(
      fs.readFileSync(path.resolve('src/shared/skins/ycide.liquid/coast.png'))
    )
    await click('保存草稿')
  })
  const profile = info.outputPath('壁纸配置')
  fs.mkdirSync(profile, { recursive: true })
  const image = (page, sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el, '::after').backgroundImage.slice(0, 28))
  await launch(info, { ...data, profile }, async ({ page, app }) => {
    await importAndConfirm(page, app, target)
    await apply(page, id)
    await expect.poll(() => image(page, '.sidebar')).toContain('image/gif')
    for (const selector of ['.app', '.editor', '.ai-panel'])
      expect(await image(page, selector)).toContain('image/png')
    // 取侧栏空白处的实际像素，避免只验证 GIF 路径而漏掉静止的动图。
    const rect = await page.locator('.sidebar').first().boundingBox()
    const clip = { x: Math.round(rect.x + 30), y: Math.round(rect.y + rect.height - 42), width: 4, height: 4 }
    const sample = async () => (await page.screenshot({ clip })).toString('base64')
    const first = await sample()
    await expect.poll(sample, { intervals: [90, 110, 130] }).not.toBe(first)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => image(page, '.sidebar')).toContain('image/png')
  })
  await launch(info, { ...data, profile }, async ({ page }) => {
    await expect.poll(() => image(page, '.sidebar')).toContain('image/gif')
    await apply(page, home)
    await expect(page.locator('html')).not.toHaveClass(/wall-/)
  })
})

test('设计器直接预览未保存草稿，与正式应用的工作台布局和背景一致', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1440, 900)
    const dialog = await library(page, 'ycide.liquid')
    await button(dialog, '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    await button(studio, '背景').click()
    await studio.getByLabel('背景区域').selectOption('editor')
    const slider = studio.getByLabel('背景不透明度')
    await button(studio, '布局').click()
    const placement = studio.getByLabel('工具栏', { exact: true })
    const tool = studio.locator('[data-command="debug:run"]')
    const metrics = () => tool.evaluate(el => [
      el.offsetWidth, el.offsetHeight, el.closest('.skin-strip').offsetWidth,
      getComputedStyle(el,'::before').content, getComputedStyle(el.firstElementChild).filter,
    ])
    await placement.selectOption('top')
    const top = await metrics()
    await placement.selectOption('bottom')
    expect(await metrics()).toEqual(top)
    await button(studio, '预览').click()
    await expect(button(page, '返回设计器')).toBeVisible()
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'bottom')
    await expect(toolbar(page, 'debug:run')).toHaveCSS('width', '33px')
    await button(page, '返回设计器').click()
    await placement.selectOption('dock')
    await button(studio, '背景').click()
    await slider.press('ArrowRight')
    await button(studio, '外观').click()
    await studio.getByLabel('图标大小').press('End')
    await studio.getByLabel('图标样式').selectOption('gray')
    const icon = studio.locator('[data-command="debug:run"] > .vs-icon')
    await expect(icon).toHaveCSS('width', '24px')
    await expect(icon).toHaveCSS('filter', 'grayscale(1)')
    await button(studio, '预览').click()
    await expect(button(page, '返回设计器')).toBeVisible()
    const run = toolbar(page, 'debug:run')
    await expect(run.locator('.vs-icon')).toHaveCSS('filter', 'grayscale(1)')
    expect(await run.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
    await button(page, '返回设计器').click()
    await studio.getByLabel('图标样式').selectOption('original')
    await expect(icon).toHaveCSS('filter', 'none')
    await studio.getByLabel('图标样式').selectOption('skin')
    await studio.getByLabel('面板圆角').press('Home')
    await expect(studio.getByLabel('程序坞圆角')).toHaveValue('0')
    await studio.getByLabel('程序坞圆角').press('End')
    for (let index = 0; index < 10; index++) await studio.getByLabel('程序坞圆角').press('ArrowLeft')
    await studio.getByLabel('图标圆角').press('ArrowRight')
    await expect(studio.locator('.st-docs')).toHaveCSS('border-radius', '0px')
    await expect(studio.locator('.skin-strip')).toHaveCSS('border-radius', '22px')
    await button(studio, '背景').click()
    await expect(slider).toHaveValue('16')
    await expect(studio.locator('[data-command="debug:run"]')).toHaveCSS('width', '50px')
    const width = studio.getByLabel('画布宽度')
    await width.selectOption('640')
    await expect(button(studio, '更多工具')).toBeVisible()
    await width.selectOption('1220')
    await expect(button(studio, '更多工具')).toHaveCount(0)
    await shot(page, info, 'liquid-studio')
    const measure = () =>
      page.evaluate(() =>
        [
          '.app > .skin-toolbar',
          '.skin-strip',
          '[data-command="debug:run"]',
          '.sidebar',
          '.editor',
          '.titlebar-controls',
        ].map((sel) => {
          const el = document.querySelector(sel)
          const css = getComputedStyle(el)
          const bg = getComputedStyle(el, '::after')
          return [
            el.offsetLeft,
            el.offsetTop,
            el.offsetWidth,
            el.offsetHeight,
            css.borderRadius,
            bg.opacity,
            bg.filter,
            bg.backgroundImage.length,
          ]
        })
      )
    const previous = await local(page, choice)
    await button(studio, '预览').click()
    await expect(button(page, '返回设计器')).toBeVisible()
    await expect(studio).toHaveCount(0)
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    await expect(page.locator('.app')).toHaveAttribute('data-toolbar', 'bottom')
    await expect(page.locator('.editor')).toHaveCSS('opacity', '1')
    await shot(page, info, 'liquid-real')
    const notice = await preview(page).boundingBox()
    expect(notice.y + notice.height).toBeLessThanOrEqual(
      (await page.locator('.skin-toolbar').boundingBox()).y
    )
    const live = await measure()
    expect(live[4][5]).toBe('0.16')
    expect(live[4][4]).toBe('0px')
    expect(live[3][4]).toBe('0px')
    expect(live[1][4]).toBe('22px')
    expect(await toolbar(page, 'debug:run').evaluate(el => getComputedStyle(el, '::before').borderRadius)).toBe('13px')
    await page.keyboard.press('Escape')
    await expect(slider).toHaveValue('16')
    expect(await local(page, choice)).toEqual(previous)
    await expect(page.locator('html')).not.toHaveClass(/wall-editor/)
    await button(studio, '预览').click()
    await button(page, '返回设计器').click()
    await expect(slider).toHaveValue('16')
    await button(studio, '另存到皮肤库').click()
    await expect(dialog.getByRole('status')).toContainText('已加入皮肤库')
    await button(dialog, '预览').click()
    await finish(page)
    await expect.poll(measure).toEqual(live)
    await shot(page, info, 'liquid-applied')
  })
})

test('皮肤设计器全局图标、工具栏对齐、跨行定位和取消选图', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1470, 965)
    const dialog = await library(page, 'ycide.liquid')
    await button(dialog, '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    const click = name => button(studio, name).click()
    const sheet = studio.locator('.st-sheet')
    const offset = root => root.locator('.skin-strip').first().evaluate(el => el.offsetLeft)
    const alignment = studio.getByLabel('工具栏对齐')
    await alignment.selectOption('left')
    await expect.poll(() => offset(sheet)).toBeLessThan(12)
    await alignment.selectOption('center')
    await expect.poll(() => offset(sheet)).toBeGreaterThan(100)
    await alignment.selectOption('left')
    await click('外观')
    await studio.getByLabel('图标大小').press('End')
    await expect(sheet.locator('.st-activity .vs-icon').first()).toHaveCSS('width', '24px')
    await click('预览')
    await expect(button(page, '返回设计器')).toBeVisible()
    expect(await offset(page)).toBeLessThan(12)
    for (const selector of ['.activity-button .vs-icon', '.sidebar .project-tree-icon', '.editor-tab-icon .file-icon', '.editor-tab-icon .file-icon svg']) {
      expect((await page.locator(selector + ':visible').first().boundingBox()).width, selector).toBe(24)
    }
    await button(page, '返回设计器').click()
    await sheet.locator('[data-command="debug:stop"]').click()
    const current = studio.locator('.st-selected-command')
    await expect(current).toHaveAttribute('data-entry','debug:stop')
    await expect(current).toBeInViewport()
    const catalog = studio.locator('.st-catalog button')
    const first = await catalog.first().boundingBox()
    const second = await catalog.nth(1).boundingBox()
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 1)
    await click('新增行')
    await studio.getByPlaceholder('搜索命令或 ID').fill('window:columns')
    await catalog.click()
    await click('主菜单')
    await sheet.locator('[data-command="debug:run"]').click()
    await expect(studio.getByLabel('工具组')).toHaveValue('0')
    await sheet.locator('[data-command="window:columns"]').click()
    await expect(studio.getByLabel('工具组')).toHaveValue('1')
    await expect(current).toHaveAttribute('data-entry','window:columns')
    await current.locator('input').dispatchEvent('cancel',{bubbles:true})
    await expect(studio.locator('.st-mask')).toHaveCount(0)
    await expect(current).toBeFocused()
    await click('关闭对话框')
    await expect(studio.locator('.st-mask')).toBeVisible()
    await click('放弃修改')
  })
})

test('工作台图标定位、圆角及同 ID 保存并应用', async ({}, info) => {
  const data = scene(info)
  let id
  const verify = async page => {
    await expect.poll(async () => (await local(page, choice))?.id).toBe(id)
    for (const selector of ['.activity-bar', '.skin-strip', '.statusbar'])
      await expect(page.locator(selector).first()).toHaveCSS('border-radius', '0px')
    for (const selector of ['.activity-button img.activity-icon-original', '.sidebar img.project-tree-icon', '.editor-tab-icon img.file-icon'])
      await expect(page.locator(selector).first()).toHaveCSS('filter', 'grayscale(1)')
  }
  await launch(info, data, async ({app,page})=>{
    await nativeSize(app,1470,965)
    const dialog = await library(page,'ycide.liquid')
    const studio = page.getByRole('dialog',{name:'可视化皮肤设计器'})
    await button(dialog,'设计皮肤').click()
    await expect(button(studio,'保存并应用')).toHaveCount(0)
    await button(studio,'另存到皮肤库').click()
    await expect(dialog.getByRole('status')).toContainText('已加入皮肤库')
    id = await dialog.locator('[data-skin-id][aria-pressed=true]').getAttribute('data-skin-id')
    const count = await dialog.locator('[data-skin-id]').count()
    await expect(dialog.locator('.skin-picture .st-sheet.liquid')).toBeVisible()
    await button(dialog,'设计皮肤').click()
    await button(studio,'外观').click()
    await studio.getByLabel('图标样式').selectOption('gray')
    await studio.getByLabel('程序坞圆角').press('End')
    await studio.getByLabel('面板圆角').press('Home')
    for (const selector of ['.st-activity','.st-panel','.skin-strip','.st-status'])
      await expect(studio.locator(selector).first()).toHaveCSS('border-radius','0px')
    for (const key of ['activity:resource-view','tree:project','tab:eyc']) {
      const icon=studio.locator('[data-icon-key="'+key+'"]').first()
      await icon.click()
      await expect(studio.getByLabel('图标类型')).toHaveValue(key)
      await studio.getByLabel('替换图标 '+key).setInputFiles(path.resolve('src/renderer/src/assets/icons/YcideLogo.png'))
      await expect(icon.locator('img')).toBeVisible()
    }
    await shot(page,info,'studio-icons')
    await button(studio,'保存并应用').click()
    await verify(page)
    await library(page,id)
    await expect(dialog.locator('[data-skin-id]')).toHaveCount(count)
    await expect(dialog.locator('.skin-thumbnail .st-region-icon img')).toHaveCount(3)
    await shot(page,info,'thumbnail')
  })
  await launch(info,data,async ({page})=>verify(page))
})

async function checkButtonOrder(root, left) {
  const order = await root.locator('.titlebar-controls .titlebar-btn').evaluateAll(nodes =>
    nodes.map((node, index) => ({ index, x: node.getBoundingClientRect().left }))
      .sort((a, b) => a.x - b.x).map(item => item.index)
  )
  expect(order).toEqual(left ? [2, 0, 1] : [0, 1, 2])
}

test('妄想天使在窄屏让出工具栏空间，切换皮肤后移除装饰', async ({}, info) => {
  const data = scene(info)
  await launch(info, data, async ({ app, page }) => {
    await nativeSize(app, 1440, 900)
    const sticker = page.locator('.app > .skin-toolbar .skin-toolbar-sticker')
    await apply(page, 'ycide.angels')
    await checkButtonOrder(page, false)
    await expect(sticker).toBeVisible()
    await expect(page.locator('.sidebar img[data-symbol="project"]')).toBeVisible()
    await nativeSize(app, 760, 650)
    await expect(sticker).toHaveCount(0)
    await expect(toolbar(page, 'file:openProject')).toBeVisible()
    await nativeSize(app, 1440, 900)
    await expect(sticker).toBeVisible()
    const dialog = await library(page, 'ycide.angels')
    await button(dialog, '设计皮肤').click()
    const studio = page.getByRole('dialog', { name: '可视化皮肤设计器' })
    await expect(studio.locator('.skin-toolbar-sticker')).toBeVisible()
    await checkButtonOrder(studio, false)
    await button(studio, '外观').click()
    await studio.getByLabel('窗口按钮').selectOption('left')
    await checkButtonOrder(studio, true)
    await studio.getByLabel('窗口按钮').selectOption('right')
    await checkButtonOrder(studio, false)
    await button(studio, '撤销').click()
    await button(studio, '撤销').click()
    await button(studio, '关闭对话框').click()
    if (await dialog.isVisible()) await button(dialog, '关闭对话框').click()
    await apply(page, 'ycide.default')
    await expect(sticker).toHaveCount(0)
  })
})

test('欢迎卡片、皮肤切换、导入和设计器保存', async ({}, info) => {
  const data = scene(info)
  await launch(info,data,async({app,page})=>{
    await nativeSize(app,1440,900)
    const home=page.locator('.editor > .skin-welcome')
    await expect(home.locator('.start-actions button')).toHaveCount(3)
    await shot(page,info,'cards')
    await app.evaluate(({dialog})=>{
      dialog.showOpenDialog=async (_,options)=>{
        globalThis.welcomeFilters=options.filters[0].extensions
        return {canceled:true,filePaths:[]}
      }
    })
    await button(home,'导入 .e / .ec').click()
    await expect.poll(()=>app.evaluate(()=>globalThis.welcomeFilters)).toEqual(['e','ec'])
    await button(home,'打开项目').click()
    await expect.poll(()=>app.evaluate(()=>globalThis.welcomeFilters)).toEqual(['epp','e','ec'])
    for(const [id,kind] of [['focus','simple'],['liquid','glass'],['angels','illustration']]){
      await apply(page,'ycide.'+id)
      await expect(home).toHaveClass(new RegExp(kind))
      await shot(page,info,id)
    }
    const dialog=await library(page,'ycide.angels')
    await button(dialog,'设计皮肤').click()
    const studio=page.getByRole('dialog',{name:'可视化皮肤设计器'})
    await button(studio,'欢迎页').click()
    await studio.getByLabel('标题',{exact:true}).fill('我的工作台')
    await studio.getByLabel('添加快捷操作').selectOption('file:newFile')
    await studio.getByTitle('上移新建文件').click()
    await studio.getByTitle('删除导入 .e / .ec').click()
    await studio.getByLabel('版本信息').uncheck()
    await studio.getByLabel('替换打开项目').setInputFiles(path.resolve('src/renderer/src/assets/icons/YcideLogo.png'))
    await expect(studio.locator('.start-actions img')).toHaveCount(1)
    await expect(studio.locator('.start-actions button').first()).toHaveCSS('display','grid')
    await studio.getByLabel('卡片圆角').press('End')
    await expect(studio.locator('.start-actions button').first()).toHaveCSS('border-radius','32px')
    await shot(page,info,'studio')
    await button(studio,'另存到皮肤库').click()
    await expect(dialog.getByRole('status')).toContainText('已加入皮肤库')
    await button(dialog,'预览').click()
    await finish(page)
    await expect(home.locator('h1')).toHaveText('我的工作台')
    await expect(home.locator('.start-actions button').first()).toHaveCSS('border-radius','32px')
    await expect(home.locator('.start-actions strong')).toHaveText(['新建项目','打开项目','新建文件'])
    await expect(home.locator('.start-footer')).toHaveCount(0)
    await button(home,'新建文件').click()
    await expect(home).toHaveCount(0)
  },{empty:true})
})

test('工程内关闭全部文档保留工程提示，关闭工作区显示欢迎卡片',async ({},info)=>{
  const data=scene(info)
  await launch(info,data,async({page,command})=>{
    const home=page.locator('.editor > .skin-welcome')
    await expect(home).toHaveCount(0)
    for(let i=0;i<3;i++)await page.locator('.editor-tab-close').first().click()
    await expect(home).toHaveCount(0)
    await expect(page.locator('.editor-empty-hint')).toContainText('项目树')
    await command('window:welcome')
    await expect(home).toBeVisible()
    await home.getByTitle('关闭起始页').click()
    await expect(home).toHaveCount(0)
    await command('file:closeProject')
    await expect(home.locator('.start-actions')).toBeVisible()
  })
})
