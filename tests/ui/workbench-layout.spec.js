const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const {
  scene,
  launch,
  menu,
  frame,
  tab,
  button,
  value,
  nativeSize,
  drag,
  popup,
  edit,
  screenshot,
} = require('./workbench-fixture')

test('三个子窗口能平铺、层叠、缩放、拖出、召回和回到标签', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ app, page, command }) => {
    await expect(tab(page, '甲组')).toHaveClass(/active/)
    await menu(page, /多文档模式/)
    const a = frame(page, '甲组'),
      b = frame(page, '乙组'),
      d = frame(page, '主窗')
    await expect(page.locator('.mdi-frame:visible')).toHaveCount(3)
    await expect(a).toHaveClass(/is-active/)
    await expect(d.locator('.vd-form-canvas')).toBeVisible()
    await menu(page, /纵向平铺/)
    await expect
      .poll(async () => (await a.boundingBox()).x + (await a.boundingBox()).width)
      .toEqual((await b.boundingBox()).x)
    await screenshot(page, info, '纵向平铺')
    await b.locator('tr.eyc-data-row td').filter({ hasText: '计算乙' }).first().click()
    await expect(b.locator('.eyc-cell-input')).toBeFocused()
    await expect(b).toHaveClass(/is-active/)
    await b.locator('.eyc-cell-input').press('Enter')
    await button(b, '最小化文档').click()
    await expect(b).toBeHidden()
    await expect(tab(page, '乙组')).toHaveAttribute('data-minimized', 'true')
    await menu(page, /横向平铺/)
    await expect
      .poll(async () => (await a.boundingBox()).y + (await a.boundingBox()).height)
      .toEqual((await d.boundingBox()).y)
    await expect(b).toBeHidden()
    await page.keyboard.press('Control+Shift+w')
    const list = page.getByRole('dialog', { name: '窗口列表' })
    await expect(list.getByRole('button', { name: /乙组.*已最小化/ })).toBeVisible()
    await list.getByLabel('筛选窗口').fill('乙组')
    await list.getByLabel('筛选窗口').press('Enter')
    await expect(b).toBeVisible()
    await expect(b).toHaveClass(/is-active/)
    await menu(page, /层叠窗口/)
    const original = await b.boundingBox()
    const caption = b.locator('.mdi-caption')
    await drag(page, caption, 32, 20, null, { x: 28, y: 16 })
    await expect.poll(async () => (await b.boundingBox()).x).toBe(original.x + 32)
    await drag(page, b.locator('.grip-se'), -55, -20)
    await expect.poll(async () => (await b.boundingBox()).width).toBe(original.width - 55)
    const moved = await b.boundingBox()
    await drag(page, caption, 44, 6, () => page.keyboard.press('Escape'), { x: 32, y: 14 })
    expect(await b.boundingBox()).toEqual(moved)
    await caption.dblclick({ position: { x: 56, y: 16 } })
    await expect(b).toHaveAttribute('data-maximized', 'true')
    expect((await b.boundingBox()).width).toEqual(await value(page.locator('.mdi-stage'), 'clientWidth'))
    await button(b, '还原文档').click()
    expect(await b.boundingBox()).toEqual(moved)
    const child = await popup(app, () =>
      drag(
        page,
        caption,
        -200,
        0,
        async () => {
          await expect(page.locator('.mdi-detach-hint')).toBeVisible()
        },
        { x: 32, y: 16 }
      )
    )
    await expect(child.locator('.eyc-table-editor')).toContainText('计算乙')
    await expect(b).toHaveCount(0)
    await child.evaluate(() => window.close())
    await expect(b).toBeVisible()
    await expect(b).toHaveClass(/is-active/)
    // 视图停靠和系统归还键盘焦点分别完成，两个条件都要验证。
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
    await page.keyboard.press('Control+Tab')
    await expect(d).toHaveClass(/is-active/)
    await page.keyboard.press('Control+Shift+Tab')
    await expect(b).toHaveClass(/is-active/)
    const detached = await popup(app, () => menu(page, /分离当前文档/))
    await expect(detached.locator('.eyc-table-editor')).toBeVisible()
    await command('window:recall')
    await expect.poll(() => app.windows().length).toBe(1)
    await expect(b).toBeVisible()
    await menu(page, /标签页模式/)
    await expect(page.locator('.mdi-frame')).toHaveCount(0)
    await expect(tab(page, '乙组')).toHaveClass(/active/)
    await expect(page.locator('.eyc-table-editor')).toContainText('计算乙')
  })
})

