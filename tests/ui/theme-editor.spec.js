const fs = require('node:fs')
const path = require('node:path')
const { test: base, expect } = require('@playwright/test')
const {
  getAppRoot, prepareThemeApp, launchApp, closeApp, switchThemeFromMenu,
  openThemeManager, setColorTokenByLabel, readRootCssVar,
} = require('./helpers/theme-token-coverage-fixtures')

const source = [
  '.版本 2', '.程序集 订单处理', '', '.子程序 计算金额, 整数型',
  '.局部变量 单价, 整数型', '.局部变量 件数, 整数型', '',
  '单价 ＝ 24680', '件数 ＝ 2', '返回 (单价 × 件数)', '',
].join('\n')

const test = base.extend({
  ide: async ({}, use, info) => {
    const root = getAppRoot()
    const dir = prepareThemeApp(root)
    // 自定义数字颜色和表格背景与两套内置默认值都不同，能检出只切换
    // 明暗模式、没有把配色传给编辑器的情况。
    const custom = JSON.parse(fs.readFileSync(path.join(dir, 'themes', '默认深色.json'), 'utf8'))
    custom.name = '订单配色'
    custom.colors['--syntax-number'] = '#5eead4'
    custom.colors['--table-bg'] = '#172033'
    fs.writeFileSync(path.join(dir, 'themes', custom.name + '.json'), JSON.stringify(custom))
    const file = info.outputPath('订单处理.eyc')
    fs.writeFileSync(file, source)
    const app = await launchApp(root, [file])
    try {
      await expect(app.window.locator('.eyc-table-editor')).toBeVisible()
      await use({ ...app, file })
    } finally {
      await closeApp(app)
    }
  },
})

async function switchEditor(page, mode) {
  await page.locator('.editor-tab-label').filter({ hasText: '订单处理' }).click({ button: 'right' })
  await page.getByText('切换为' + mode + '模式', { exact: true }).click()
}

test('QUAL-01 Monaco 文本模式随主题更新背景和实际数字颜色', async ({ ide }) => {
  const page = ide.window
  await switchEditor(page, '文本')
  const editor = page.locator('.editor-eyc-textmode-main .monaco-editor')
  const number = editor.locator('.view-line').getByText('24680', { exact: true })
  await expect(number).toBeVisible()
  for (const [name, background, color] of [
    ['默认浅色', 'rgb(255, 255, 255)', 'rgb(9, 134, 88)'],
    ['默认深色', 'rgb(30, 30, 30)', 'rgb(181, 206, 168)'],
    ['订单配色', 'rgb(30, 30, 30)', 'rgb(94, 234, 212)'],
  ]) {
    await switchThemeFromMenu(page, name)
    await expect(editor.locator('.monaco-editor-background').first()).toHaveCSS('background-color', background)
    await expect(number).toHaveCSS('color', color)
  }
})

test('QUAL-01 打开 .eyc 自动使用表格，切换主题保留当前表格和声明', async ({ ide }) => {
  const page = ide.window
  const table = page.locator('.eyc-table-editor')
  const declarations = table.locator('.eyc-block-content tr.eyc-data-row')
  await expect(declarations.filter({ hasText: '计算金额' })).toContainText('整数型')
  const mounted = await table.elementHandle()
  for (const [name, color] of [['默认浅色', 'rgb(255, 255, 255)'], ['订单配色', 'rgb(23, 32, 51)']]) {
    await switchThemeFromMenu(page, name)
    await expect(table).toHaveCSS('background-color', color)
    expect(await mounted.evaluate(el => el.isConnected)).toBe(true)
    await expect(declarations.filter({ hasText: '单价' })).toContainText('整数型')
    await expect(page.locator('.monaco-editor:visible')).toHaveCount(0)
  }
  await switchEditor(page, '文本')
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('计算金额')
  await switchEditor(page, '表格')
  await expect(declarations.filter({ hasText: '计算金额' })).toBeVisible()
})

