const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const {
  scene,
  launch,
  cycleLayouts,
  tab,
  button,
  nativeSize,
  drag,
  popup,
  edit,
  screenshot,
} = require('./workbench-fixture')

const windowMenu = (page) => page.getByRole('menuitem', { name: '窗口(W)' })
const currentMenu = (page) => page.locator('.titlebar-dropdown:visible')

test('空窗口的保存、编译、逐过程与菜单状态一致，可从键盘管理窗口', async ({}, info) => {
  const files = scene(info)
  await launch(
    info,
    files,
    async ({ page, app }) => {
      for (const [label, action] of [
        ['文件', '保存'],
        ['编译', '普通编译'],
        ['调试', '逐过程'],
      ]) {
        const opener = page.locator('.titlebar-menu-item > button').filter({ hasText: new RegExp('^' + label) })
        await expect(button(page, action)).toBeDisabled()
        await opener.click()
        await expect(
          currentMenu(page).getByRole('menuitem', { name: new RegExp('^' + action + '[(]') })
        ).toBeDisabled()
        await opener.click()
      }
      for (const key of ['Control+s', 'Control+F7', 'F10']) await page.keyboard.press(key)
      expect(app.windows()).toHaveLength(1)
      await windowMenu(page).focus()
      await page.keyboard.press('ArrowDown')
      await expect(currentMenu(page).getByRole('menuitem', { name: /布局与面板/ })).toBeFocused()
      await page.keyboard.press('End')
      await expect(currentMenu(page).getByRole('menuitem', { name: /窗口列表/ })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(windowMenu(page)).toBeFocused()
      await page.keyboard.press('ArrowLeft')
      await expect(windowMenu(page)).not.toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(windowMenu(page)).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(currentMenu(page).getByRole('menuitem', { name: /布局与面板/ })).toBeFocused()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('dialog', { name: '布局与面板' })
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    },
    { empty: true }
  )
})

test('按键和拖动重排文件，撤销留给搜索输入，未提交的最后一字可随切页保存', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page, app, command }) => {
    const a = tab(page, '甲组'),
      b = tab(page, '乙组')
    const order = () =>
      page
        .locator('.editor-tab-label')
        .evaluateAll((nodes) =>
          nodes
            .map((n) => (n.textContent.includes('甲组') ? '甲' : n.textContent.includes('乙组') ? '乙' : '窗'))
            .join('')
        )
    await a.press('Alt+ArrowRight')
    await expect.poll(order).toBe('乙甲窗')
    const src = await a.boundingBox(),
      target = await b.boundingBox()
    await drag(page, a, target.x - src.x, 0)
    await expect.poll(order).toBe('甲乙窗')
    expect(app.windows()).toHaveLength(1)
    await page.locator('tr.eyc-data-row td').filter({ hasText: '计算甲' }).first().click()
    await page.locator('.eyc-cell-input').fill('最后一个字甲')
    await page.keyboard.press('Control+Tab')
    await expect(b).toHaveClass(/active/)
    await expect(a.locator('.editor-tab-modified')).toHaveCount(1)
    await expect(
      page.locator('.tree-item').filter({ hasText: '乙程序集' }).locator('.tree-item-modified-dot')
    ).toHaveCount(0)
    await expect(
      page.locator('.tree-item').filter({ hasText: '甲程序集' }).locator('.tree-item-modified-dot')
    ).toHaveCount(1)
    await edit(page, '计算乙', '另一个字乙')
    await page.keyboard.press('Control+f')
    const search = page.getByLabel('查找内容')
    await search.fill('')
    await search.pressSequentially('query')
    await search.press('Control+z')
    await expect(search).toHaveValue('')
    await expect(b.locator('.editor-tab-modified')).toBeVisible()
    await page.keyboard.press('Escape')
    await command('file:saveAll')
    await expect.poll(() => fs.readFileSync(files.a, 'utf8')).toContain('最后一个字甲')
    expect(fs.readFileSync(files.a, 'utf8')).toContain('返回 (11)')
    await expect.poll(() => fs.readFileSync(files.b, 'utf8')).toContain('另一个字乙')
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
    const child = await popup(app, () => command('window:detach'))
    await expect(child.locator('.eyc-table-editor')).toContainText('另一个字乙')
    await windowMenu(page).click()
    await expect(currentMenu(page).getByRole('menuitem', { name: /最大化或还原当前文档/ })).toBeDisabled()
    await currentMenu(page)
      .getByRole('menuitem', { name: /停靠当前文档/ })
      .click()
    await expect.poll(() => app.windows().length).toBe(1)
    await expect(b).toHaveClass(/active/)
  })
})