test('同名文件各自保存和撤销，分离键盘、主菜单、工具栏只作用一次', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page, app, command }) => {
    await edit(page, '计算甲', '待保存甲')
    await tab(page, '乙组').click()
    await edit(page, '计算乙', '待撤销乙')
    const child = await popup(app, () => tab(page, '乙组').dblclick())
    await expect(child.locator('.eyc-table-editor')).toContainText('待撤销乙')
    await tab(page, '甲组').click()
    await button(page, '保存').click()
    await expect.poll(() => fs.readFileSync(files.a, 'utf8')).toContain('待保存甲')
    expect(fs.readFileSync(files.b, 'utf8')).not.toContain('待撤销乙')
    await child.bringToFront()
    await child.locator('.editor-floating-header span').click()
    await child.keyboard.press('Control+z')
    await expect(child.locator('.eyc-table-editor')).toContainText('计算乙')
    await expect(child.locator('.editor-floating-header')).not.toContainText('●')
    await child.keyboard.press('Control+y')
    await expect(child.locator('.eyc-table-editor')).toContainText('待撤销乙')
    await child.locator('tr.eyc-data-row td').filter({ hasText: '待撤销乙' }).first().click()
    await child.locator('.eyc-cell-input').fill('修改乙')
    await child.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(files.b, 'utf8')).toContain('修改乙')
    expect(fs.readFileSync(files.a, 'utf8')).not.toContain('修改乙')
    await command('window:recall')
    await expect(tab(page, '乙组')).toHaveClass(/active/)
    await command('window:columns')
    await edit(frame(page, '甲组'), '待保存甲', '新的甲')
    await edit(frame(page, '乙组'), '修改乙', '新的乙')
    await page.getByRole('menuitem', { name: '文件(F)' }).click()
    await page.getByRole('menuitem', { name: /^保存\(S\)/ }).click()
    await expect.poll(() => fs.readFileSync(files.b, 'utf8')).toContain('新的乙')
    expect(fs.readFileSync(files.a, 'utf8')).not.toContain('新的甲')
    await expect(tab(page, '甲组').locator('.editor-tab-modified')).toBeVisible()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args) => {
        const options = args[args.length - 1]
        if (options.title !== '未保存更改') throw Error(options.title)
        return { response: options.buttons.findIndex((t) => t.includes('取消')) }
      }
    })
    await menu(page, /关闭其他文档/)
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await edit(frame(page, '甲组'), '新的甲', '可继续编辑')
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(files.a, 'utf8')).toContain('可继续编辑')
    await menu(page, /关闭其他文档/)
    await expect(page.locator('.mdi-frame')).toHaveCount(1)
    await expect(page.locator('.mdi-frame')).toContainText('可继续编辑')
  })
})

