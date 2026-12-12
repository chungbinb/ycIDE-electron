const { test, expect } = require('@playwright/test')
const { getAppRoot, launchApp, closeApp, themeListItem, readRootCssVar } = require('./helpers/theme-token-coverage-fixtures')

test('侧栏按需打开主题，复用配置页并支持分离、停靠和取消预览', async () => {
  const app = await launchApp(getAppRoot())
  const main = app.window
  try {
    await main.getByRole('button', { name: '插件', exact: true }).click()
    await main.locator('#sidebar-panel-plugins [data-plugin-id="ycide.build"]').click()
    await main.getByRole('button', { name: '主题管理器', exact: true }).click()
    await expect(main.locator('.pm-dialog')).toBeVisible()
    await expect(main.locator('.theme-manager-dialog')).toHaveCount(0)
    const search = main.getByRole('searchbox', { name: '搜索主题' })
    await search.fill('默认浅')
    await expect(themeListItem(main, '默认深色')).toHaveCount(0)
    await themeListItem(main, '默认浅色').click()
    await expect.poll(() => readRootCssVar(main, '--bg-primary')).toBe('#f5f5f5')
    expect(await main.evaluate(async () => (await window.api.theme.getCurrent()).effectiveThemeId)).toBe('默认深色')
    await search.press('Escape')
    await themeListItem(main, '默认深色').click()
    const tab = main.locator('.editor-tab-label').filter({ hasText: '主题 ·' })
    await expect(tab).toHaveText('主题 · 默认深色')
    const popup = app.electronApp.waitForEvent('window')
    await tab.dblclick()
    const detail = await popup
    await expect(detail.locator('.theme-manager-detail')).toBeVisible()
    await themeListItem(main, '默认浅色').click()
    await expect(detail.locator('.theme-manager-detail-row strong')).toHaveText('默认浅色')
    await detail.getByText('停靠到主窗口').click()
    await expect(tab).toHaveText('主题 · 默认浅色')
    await main.locator('.editor-tab-close[aria-label^="关闭 主题 ·"]').click()
    await expect.poll(() => readRootCssVar(main, '--bg-primary')).toBe('#1e1e1e')
    await expect(main.locator('.pm-dialog')).toBeVisible()
    await expect(search).toBeVisible()
  } finally {
    await closeApp(app)
  }
})