test('关闭工程和主窗取消时保留文档，未命名文件取消另存后仍能完成批量保存', async ({}, info) => {
  const files = scene(info)
  const target = info.outputPath('另存文档.txt')
  await launch(info, files, async ({ page, app, command }) => {
    await app.evaluate(({ dialog, app }, destination) => {
      let calls = 0
      dialog.showMessageBox = async (...args) => {
        if (args.at(-1).title !== '未保存更改') throw Error('意外对话框')
        calls++
        return { response: calls < 3 ? 2 : 0 }
      }
      let saves = 0
      dialog.showSaveDialog = async () =>
        ++saves === 1 ? { canceled: true } : { canceled: false, filePath: destination }
      app.testCounts = () => [calls, saves]
    }, target)
    const counts = () => app.evaluate(({ app }) => app.testCounts())
    await edit(page, '计算甲', '取消时保留')
    await command('window:columns')
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await command('file:closeProject')
    await expect.poll(counts).toEqual([1, 0])
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await command('file:exit')
    await expect.poll(counts).toEqual([2, 0])
    await expect(page.locator('.mdi-frame.is-active')).toContainText('取消时保留')
    expect(fs.readFileSync(files.a, 'utf8')).toContain('计算甲')
    await command('file:newFile')
    const text = page.locator('.mdi-frame.is-active .monaco-editor')
    await text.locator('.view-lines').first().click()
    await page.keyboard.type('unsaved draft')
    await expect(text.locator('.view-lines')).toContainText('unsaved draft')
    await command('file:closeProject')
    await expect.poll(counts).toEqual([3, 1])
    await expect(text.locator('.view-lines')).toContainText('unsaved draft')
    await expect(page.locator('.editor-tab-modified')).toHaveCount(1)
    await expect(page.locator('.mdi-frame')).toHaveCount(4)
    expect(fs.existsSync(target)).toBe(false)
    await command('file:saveAll')
    await expect.poll(counts).toEqual([3, 2])
    await expect.poll(() => fs.existsSync(target) && fs.readFileSync(target, 'utf8')).toContain('unsaved draft')
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
    expect(fs.readFileSync(files.a, 'utf8')).toContain('取消时保留')
    await command('file:closeProject')
    await expect(page.locator('.editor-tab')).toHaveCount(0)
    await expect(page.locator('.mdi-frame')).toHaveCount(0)
  })
})

test('切换布局后真实终端保留进程环境，AI 面板可用键盘调整及取消拖动', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page }) => {
    const terminal = page.getByRole('tab', { name: '终端' })
    await terminal.click()
    const snapshot = () => page.evaluate(() => window.api.terminal.getSnapshot())
    const send = (text) => page.evaluate((text) => window.api.terminal.send(text), text)
    await expect.poll(async () => (await snapshot()).running).toBe(true)
    const cmd = process.platform === 'win32'
    expect(await send(cmd ? 'set YCIDE_TEST_SK=kept' : 'export YCIDE_TEST_SK=kept')).toMatchObject({ ok: true })
    await expect.poll(async () => (await snapshot()).output.join('')).toContain('YCIDE_TEST_SK=kept')
    await cycleLayouts(page)
    await expect(terminal).toHaveAttribute('aria-selected', 'true')
    expect(await send(cmd ? 'echo status-%YCIDE_TEST_SK%' : 'echo status-$YCIDE_TEST_SK')).toMatchObject({
      ok: true,
    })
    await expect.poll(async () => (await snapshot()).output.join('')).toContain('status-kept')
    await expect(page.locator('.output-terminal-xterm')).toBeVisible()
    // 先让本用例打开的测试 shell 正常退出，再结束 Electron 的隔离进程。
    await send('exit')
    await expect.poll(async () => (await snapshot()).running).toBe(false)
    await button(page, 'AI 助手').click()
    const resize = page.getByRole('separator', { name: '调整 AI 面板宽度' })
    await resize.press('Shift+ArrowLeft')
    await expect(resize).toHaveAttribute('aria-valuenow', '452')
    await resize.press('Enter')
    await expect(resize).toHaveAttribute('aria-valuenow', '420')
    await drag(page, resize, 35, 0, async () => {
      await expect(resize).toHaveAttribute('aria-valuenow', '385')
      await page.keyboard.press('Escape')
    })
    await expect(resize).toHaveAttribute('aria-valuenow', '420')
  })
})

