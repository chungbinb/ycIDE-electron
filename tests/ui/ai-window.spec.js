const { test, expect } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')

test('AI 助手分离与停靠时保留输入、对话和生成中的回复', async () => {
  const { app } = await launchIsolatedApp()
  try {
    const main = await app.firstWindow()
    const errors = []
    main.on('pageerror', err => errors.push(err.message))
    // 仅在隔离的测试进程内模拟流式响应，不调用外部模型。
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('ai:chatStream')
      ipcMain.handle('ai:chatStream', (event, _, requestId) => new Promise(resolve => {
        event.sender.send('ai:chatStream:chunk', { requestId, delta: '正在分析' })
        ipcMain.once('test:finish', () => {
          event.sender.send('ai:chatStream:chunk', { requestId, delta: '，已完成' })
          resolve({ ok: true, message: '正在分析，已完成' })
        })
      }))
    })
    const toggle = main.getByRole('button', { name: 'AI 助手', exact: true })
    await toggle.click()
    const input = main.getByLabel('聊天输入')
    const footer = main.locator('.ai-composer-footer')
    for (const width of [420, 280]) {
      await main.locator('.ai-panel').evaluate((el, px) => { el.style.width = px + 'px' }, width)
      const model = await main.getByLabel('AI 模型', { exact: true }).boundingBox()
      const permission = await main.getByLabel('AI 权限').boundingBox()
      expect(permission.x).toBeGreaterThanOrEqual(model.x + model.width)
      expect(permission.y).toBe(model.y)
      expect(await footer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await main.locator('.ai-panel').evaluate(el => el.style.removeProperty('width'))
    await input.fill('分析当前项目')
    const detach = async (action) => {
      const ready = app.waitForEvent('window')
      await action()
      const child = await ready
      await expect(child.locator('.ai-workspace')).toBeVisible()
      await expect(main.locator('.ai-panel')).toHaveCount(0)
      return child
    }
    const popup = await detach(() => main.locator('.ai-window-action').click())
    await expect(popup.getByLabel('聊天输入')).toHaveValue('分析当前项目')
    await popup.getByLabel('聊天输入').press('Enter')
    await expect(popup.locator('.ai-msg-assistant')).toContainText('正在分析')
    await expect(popup.locator('.ai-elapsed')).toHaveText(/用时 [1-9]\d* 秒/)
    await popup.getByLabel('聊天输入').fill('下一条草稿')
    await toggle.click()
    await expect(popup.locator('.ai-rail-history button')).toHaveText('分析当前项目')
    await popup.getByText('停靠到主窗口').click()
    await expect(input).toHaveValue('下一条草稿')
    await app.evaluate(({ ipcMain }) => { ipcMain.emit('test:finish') })
    await expect(main.locator('.ai-msg-assistant')).toHaveText('正在分析，已完成')
    const second = await detach(() => main.locator('.ai-drag-title').dblclick())
    await second.getByRole('button', { name: '计划', exact: true }).click()
    await second.getByLabel('计划指令').fill('分步实现')
    await second.evaluate(() => window.close())
    await expect(main.getByLabel('计划指令')).toHaveValue('分步实现')
    const third = await detach(async () => {
      const box = await main.locator('.ai-drag-title').boundingBox()
      await main.mouse.move(box.x + 20, box.y + 10)
      await main.mouse.down()
      await main.mouse.move(box.x - 40, box.y + 10, { steps: 5 })
      await expect(main.locator('.editor-tab-preview.ready')).toBeVisible()
      await main.mouse.up()
    })
    await third.getByRole('button', { name: '问答', exact: true }).click()
    await expect(third.getByLabel('聊天输入')).toHaveValue('下一条草稿')
    await expect(third.locator('.ai-msg-assistant')).toHaveText('正在分析，已完成')
    await third.getByText('停靠到主窗口').click()
    await expect(input).toHaveValue('下一条草稿')
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})