test('QUAL-01 切换主题后能拖选变量行、编辑单元格并保存源码', async ({ ide }) => {
  const page = ide.window
  await switchThemeFromMenu(page, '默认浅色')
  const table = page.locator('.eyc-table-editor')
  await expect(table).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  const rows = table.locator('.eyc-block-content tr.eyc-data-row')
  const price = rows.getByText('单价', { exact: true })
  const count = rows.getByText('件数', { exact: true })
  await price.dragTo(count)
  const selected = table.locator('.eyc-block-content tr.eyc-data-row.eyc-line-selected')
  await expect(selected).toHaveCount(2)
  await expect(selected.locator('td:first-child')).toHaveText(['单价', '件数'])
  await expect(selected.first().locator('td').first()).toHaveCSS('background-color', 'rgb(207, 230, 255)')
  await count.click()
  const input = rows.locator('input.eyc-cell-input')
  await expect(input).toHaveValue('件数')
  await input.fill('数量')
  // 直接在当前输入框按 Tab。最后一行按 Enter 会再插入一条声明。
  await page.keyboard.press('Tab')
  await expect(rows.getByText('数量', { exact: true })).toBeVisible()
  // 等过实时预览的节流周期，再核对两个引用。避免刚提交正确又被之前的草稿覆盖。
  await page.waitForTimeout(80)
  const code = table.locator('.eyc-code-line')
  await expect(code.filter({ hasText: '数量' })).toHaveCount(2)
  await page.keyboard.press('Control+s')
  await expect.poll(() => fs.readFileSync(ide.file, 'utf8')).toContain('.局部变量 数量, 整数型')
  const saved = fs.readFileSync(ide.file, 'utf8')
  expect(saved).toContain('数量 ＝ 2')
  expect(saved).toContain('单价 × 数量')
  expect(saved).not.toContain('件数')
  expect(saved.split(/\r?\n/).filter(line => line.startsWith('.局部变量 '))).toEqual([
    '.局部变量 单价, 整数型', '.局部变量 数量, 整数型',
  ])
})

test('QUAL-01 查看菜单切换主题时保留取消的草稿，确认放弃后才应用新主题', async ({ ide }) => {
  const page = ide.window
  const current = () => page.evaluate(async () => (await window.api.theme.getCurrent()).effectiveThemeId)
  await switchThemeFromMenu(page, '默认深色')
  await expect.poll(current).toBe('默认深色')
  const manager = await openThemeManager(ide)
  await setColorTokenByLabel(manager, '基础文本/背景-主文本', '#ace024')
  await expect.poll(() => readRootCssVar(page, '--text-primary')).toBe('#ace024')
  await require('./workbench-fixture').cycleLayouts(page)
  await expect.poll(() => readRootCssVar(page, '--text-primary')).toBe('#ace024')
  await expect(manager.getByRole('button', { name: '撤销上一步' })).toBeEnabled()
  // 仅替代原生确认框的用户选择，仍从查看 → 主题触发实际命令和持久化。
  await page.evaluate(() => {
    window.__themeDecisions = []
    window.__ycideTestThemeDraftCloseDecision = () => {
      const choice = window.__themeDecisions.length ? 'discard' : 'continue'
      window.__themeDecisions.push(choice)
      return choice
    }
  })
  await switchThemeFromMenu(page, '默认浅色')
  await expect.poll(() => page.evaluate(() => window.__themeDecisions)).toEqual(['continue'])
  expect(await current()).toBe('默认深色')
  expect(await readRootCssVar(page, '--text-primary')).toBe('#ace024')
  await expect(manager.getByRole('button', { name: '撤销上一步' })).toBeEnabled()
  await switchThemeFromMenu(page, '默认浅色')
  await expect.poll(current).toBe('默认浅色')
  expect(await page.evaluate(() => window.__themeDecisions)).toEqual(['continue', 'discard'])
  await expect.poll(() => readRootCssVar(page, '--text-primary')).toBe('#1f2328')
})