for (const scale of [1, 1.25, 1.5, 2])
  test('工作区缩放 ' + scale * 100 + '% 时窗口仍可操作，显示区域变化后主窗和浮窗均可找回', async ({}, info) => {
    const files = scene(info)
    await launch(
      info,
      files,
      async ({ page, app, command }) => {
        expect(await page.evaluate(() => window.devicePixelRatio)).toBeCloseTo(scale, 2)
        const displays = await app.evaluate(({ screen }) =>
          screen.getAllDisplays().map(({ workArea, scaleFactor }) => ({ workArea, scaleFactor }))
        )
        await info.attach('显示区域', { body: JSON.stringify(displays), contentType: 'application/json' })
        await command('window:columns')
        await expect(page.locator('.mdi-frame')).toHaveCount(3)
        await page.getByRole('tab', { name: '提示', exact: true }).click()
        const fits = async (locator) =>
          locator.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1
          })
        if (scale === 1)
          for (const [w, h] of [
            [1366, 768],
            [1412, 1048],
            [1920, 1080],
          ]) {
            await nativeSize(app, w, h)
            await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([w, h])
            await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
            await expect.poll(() => fits(windowMenu(page))).toBe(true)
            await screenshot(page, info, w + 'x' + h)
          }
        await windowMenu(page).click()
        await expect.poll(() => fits(currentMenu(page))).toBe(true)
        await currentMenu(page)
          .getByRole('menuitem', { name: /布局与面板/ })
          .click()
        const dialog = page.getByRole('dialog', { name: '布局与面板' })
        await expect.poll(() => fits(dialog)).toBe(true)
        await button(dialog, '完成').click()
        const child = await popup(app, () => command('window:detach'))
        await expect(child.locator('.editor-floating-header')).toBeVisible()
        const checkWindows = () =>
          app.evaluate(({ screen, BrowserWindow }) =>
            BrowserWindow.getAllWindows().map((w) => {
              const r = w.getBounds()
              const a = screen.getDisplayMatching(r).workArea
              return (
                r.x >= a.x - 1 &&
                r.y >= a.y - 1 &&
                r.x + r.width <= a.x + a.width + 1 &&
                r.y + r.height <= a.y + a.height + 1
              )
            })
          )
        for (const event of ['display-removed', 'display-metrics-changed']) {
          // 对真实的 BrowserWindow 调用已注册的 Electron 事件处理器。只在测试进程中模拟显示器通知。
          await app.evaluate(({ screen, BrowserWindow }) => {
            const minX = Math.min(...screen.getAllDisplays().map((d) => d.workArea.x))
            for (const w of BrowserWindow.getAllWindows()) {
              if (w.isMaximized()) w.unmaximize()
              w.setPosition(minX - 80, 0)
            }
          })
          await expect.poll(checkWindows).toEqual([false, false])
          await app.evaluate(
            ({ screen }, name) => screen.emit(name, {}, screen.getPrimaryDisplay(), ['workArea', 'scaleFactor']),
            event
          )
          await expect.poll(checkWindows).toEqual([true, true])
        }
        // 拔屏时非普通窗口先保持状态，真正退出最大化、全屏或最小化后再恢复正常矩形。
        if (scale === 1) {
          for (const state of ['maximized', 'fullscreen', 'minimized']) {
            const changeState = (enter) =>
              app.evaluate(({ BrowserWindow }, { state, enter }) => {
                for (const w of BrowserWindow.getAllWindows()) {
                  if (state === 'fullscreen') w.setFullScreen(enter)
                  else if (state === 'maximized') {
                    if (enter) w.maximize()
                    else w.unmaximize()
                  } else if (enter) w.minimize()
                  else w.restore()
                }
              }, { state, enter })
            const inState = () =>
              app.evaluate(({ BrowserWindow }, state) =>
                BrowserWindow.getAllWindows().map((w) =>
                  state === 'fullscreen' ? w.isFullScreen() : state === 'maximized' ? w.isMaximized() : w.isMinimized()
                ), state)
            await app.evaluate(({ screen, BrowserWindow }) => {
              const x = Math.min(...screen.getAllDisplays().map((d) => d.workArea.x)) - 80
              for (const w of BrowserWindow.getAllWindows()) w.setPosition(x, 0)
            })
            await expect.poll(checkWindows).toEqual([false, false])
            await changeState(true)
            await expect.poll(inState).toEqual([true, true])
            await app.evaluate(({ screen }) => screen.emit('display-removed', {}, screen.getPrimaryDisplay()))
            expect(await inState()).toEqual([true, true])
            await changeState(false)
            await expect.poll(inState).toEqual([false, false])
            await expect.poll(checkWindows, { message: '退出 ' + state + ' 后收回屏外边界' }).toEqual([true, true])
          }
        }
        await expect.poll(() => fits(child.locator('.editor-floating-header'))).toBe(true)
        await button(child, '停靠到主窗口').click()
        await expect(page.locator('.mdi-frame')).toHaveCount(3)
        await screenshot(page, info, '缩放-' + scale)
      },
      { scale }
    )
  })
