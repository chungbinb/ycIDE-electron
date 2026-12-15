const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { launchIsolatedApp } = require('./helpers/launch-app')
const { closeAppDiscardingChanges } = require('./helpers/close-app')

async function withNativeProject(id, verify) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ycide-' + id + '-'))
  const { app, userData } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    await page.locator('.titlebar').waitFor()
    expect((await page.evaluate(name => window.api.library.load(name), id)).success).toBe(true)
    await page.getByRole('menuitem', { name: '文件(F)', exact: true }).click()
    await page.getByRole('menuitem', { name: /新建项目/ }).click()
    const dialog = page.getByRole('dialog', { name: '新建项目' })
    await dialog.getByRole('combobox', { name: '目标平台' }).selectOption('windows')
    await dialog.getByLabel('窗口 UI 支持库：', { exact: true }).selectOption('ycide.krnln.win32')
    await dialog.getByLabel('项目名称：', { exact: true }).fill(id + 'Test')
    await dialog.locator('.np-path-row input').fill(directory)
    await dialog.getByRole('button', { name: '确认创建项目' }).click()
    await verify(page, path.join(directory, id + 'Test', '_启动窗口.efw'))
  } finally {
    await closeAppDiscardingChanges(app)
    fs.rmSync(directory, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

test('原生窗口从工具箱添加 ycUI按钮，设置圆角和主色后保存', async () => {
  await withNativeProject('ycui', async (page, form) => {
    await page.getByLabel('组件分类').selectOption({ label: 'Direct2D控件' })
    await page.getByRole('button', { name: 'ycUI按钮 (ycui)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 100, y: 120 } })
    const button = page.locator('.vd-preview-ycui-button')
    await expect(button).toBeVisible()
    await expect(page.locator('select[title="选择并加入事件处理子程序"] option').filter({ hasText: '被单击' })).toHaveCount(1)
    await page.getByRole('button', { name: /编辑圆角半径，当前值/ }).click()
    const radius = page.getByRole('textbox', { name: '编辑圆角半径', exact: true })
    await radius.fill('12')
    await radius.press('Enter')
    await page.locator('.prop-row', { hasText: '主色模式' }).locator('select').selectOption({ label: '真' })
    await expect(button).toHaveCSS('border-radius', '12px')
    await expect(button).toHaveCSS('background-color', 'rgb(15, 108, 189)')
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'ycui', typeId: 'ycButton', properties: { 圆角半径: 12, 主色模式: true },
    })
  })
})

test('图形窗口在设计器显示四个图形事件，保存比例和编辑设置', async () => {
  await withNativeProject('figures', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^GDI控件$/ })
    await expect(group).toHaveCount(1)
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button', { name: '图形窗口 (figures)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 100, y: 120 } })
    await expect(page.locator('.vd-preview-drawpanel')).toBeVisible()
    const events = page.locator('select[title="选择并加入事件处理子程序"] option')
    await expect(events.filter({ hasText: '图形鼠标' })).toHaveCount(4)
    await page.getByRole('button', { name: /编辑显示比例，当前值/ }).click()
    const zoom = page.getByRole('textbox', { name: '编辑显示比例', exact: true })
    await zoom.fill('150')
    await zoom.press('Enter')
    await page.locator('.prop-row', { hasText: '允许编辑文本' }).locator('select').selectOption({ label: '真' })
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'figures', typeId: 'FigureWindow', properties: { 显示比例: 150, 允许编辑文本: true },
    })
  })
})

test('加载转换后的界面库并在侧栏搜索成员命令', async () => {
  const { app } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    await page.locator('.titlebar').waitFor()
    const result = await page.evaluate(() => window.api.library.load('iext'))
    expect(result.success).toBe(true)
    await page.getByTitle('支持库', { exact: true }).first().click()
    const panel = page.locator('#sidebar-panel-library')
    await expect(panel.getByText('扩展界面支持库一（仅接口）', { exact: true })).toBeVisible()
    await panel.getByRole('searchbox').fill('取缩进层次')
    await expect(panel.getByText('取缩进层次', { exact: true })).toBeVisible()
    await expect(panel.getByText('树型框', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('数据图表支持库的三个图表可用，设计器预览标题并保存双精度数值', async () => {
  await withNativeProject('echartbar', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^GDI控件$/ })
    await categories.selectOption(await group.getAttribute('value'))
    for (const type of ['柱状图控件', '饼形图控件', '曲线图控件']) {
      await expect(page.getByRole('button', { name: type + ' (echartbar)', exact: true })).toBeVisible()
    }
    await page.getByRole('button', { name: '柱状图控件 (echartbar)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 60, y: 60 } })
    const preview = page.locator('.vd-preview-chart')
    await expect(preview).toBeVisible()
    for (const [key, value] of [['标题文字', '测试销售额'], ['当前数据值', '12.375'], ['显示小数位', '3']]) {
      await page.getByRole('button', { name: new RegExp('^编辑' + key + '(，|$)') }).click()
      const input = page.getByRole('textbox', { name: '编辑' + key, exact: true })
      await input.fill(value)
      await input.press('Enter')
    }
    await expect(preview).toContainText('测试销售额')
    await expect(preview).toContainText('12.375')
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'echartbar', typeId: 'BarChart', properties: { 标题文字: '测试销售额', 当前数据值: 12.375, 显示小数位: 3 },
    })
  })
})

test('ZIP压缩作为功能组件保存，提供压缩及解压缩进度事件', async () => {
  await withNativeProject('ecompress', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^功能组件$/ })
    await expect(group).toHaveCount(1)
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button', { name: 'ZIP压缩 (ecompress)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 90, y: 90 } })
    await expect(page.locator('.vd-preview-zip')).toHaveText('ZIP')
    const events = page.locator('select[title="选择并加入事件处理子程序"]')
    const options = events.locator('option')
    const progress = options.filter({ hasText: /^[✓\s]*压缩进度$/ })
    await expect(progress).toHaveCount(1)
    await expect(options.filter({ hasText: /^[✓\s]*解压缩进度$/ })).toHaveCount(1)
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      type: 'ZIP压缩', libraryId: 'ecompress', typeId: 'ZIP', width: 32, height: 32,
    })
    await events.selectOption(await progress.getAttribute('value'))
    await expect(page.getByText('已完成百分比', { exact: true }).first()).toBeVisible()
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(form.replace(/\.efw$/, '.eyc'), 'utf8'))
      .toMatch(/\.子程序\s+_\S+_压缩进度,\s*逻辑型[\s\S]*\.参数\s+已完成百分比,\s*整数型/)
  })
})
