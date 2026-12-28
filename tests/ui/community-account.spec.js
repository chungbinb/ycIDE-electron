const { rmSync } = require('node:fs')
const { test, expect } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')
const { chooseThemeFromTitlebar, THEME_IDS } = require('./helpers/theme-baseline-fixtures')

test('社区账号面板随主题和主活动栏切换，支持键盘和点击外部关闭', async () => {
  const { app, userData } = await launchIsolatedApp()
  try {
    const win = await app.firstWindow()
    const bar = win.getByRole('navigation', { name: '主活动栏' })
    const toggle = bar.getByRole('button', { name: '社区账号', exact: true })
    const panel = win.getByRole('dialog', { name: 'ycIDE 社区账号' })
    const login = panel.getByRole('button', { name: '使用社区账号登录' })
    const background = () => panel.evaluate(el => getComputedStyle(el).backgroundColor)

    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(login).toBeVisible()
    await expect(panel.getByText('bbs.ycide.dev')).toBeVisible()
    await expect(panel).toBeInViewport({ ratio: 1 })
    expect((await panel.boundingBox()).x).toBeGreaterThan((await bar.boundingBox()).x)
    await login.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(toggle).toBeFocused()

    await chooseThemeFromTitlebar(win, THEME_IDS.dark)
    await toggle.click()
    const dark = await background()
    await win.locator('#workbench-side-panel').click()
    await expect(panel).toHaveCount(0)

    await chooseThemeFromTitlebar(win, THEME_IDS.light)
    await bar.click({ button: 'right', position: { x: 8, y: 8 } })
    await win.getByText('将主活动栏切换到右侧', { exact: true }).click()
    await toggle.click()
    await expect(panel).toBeInViewport({ ratio: 1 })
    await expect.poll(background).not.toBe(dark)
    const bounds = await panel.boundingBox()
    expect(bounds.x + bounds.width).toBeLessThan((await bar.boundingBox()).x)
    await panel.getByRole('button', { name: '关闭账号面板' }).click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toBeFocused()
    expect(await win.evaluate(() => window.api.account.run('status'))).toEqual({ phase: 'signedOut' })
  } finally {
    try { await app.close() } finally { rmSync(userData, { recursive: true, force: true }) }
  }
})