test('面板跨区停靠、Esc 取消、分隔线复位、键盘重排与分布局记忆', async ({}, info) => {
  const files = scene(info)
  const open = async (page) => {
    await page.keyboard.press('Control+Shift+l')
    const settings = page.getByRole('dialog', { name: '布局与面板' })
    await expect(settings).toBeVisible()
    return settings
  }
  const prop = '[data-dock-view=property]'
  const editor = '[data-dock-view=documents]'
  await launch(info, files, async ({ page, app }) => {
    await button(page, '属性').click()
    const header = page.locator(prop + ' .sidebar-header')
    const pos = await header.boundingBox(),
      dest = await page.locator(editor).boundingBox()
    const dx = dest.x + dest.width - 26 - pos.x - pos.width / 2
    const dy = dest.y + dest.height / 2 - pos.y - pos.height / 2
    await drag(page, header, dx, dy, async () => {
      await expect(page.locator('.dock-preview')).toBeVisible()
      await page.keyboard.press('Escape')
    })
    expect((await header.boundingBox()).x).toEqual(pos.x)
    await drag(page, header, dx, dy, async () => await expect(page.locator('.dock-preview')).toBeVisible())
    await expect.poll(async () => (await header.boundingBox()).x).toBeGreaterThan(dest.x + dest.width / 2)
    await expect(page.locator('#sidebar-panel-project')).toBeVisible()
    const splitter = page.getByRole('separator', { name: '调整侧栏宽度' })
    const width = () => value(page.locator('[data-dock-view=project]'), 'offsetWidth')
    const w = await width()
    await drag(page, splitter, 70, 0, () => page.keyboard.press('Escape'))
    await expect.poll(width).toBe(w)
    await splitter.press('ArrowRight')
    await expect.poll(width).toBe(w + 16)
    await splitter.dblclick()
    await expect.poll(width).toBe(w)
    await splitter.press('ArrowRight')
    const dialog = await open(page)
    await dialog.getByLabel('活动栏').selectOption('hidden')
    await dialog.getByLabel('输出标签').selectOption('right')
    await dialog.getByLabel('文件标签').selectOption('left')
    await dialog.getByLabel('工具栏').selectOption('bottom')
    await dialog.getByLabel('显示状态栏').uncheck()
    await screenshot(page, info, '布局与面板')
    await button(dialog, '完成').click()
    await expect(page.locator('.activity-bar')).toBeHidden()
    await expect(page.locator('.statusbar')).toBeHidden()
    await expect(page.locator('.output-panel')).toHaveClass(/output-edge-right/)
    await expect(page.locator('.editor')).toHaveClass(/editor-tabs-left/)
    expect((await page.locator('.editor-tabs').boundingBox()).x).toBeLessThan(
      (await page.locator('.document-viewport').boundingBox()).x
    )
    expect((await page.locator('.output-tabs').boundingBox()).x).toBeGreaterThan(
      (await page.locator('.output-content').boundingBox()).x
    )
    expect((await page.locator('.output-tabs').boundingBox()).height).toBeGreaterThan(100)
    const pinned = page.locator('[data-dock-tab=project]')
    const strip = pinned.locator('..')
    await expect.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)
    await strip.hover()
    await page.mouse.wheel(0, 350)
    await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    await page.mouse.wheel(0, -350)
    await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBe(0)
    await pinned.press('Alt+ArrowRight')
    await expect(page.locator('.dock-tabs button').nth(1)).toHaveAttribute('data-dock-tab', 'project')
    await page.getByRole('tab', { name: '提示', exact: true }).click()
    await page.getByRole('tab', { name: '提示', exact: true }).press('Alt+ArrowUp')
    await expect(page.locator('.output-tabs [role=tab]').nth(1)).toHaveText('提示')
    const shortName = tab(page, '主窗')
    const row = await shortName.boundingBox()
    const close = await shortName.locator('.editor-tab-close').boundingBox()
    expect(row.x + row.width - close.x - close.width).toBeLessThanOrEqual(10)
    await shortName.click()
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    const selected = page.locator('.vd-control[aria-label="确认按钮"]')
    await selected.click()
    await expect(selected).toHaveClass(/vd-control-selected/)
    await expect(page.locator(prop)).toContainText('确认按钮')
    await screenshot(page, info, '右侧属性')
    await tab(page, '甲组').click()
    await open(page)
    await dialog.getByRole('button', { name: /分区布局/ }).click()
    await button(dialog, '完成').click()
    await expect(page.locator('.mdi-frame')).toHaveCount(3)
    await expect(page.locator('.dock-bottom button')).toHaveText(['支持库', '程序', '属性'])
    await nativeSize(app, 900, 640)
    await menu(page, /布局与面板/)
    await dialog.getByLabel('当前面板').selectOption('property')
    await button(dialog, '右侧停靠').click()
    await button(dialog, '完成').click()
    await expect(header).toBeVisible()
    await expect(page.locator(editor)).toBeVisible()
    await open(page)
    await dialog.getByLabel('当前面板').selectOption('property')
    await dialog.getByLabel('相对位置').selectOption({ label: '项目管理器 组' })
    await button(dialog, '合并到组').click()
    await expect(page.locator('.dock-bottom [data-dock-tab=property]')).toBeVisible()
    await button(dialog, '复位当前布局').click()
    await dialog.getByRole('button', { name: /默认布局/ }).click()
    await button(dialog, '完成').click()
    await nativeSize(app, 1400, 900)
    await expect.poll(width).toBe(w + 16)
    await expect(page.locator('.mdi-frame')).toHaveCount(0)
    await expect(page.locator('.editor-tabs-left')).toBeVisible()
    await expect(page.getByRole('tab', { name: '提示', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.activity-bar')).toBeHidden()
  })
  await launch(info, files, async ({ page }) => {
    await expect(page.locator('.editor-tabs-left')).toBeVisible()
    await expect(page.locator('.activity-bar')).toBeHidden()
    await expect(page.locator('.dock-tabs button').nth(1)).toHaveAttribute('data-dock-tab', 'project')
    await expect(page.locator(prop)).toBeVisible()
    expect((await page.locator(prop).boundingBox()).x).toBeGreaterThan((await page.locator(editor).boundingBox()).x)
    await menu(page, /恢复 ycIDE 默认界面/)
    await expect(page.locator('.activity-bar')).toBeVisible()
    await expect(page.locator('.statusbar')).toBeVisible()
    await expect(page.locator('.editor-tabs-bottom')).toBeVisible()
    await expect(page.locator(prop)).toBeHidden()
  })
})

test('旧布局只迁移一次，屏外主窗口与损坏配置均可找回', async ({}, info) => {
  const files = scene(info)
  const before = fs.readFileSync(files.a, 'utf8')
  fs.writeFileSync(
    path.join(files.profile, 'main-window-state.json'),
    JSON.stringify({ x: -6000, y: -1800, width: 1366, height: 768 })
  )
  await launch(info, files, async ({ page, app }) => {
    const visible = await app.evaluate(({ screen, BrowserWindow }) => {
      const rect = BrowserWindow.getAllWindows()[0].getBounds()
      const area = screen.getDisplayMatching(rect).workArea
      return (
        rect.x >= area.x &&
        rect.y >= area.y &&
        rect.x + rect.width <= area.x + area.width &&
        rect.y + rect.height <= area.y + area.height
      )
    })
    expect(visible).toBe(true)
    await page.evaluate(() => {
      localStorage.removeItem('ycide.workbench.layout.v1.default')
      localStorage.setItem('ycide.activityBar.side.v1', 'right')
      localStorage.setItem('ycide.aiPanel.open.v1', 'true')
      localStorage.setItem('ycide.aiPanel.width.v1', '346')
      localStorage.setItem('ycide.output.tabs.placement', 'bottom')
      localStorage.setItem('ycide.editor.tabbar.position', 'top')
    })
    await page.reload()
    await expect(page.locator('.activity-bar-right')).toBeVisible()
    await expect(page.locator('.output-edge-bottom')).toBeVisible()
    await expect(page.locator('.editor-tabs-top')).toBeVisible()
    await expect.poll(() => value(page.locator('.ai-panel'), 'offsetWidth')).toBe(346)
    await menu(page, /复位当前布局/)
    await expect(page.locator('.editor-tabs-bottom')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('ycide.activityBar.side.v1'))).toBe('right')
    await page.reload()
    await expect(page.locator('.editor-tabs-bottom')).toBeVisible()
    await page.evaluate(() => localStorage.setItem('ycide.workbench.layout.v1.default', '{"tree":null}'))
    await page.reload()
    await expect(page.getByText(/布局配置损坏/)).toBeVisible()
    await button(page, '知道了').click()
    await expect(page.locator('.editor-tabs-bottom')).toBeVisible()
    await expect(page.locator('.activity-bar')).toBeVisible()
    expect(fs.readFileSync(files.a, 'utf8')).toBe(before)
  })
})

test('弹窗被阻止时保持编辑位置，独立窗口重启后恢复位置与尺寸，全部召回保留草稿', async ({}, info) => {
  const files = scene(info)
  const bounds = [105, 115, 864, 642]
  const popupBounds = (app) =>
    app.evaluate(({ BrowserWindow }) => {
      const r = BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === 'about:blank')
        ?.getBounds()
      return r && [r.x, r.y, r.width, r.height]
    })
  await launch(info, files, async ({ app, page, command }) => {
    await page.evaluate(() => {
      window._testOpen = window.open
      window.open = () => null
    })
    await tab(page, '甲组').dblclick()
    await expect(page.getByRole('alert').filter({ hasText: '无法打开独立窗口' })).toBeVisible()
    await expect(page.locator('.eyc-table-editor')).toContainText('计算甲')
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    await page.evaluate(() => {
      window.open = window._testOpen
      delete window._testOpen
    })
    await button(page, '知道了').click()
    await button(page, 'AI 助手').click()
    await page.getByLabel('聊天输入').fill('只保留草稿，无需发送')
    const child = await popup(app, () => page.locator('.ai-window-action').click())
    await expect(child.getByLabel('聊天输入')).toHaveValue('只保留草稿，无需发送')
    await command('window:recall')
    await expect(page.getByLabel('聊天输入')).toHaveValue('只保留草稿，无需发送')
    const second = await popup(app, () => page.locator('.ai-window-action').click())
    await expect(second.locator('.ai-workspace')).toBeVisible()
    await app.evaluate(({ BrowserWindow }, [x, y, width, height]) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === 'about:blank')
        .setBounds({ x, y, width, height })
    }, bounds)
    await expect.poll(() => popupBounds(app)).toEqual(bounds)
    await expect.poll(() => fs.existsSync(path.join(files.profile, 'workbench-windows.json'))).toBe(true)
    await expect
      .poll(() => fs.readFileSync(path.join(files.profile, 'workbench-windows.json'), 'utf8'))
      .toContain('"width":864')
  })
  await launch(info, files, async ({ app, page, command }) => {
    await expect.poll(() => app.windows().length).toBe(2)
    await expect.poll(() => popupBounds(app)).toEqual(bounds)
    await expect(
      app
        .windows()
        .find((p) => p !== page)
        .locator('.ai-workspace')
    ).toBeVisible()
    await command('window:recall')
    await expect(page.locator('.ai-dock .ai-panel')).toBeVisible()
    await expect(page.getByLabel('聊天输入')).toBeEditable()
    await expect.poll(() => app.windows().length).toBe(1)
  })
})

