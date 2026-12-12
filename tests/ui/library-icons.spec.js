const { test, expect } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')
const { switchThemeFromMenu } = require('./helpers/theme-token-coverage-fixtures')

test('支持库轮廓跟随主题，列表框保留蓝色细节', async () => {
  const { app } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    await page.getByTitle('支持库', { exact: true }).first().click()
    const panel = page.locator('#sidebar-panel-library')
    const row = label => panel.locator(`[aria-label^="${label}"]`).first()
    await row('支持库 系统核心支持库').click()
    await row('数据类型分组').click()
    await row('窗口组件 按钮，').click()
    for (const theme of ['默认浅色', '默认深色']) {
      await switchThemeFromMenu(page, theme)
      for (const label of ['支持库 系统核心支持库', '窗口组件 按钮，', '窗口组件 标签，', '属性分组', '窗口组件 横向滚动条，', '窗口组件 列表框，']) {
        const icon = row(label).locator('.vs-icon')
        const outline = icon.locator('[class$="__light-defaultgrey"]').first()
        await expect(outline).toHaveCSS('fill', await icon.evaluate(el => getComputedStyle(el).color))
      }
      await expect(row('窗口组件 列表框，').locator('[class$="__light-blue"]').first()).toHaveCSS('fill', 'rgb(0, 93, 186)')
    }
  } finally {
    await app.close()
  }
})
