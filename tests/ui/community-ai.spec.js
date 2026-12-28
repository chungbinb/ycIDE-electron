const { test, expect } = require('@playwright/test')
const { rmSync } = require('node:fs')
const { launchIsolatedApp } = require('./helpers/launch-app')

test('社区模型未登录时显示社区入口，切换个人模型后不展示社区额度', async () => {
  const { app, userData } = await launchIsolatedApp()
  try {
    const main = await app.firstWindow()
    await main.getByRole('button', { name: 'AI 助手', exact: true }).click()
    const select = main.getByLabel('AI 模型', { exact: true })
    const quota = main.locator('.ai-composer .ycide-quota')
    await expect(select).toHaveValue('deepseek-flash')
    await select.selectOption('ycide:deepseek-flash')
    await expect(quota).toContainText('使用社区额度需先登录')
    await quota.getByRole('button', { name: '社区账号' }).click()
    await expect(main.getByRole('dialog', { name: 'ycIDE 社区账号' })).toContainText('使用社区账号登录')
    await main.keyboard.press('Escape')
    const results = await main.evaluate(async () => [
      await window.api.account.quota(),
      await window.api.ai.chat({ model: 'ycide:deepseek-flash', messages: [{ role: 'user', content: '测试' }] })
    ])
    for (const result of results) {
      expect(result.ok).toBe(false)
      expect(result.error).toContain('登录')
    }
    await select.selectOption('ycide:deepseek-pro')
    await expect(quota).toBeVisible()
    await select.selectOption('deepseek-flash')
    await expect(quota).toHaveCount(0)
  } finally {
    try { await app.close() } finally { rmSync(userData, { recursive: true, force: true }) }
  }
})