test('窄窗口滚动平铺后拖动和键盘调整末列、末行均不跳回首屏', async ({}, info) => {
  await launch(info, scene(info), async ({ app, page, command }) => {
    await nativeSize(app, 900, 640)
    const stage = page.locator('.document-viewport')
    const last = frame(page, '主窗')
    const caption = last.locator('.mdi-caption')
    await command('window:columns')
    await expect(last).toBeVisible()
    await expect.poll(() => value(stage, 'clientWidth')).toBeLessThan(3 * 288)
    await tab(page, '主窗').click()
    await expect(last).toHaveClass(/is-active/)
    await expect.poll(() => value(stage, 'scrollLeft')).toBeGreaterThan(0)
    const align = await last.locator('.vd-align-bar').boundingBox()
    const zoom = await last.locator('.vd-zoom-control').boundingBox()
    const canvas = await last.locator('.vd-canvas-area').boundingBox()
    expect(align.y + align.height).toBeLessThan(zoom.y)
    expect(zoom.x).toBeGreaterThanOrEqual(canvas.x)
    expect(align.x + align.width).toBeLessThanOrEqual(canvas.x + canvas.width)
    // 切换设计器会切换侧栏并滚动文档区。等标题稳定且能接收指针，再按屏幕坐标拖动。
    const grip = { x: 68, y: 14 }
    await caption.hover({ position: grip })
    const left = await value(last, 'offsetLeft')
    const scrolled = await value(stage, 'scrollLeft')
    await drag(page, caption, -38, 0, async () => {
      await expect(stage).toHaveClass(/moving/)
      await expect.poll(() => value(last, 'offsetLeft')).toBe(left - 38)
    }, grip)
    await expect.poll(() => value(last, 'offsetLeft')).toBe(left - 38)
    expect(await value(stage, 'scrollLeft')).toBe(scrolled)
    await caption.press('ArrowLeft')
    await expect.poll(() => value(last, 'offsetLeft')).toBe(left - 50)
    await caption.press('Shift+ArrowRight')
    await expect.poll(() => value(last, 'offsetWidth')).toBe(288 + 12)
    await command('window:rows')
    await expect.poll(() => value(stage, 'scrollTop')).toBeGreaterThan(0)
    await last.locator('.vd-zoom-value-btn').click()
    const options = last.locator('.vd-zoom-menu')
    await expect(options).toBeVisible()
    const canvasTop = (await last.locator('.vd-canvas-area').boundingBox()).y
    expect((await options.boundingBox()).y).toBeGreaterThanOrEqual(canvasTop)
    await options.getByRole('menuitem', { name: '100%', exact: true }).click()
    await expect(options).toHaveCount(0)
    const top = await value(last, 'offsetTop')
    await caption.press('ArrowUp')
    await expect.poll(() => value(last, 'offsetTop')).toBe(top - 12)
    await caption.hover({ position: grip })
    await drag(page, caption, 0, -26, null, grip)
    await expect.poll(() => value(last, 'offsetTop')).toBe(top - 38)
    await caption.press('Enter')
    await expect(last).toHaveAttribute('data-maximized', 'true')
    await expect.poll(() => value(stage, 'scrollTop')).toBe(0)
    await expect.poll(() => value(last, 'offsetHeight')).toBe(await value(stage, 'clientHeight'))
    await caption.press('Enter')
    await expect.poll(() => value(last, 'offsetTop')).toBe(top - 38)
    await expect.poll(() => value(stage, 'scrollTop')).toBeGreaterThan(0)
    await command('window:cascade')
    await expect.poll(() => value(stage, 'scrollTop')).toBe(0)
    await expect.poll(() => value(stage, 'scrollLeft')).toBe(0)
  })
})
