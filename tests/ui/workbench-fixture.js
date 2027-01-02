const { expect, _electron: electron } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')

// 每次用例单独创建工程和用户配置，关闭、保存、外部修改、撤销都只作用于副本。
function scene(info) {
  const dir = info.outputPath('工作台 验收')
  const profile = info.outputPath('设置')
  const file = (name) => path.join(dir, name)
  const a = file('甲组/计算.eyc'),
    b = file('乙组/计算.eyc'),
    form = file('主窗.efw')
  const project = file('工作台.epp')
  for (const folder of ['甲组', '乙组']) fs.mkdirSync(file(folder), { recursive: true })
  fs.mkdirSync(profile, { recursive: true })
  fs.writeFileSync(a, ['.版本 2', '.程序集 甲程序集', '.子程序 计算甲, 整数型, 公开', '返回 (11)'].join('\n'))
  fs.writeFileSync(
    b,
    [
      '.版本 2',
      '.程序集 乙程序集',
      '.子程序 计算乙, 整数型',
      '返回 (22)',
      '.子程序 校验',
      '计算甲 ()',
      ...Array.from({ length: 160 }, (_, i) => '调试输出 (' + i + ')'),
    ].join('\n')
  )
  fs.writeFileSync(
    form,
    JSON.stringify({
      name: '主窗',
      sourceFile: '甲组/计算.eyc',
      formWidth: 360,
      formHeight: 255,
      controls: [
        {
          id: 'btn',
          name: '确认按钮',
          type: '按钮',
          left: 12,
          top: 18,
          width: 90,
          height: 30,
          properties: { 标题: '确认' },
        },
      ],
    })
  )
  fs.writeFileSync(
    project,
    [
      '# YiCode Project File',
      'Version=1',
      'ProjectName=工作台',
      'OutputType=WindowsApp',
      'Platform=windows',
      'UiProvider=ycide.krnln.win32',
      'File=EFW|主窗.efw|0',
      'File=EYC|甲组/计算.eyc|1',
      'File=EYC|乙组/计算.eyc|0',
      '',
    ].join('\n')
  )
  fs.writeFileSync(file('.ycide-session.json'), JSON.stringify({ openTabs: [a, b, form], activeTabPath: a }))
  return { project, profile, a, b, form }
}

async function launch(info, fixture, run, options = {}) {
  const root = path.resolve(__dirname, '../..')
  const themes = path.join(fixture.profile, 'themes')
  if (!fs.existsSync(themes)) {
    fs.mkdirSync(themes, { recursive: true })
    for (const file of ['默认深色.json', '默认浅色.json'])
      fs.copyFileSync(path.join(root, 'themes', file), path.join(themes, file))
  }
  const args = [root, '--user-data-dir=' + fixture.profile, '--isolated-themes']
  if (options.safeSkin) args.push('--safe-skin')
  if (options.scale) args.push('--force-device-scale-factor=' + options.scale)
  if (!options.empty) args.push(fixture.project)
  const app = await electron.launch({ args, cwd: root, env: { ...process.env, CI: '1' } })
  const errors = []
  const watch = (page) => page.on('pageerror', (e) => errors.push(e.stack || e.message))
  app.on('window', watch)
  try {
    const page = await app.firstWindow()
    watch(page)
    page.setDefaultTimeout(8000)
    const command = (command, ...args) =>
      app.evaluate(
        ({ BrowserWindow }, data) => {
          const owner = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL() !== 'about:blank')
          owner.webContents.send('menu:action', data)
        },
        { command, args }
      )
    await expect(page.getByRole('menuitem', { name: options.restoredSkin ? 'W.窗口' : '窗口(W)' })).toBeVisible()
    await expect(page.locator('.editor-tab')).toHaveCount(options.expectedTabs ?? (options.empty ? 0 : 3))
    await run({ app, page, command })
    expect(errors).toEqual([])
  } catch (error) {
    for (const [index, owner] of app.windows().entries()) {
      if (!owner.isClosed())
        await owner
          .screenshot({ path: info.outputPath(index ? '失败-' + index + '.png' : '失败.png') })
          .catch(() => {})
    }
    throw error
  } finally {
    const closed = app.waitForEvent('close', { timeout: 10000 })
    await app
      .evaluate(({ app }) => {
        setTimeout(() => app.exit(0), 0)
      })
      .catch(() => {})
    await closed
  }
}

async function menu(page, label) {
  await page.getByRole('menuitem', { name: '窗口(W)' }).click()
  await page.getByRole('menu', { name: '', exact: true }).getByRole('menuitem', { name: label }).click()
}
async function cycleLayouts(page, check) {
  const dialog = page.getByRole('dialog', { name: '布局与面板' })
  await page.getByRole('menuitem', { name: '窗口(W)' }).click()
  await page.getByRole('menuitem', { name: /布局与面板/ }).click()
  await dialog.getByRole('button', { name: /分区布局/ }).click()
  await expect(page.locator('.activity-bar')).toBeHidden()
  if (check) await check()
  await dialog.getByRole('button', { name: /默认布局/ }).click()
  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toHaveCount(0)
}
const screenshot = (page, info, name) =>
  page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
const tab = (page, name) => page.locator('.editor-tab').filter({ hasText: name })
const frame = (page, name) =>
  page.locator('.mdi-frame').filter({ has: page.locator('.mdi-caption').filter({ hasText: name }) })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const value = (el, key) => el.evaluate((node, name) => node[name], key)
const nativeSize = (app, width, height) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL() !== 'about:blank')
      if (win.isMaximized()) win.unmaximize()
      win.setSize(w, h)
    },
    [width, height]
  )
async function drag(page, handle, dx, dy, check, position) {
  const box = await handle.boundingBox()
  const x = box.x + (position?.x ?? box.width / 2),
    y = box.y + (position?.y ?? box.height / 2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 7 })
  if (check) await check()
  await page.mouse.up()
}
async function popup(app, action) {
  const ready = app.waitForEvent('window', { timeout: 8000 })
  await action()
  return ready
}
async function edit(root, label, newName) {
  await root.locator('tr.eyc-data-row td').filter({ hasText: label }).first().click()
  const input = root.locator('.eyc-cell-input')
  await input.fill(newName)
  await input.press('Enter')
  await expect(root.locator('.eyc-table-editor')).toContainText(newName)
}

module.exports = {
  scene,
  launch,
  menu,
  cycleLayouts,
  frame,
  tab,
  button,
  value,
  nativeSize,
  drag,
  popup,
  edit,
  screenshot,
}
