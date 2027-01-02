const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const { scene, launch, frame, tab, button, value, drag, popup, edit, screenshot } = require('./workbench-fixture')

const point = '.eyc-breakpoint-dot.active'
const control = '.vd-control[aria-label="确认按钮"]'
const caret = async (root) =>
  root.locator('.eyc-inline-input').evaluateAll((items) => {
    const el = items.find((i) => i.ownerDocument.activeElement === i)
    return el?.value.slice(el.selectionStart, el.selectionEnd) || ''
  })
async function selectCode(root, index, text) {
  const row = root.locator('[data-line-index="' + index + '"] .eyc-code-line').first()
  await row.dblclick()
  const input = row.locator('.eyc-inline-input')
  await expect(input).toBeFocused()
  await input.evaluate((i, name) => {
    const pos = i.value.indexOf(name)
    if (pos < 0) throw Error('未找到 ' + name + ' · ' + i.value)
    i.setSelectionRange(pos, pos + name.length)
  }, text)
  await expect.poll(() => caret(root)).toBe(text)
}

test('连续 20 轮标签、MDI 与分离往返，核对断点、选区、滚动、修改标记和设计器选中项', async ({}, info) => {
  test.setTimeout(240000)
  const files = scene(info)
  await launch(info, files, async ({ page, app, command }) => {
    await page.locator('.eyc-code-line').first().click()
    await page.keyboard.press('F9')
    await expect(page.locator(point)).toHaveCount(1)
    await tab(page, '主窗').click()
    await page.locator(control).click()
    await expect(page.locator(control)).toHaveClass(/vd-control-selected/)
    await tab(page, '乙组').click()
    await edit(page, '计算乙', '乙未保存')
    await page.locator('.eyc-table-wrapper').evaluate((el) => {
      el.scrollTop = el.scrollHeight * 0.32
    })
    await selectCode(page, 66, '调试输出')
    // 将选区放在标签页靠下的位置。较高的浮窗能看到它，停靠后的矮子窗口要保留选区及原滚动锚点。
    await page.locator('.eyc-table-wrapper:visible').first().evaluate((el) => {
      const r = el.querySelector('[data-line-index="66"]').getBoundingClientRect()
      const box = el.getBoundingClientRect()
      el.scrollTop += (r.top - box.top - box.height * 0.84) * (el.offsetHeight / box.height)
    })
    const top = () => value(page.locator('.eyc-table-wrapper:visible').first(), 'scrollTop')
    const position = await top()
    expect(position).toBeGreaterThan(0)
    for (let i = 1; i <= 20; i++)
      await test.step('第 ' + i + ' 轮', async () => {
        await command('window:mdi')
        await expect(page.locator('.mdi-frame')).toHaveCount(3)
        const a = frame(page, '甲组'),
          b = frame(page, '乙组'),
          d = frame(page, '主窗')
        await expect(a.locator(point)).toHaveCount(1)
        await expect(b.locator(point)).toHaveCount(0)
        await expect(b).toHaveClass(/is-active/)
        await expect(b.locator('.mdi-caption')).toContainText('●')
        await expect(d.locator(control)).toHaveClass(/vd-control-selected/)
        await expect.poll(() => caret(b)).toBe('调试输出')
        const child = await popup(app, () => command('window:detach'))
        await expect(child.locator('.editor-floating-header')).toContainText('●')
        await expect(child.locator('.eyc-table-editor')).toContainText('乙未保存')
        await expect.poll(() => caret(child)).toBe('调试输出')
        await expect(page.locator('.mdi-frame')).toHaveCount(2)
        await expect(child.locator(point)).toHaveCount(0)
        if (i % 2) await child.evaluate(() => window.close())
        else await command('window:recall')
        await expect.poll(() => app.windows().length).toBe(1)
        await expect(b).toHaveClass(/is-active/)
        await expect.poll(() => caret(b)).toBe('调试输出')
        if (i === 1) {
          const pane = b.locator('.eyc-table-wrapper')
          const below = () => pane.evaluate((el) =>
            el.querySelector('[data-line-index="66"]').getBoundingClientRect().top > el.getBoundingClientRect().bottom
          )
          await expect.poll(below).toBe(true)
        }
        await command('window:tabs')
        await expect(page.locator('.mdi-frame')).toHaveCount(0)
        await expect(tab(page, '乙组')).toHaveClass(/active/)
        await expect(page.locator('.editor-tab-modified')).toHaveCount(1)
        await expect.poll(() => caret(page)).toBe('调试输出')
        await expect.poll(async () => Math.abs((await top()) - position)).toBeLessThan(48)
      })
    await command('edit:undo')
    await expect(page.locator('.eyc-table-editor')).toContainText('计算乙')
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
    await command('edit:redo')
    await expect(page.locator('.eyc-table-editor')).toContainText('乙未保存')
    await expect(page.locator('.editor-tab-modified')).toHaveCount(1)
    expect(fs.readFileSync(files.b, 'utf8')).not.toContain('乙未保存')
    await screenshot(page, info, '往返完成')
  })
})

test('最小化后 F12 跳转与返回、文档内查找和外部文件提示都跟随所属窗口', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page, app, command }) => {
    await command('window:columns')
    const a = frame(page, '甲组'),
      b = frame(page, '乙组')
    await expect(a).toBeVisible()
    await button(a, '最小化文档').click()
    await expect(a).toBeHidden()
    await selectCode(b, 5, '计算甲')
    await page.keyboard.press('F12')
    await expect(a).toBeVisible()
    await expect(a).toHaveClass(/is-active/)
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(b).toHaveClass(/is-active/)
    await expect.poll(() => caret(b)).toBe('计算甲')
    await page.keyboard.press('Control+f')
    await expect(b.getByLabel('查找内容')).toBeFocused()
    await b.getByLabel('查找内容').fill('调试输出')
    await expect(b.locator('.document-search output')).toHaveText('1 / 160')
    await page.keyboard.press('Enter')
    await expect(b.locator('.document-search output')).toHaveText('2 / 160')
    await expect(a.getByLabel('查找内容')).toHaveCount(0)
    await page.keyboard.press('Escape')
    const child = await popup(app, () => command('window:detach'))
    await expect(child.locator('.eyc-table-editor')).toBeVisible()
    await child.keyboard.press('Control+f')
    await expect(child.getByLabel('查找内容')).toBeFocused()
    await child.getByLabel('查找内容').fill('计算甲')
    await expect(child.locator('.document-search output')).toHaveText('1 / 1')
    await expect(page.getByLabel('查找内容')).toHaveCount(0)
    await child.keyboard.press('Escape')
    fs.appendFileSync(files.b, '\n调试输出 (8888)')
    await expect(child.locator('.editor-external-change-banner')).toBeVisible()
    await expect(page.locator('.editor-external-change-banner')).toHaveCount(0)
    await button(child, '更新为外部内容').click()
    await child.keyboard.press('Control+f')
    await child.getByLabel('查找内容').fill('8888')
    await expect(child.locator('.document-search output')).toHaveText('1 / 1')
    await expect(tab(page, '甲组').locator('.editor-tab-modified')).toHaveCount(0)
  })
})

test('设计器拖动和属性修改仅作用于当前窗，同屏文本输入不触发设计器键位', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page, command }) => {
    await command('window:columns')
    const d = frame(page, '主窗'),
      a = frame(page, '甲组')
    const btn = d.locator(control)
    await expect(btn).toBeVisible()
    const start = await btn.boundingBox()
    await drag(page, btn, 32, 16)
    await expect.poll(async () => (await btn.boundingBox()).x).toBeGreaterThan(start.x + 15)
    await expect(d).toHaveClass(/is-active/)
    await expect(page.locator('#sidebar-panel-property')).toBeVisible()
    await expect(tab(page, '主窗').locator('.editor-tab-modified')).toBeVisible()
    await page.locator('.prop-value-text[aria-label*="标题"]:visible').first().click()
    const input = page.locator('input.prop-edit-input[aria-label*="标题"]')
    await input.fill('只改主窗')
    await input.press('Enter')
    await expect(btn).toContainText('只改主窗')
    await expect(tab(page, '甲组').locator('.editor-tab-modified')).toHaveCount(0)
    await command('edit:undo')
    await expect(btn).toContainText('确认')
    await expect.poll(async () => (await btn.boundingBox()).x).toBeGreaterThan(start.x + 15)
    await command('file:newFile')
    const plain = page.locator('.mdi-frame.is-active')
    await expect(plain.locator('.monaco-editor')).toBeVisible()
    await plain.locator('.monaco-editor .view-lines').first().click()
    await page.keyboard.type('hello!')
    await page.keyboard.press('Backspace')
    await expect(plain.locator('.view-lines')).toContainText('hello')
    await expect(btn).toHaveCount(1)
    await command('window:rows')
    await expect(plain.locator('.view-lines')).toContainText('hello')
    await command('window:tabs')
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('hello')
    await command('window:columns')
    await command('window:previous')
    await expect(d).toHaveClass(/is-active/)
    await expect(btn).toHaveClass(/vd-control-selected/)
    await command('edit:undo')
    await expect
      .poll(async () => await btn.evaluate((el) => parseInt(el.style.left || getComputedStyle(el).left, 10)))
      .toBe(12)
    await expect(a.locator('.eyc-table-editor')).toContainText('计算甲')
    await expect(plain.locator('.vd-form-canvas')).toBeVisible()
  })
})

test('同屏输入法组合、行内拖选、表头冻结、补全与右键菜单均属于当前文档', async ({}, info) => {
  const files = scene(info)
  fs.writeFileSync(
    require('node:path').join(files.profile, 'ide-settings.json'),
    JSON.stringify({ editorFreezeSubTableHeader: true })
  )
  await launch(info, files, async ({ page, command, app }) => {
    await command('window:columns')
    const a = frame(page, '甲组'),
      b = frame(page, '乙组')
    const wrapper = b.locator('.eyc-table-wrapper')
    await wrapper.evaluate((node) => {
      node.scrollTop = 420
    })
    await expect(b.locator('.eyc-sticky-scope-table')).toContainText('校验')
    await expect(a.locator('.eyc-sticky-scope-table')).toHaveCount(0)
    const row = b.locator('[data-line-index="24"] .eyc-code-line')
    const token = row.getByText('调试输出', { exact: true }).first()
    const w = (await token.boundingBox()).width
    await drag(page, token, w - 1, 0, undefined, { x: 0.5 })
    await expect.poll(() => caret(b)).toBe('调试输出')
    await expect(b).toHaveClass(/is-active/)
    await page.keyboard.press('Escape')
    await row.click({ button: 'right' })
    const menu = page.locator('.eyc-editor-context-menu')
    await expect(menu).toBeVisible()
    await expect(menu).toBeInViewport({ ratio: 0.96 })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await selectCode(b, 24, '调试输出 (18)')
    await page.keyboard.type('qwbzj')
    await expect(page.locator('.eyc-ac-item-active .eyc-ac-name')).toHaveText('取文本中间')
    await expect(page.locator('.eyc-ac-popup')).toBeInViewport({ ratio: 0.9 })
    await page.keyboard.press('Escape')
    const field = b.locator('.eyc-inline-input')
    await field.selectText()
    // 在隔离的 Electron 渲染进程中走 Chromium 组合输入，确认候选阶段没有提前提交。
    const session = await page.context().newCDPSession(page)
    try {
      await session.send('Input.imeSetComposition', { text: 'zhongwen', selectionStart: 8, selectionEnd: 8 })
      await expect(field).toHaveValue('zhongwen')
      await field.evaluate((node) => {
        for (const key of ['Enter', 'Tab'])
          node.dispatchEvent(
            new KeyboardEvent('keydown', {
              bubbles: true,
              cancelable: true,
              isComposing: true,
              key,
              ctrlKey: key === 'Tab',
              view: window,
            })
          )
      })
      await expect(field).toBeFocused()
      await expect(b).toHaveClass(/is-active/)
      await session.send('Input.insertText', { text: '中文组合输入' })
      await expect(field).toHaveValue('中文组合输入')
    } finally {
      await session.detach()
    }
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(files.b, 'utf8')).toContain('中文组合输入')
    expect(fs.readFileSync(files.b, 'utf8')).not.toContain('zhongwen')
    expect(fs.readFileSync(files.a, 'utf8')).not.toContain('中文组合输入')
    const child = await popup(app, () => command('window:detach'))
    await child.locator('[data-line-index="24"] .eyc-code-line').click({ button: 'right' })
    await expect(child.locator('.eyc-editor-context-menu')).toBeVisible()
    await expect(page.locator('.eyc-editor-context-menu')).toHaveCount(0)
  })
})

test('设计器双击组件能找到最小化和已分离的事件源码，项目树打开同名文档复用缓冲区', async ({}, info) => {
  const files = scene(info)
  await launch(info, files, async ({ page, app, command }) => {
    await command('window:columns')
    const a = frame(page, '甲组'),
      b = frame(page, '乙组'),
      d = frame(page, '主窗')
    const eventName = '确认按钮_被单击'
    await button(a, '最小化文档').click()
    await expect(a).toBeHidden()
    await d.locator(control).dblclick()
    await expect(a).toHaveClass(/is-active/)
    await expect(a.locator('.eyc-table-editor')).toContainText(eventName)
    await expect(b.locator('.eyc-table-editor')).not.toContainText(eventName)
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    await expect(a.locator('.mdi-caption')).toContainText('●')
    const child = await popup(app, () => command('window:detach'))
    await expect(child.locator('.eyc-table-editor')).toContainText(eventName)
    await d.locator(control).dblclick()
    await expect.poll(() => child.evaluate(() => document.hasFocus())).toBe(true)
    await expect(child.locator('tr.eyc-data-row').filter({ hasText: eventName })).toHaveCount(1)
    await expect(page.locator('.editor-tab')).toHaveCount(2)
    await tab(page, '乙组').click()
    await button(page, '项目管理器').click()
    const folder = page.locator('.tree-item').filter({ hasText: '甲程序集' }).first()
    await folder.dblclick()
    await expect.poll(() => child.evaluate(() => document.hasFocus())).toBe(true)
    await expect(page.locator('.editor-tab')).toHaveCount(2)
    await expect(child.locator('.editor-floating-header')).toContainText('●')
    await command('window:recall')
    await expect(a).toHaveClass(/is-active/)
    await expect(a.locator('.eyc-table-editor')).toContainText(eventName)
    await expect(page.locator('.editor-tab')).toHaveCount(3)
    expect(fs.readFileSync(files.a, 'utf8')).not.toContain(eventName)
    expect(fs.readFileSync(files.b, 'utf8')).not.toContain(eventName)
  })
})

test('工程符号仍在读取时按 F12，完成后只为活动文档打开一次同名控件选择', async ({}, info) => {
  const path = require('node:path')
  const dir = info.outputPath('慢速索引')
  const project = path.join(dir, '界面.epp')
  const a = path.join(dir, '界面甲.eyc')
  const b = path.join(dir, '界面乙.eyc')
  fs.mkdirSync(dir, { recursive: true })
  for (const name of ['甲', '乙']) {
    fs.writeFileSync(
      path.join(dir, '界面' + name + '.eyc'),
      ['.版本 2', '.程序集 界面' + name, '.子程序 测试' + name, '确认按钮.标题 ＝ “确定”', '返回 (0)'].join('\n')
    )
    fs.writeFileSync(
      path.join(dir, name + '窗.efw'),
      JSON.stringify({
        name: name + '窗',
        formWidth: 330,
        formHeight: 200,
        controls: [{ id: name, name: '确认按钮', type: '按钮', left: 8, top: 8, width: 92, height: 32, properties: { 标题: name + '窗' } }],
      })
    )
  }
  fs.writeFileSync(project, [
    'ProjectName=界面', 'OutputType=WindowsConsole', 'Platform=windows',
    'File=EYC|界面甲.eyc|1', 'File=EYC|界面乙.eyc|0', 'File=EFW|甲窗.efw|0', 'File=EFW|乙窗.efw|0', '',
  ].join('\n'))
  fs.writeFileSync(path.join(dir, '.ycide-session.json'), JSON.stringify({ openTabs: [a, b], activeTabPath: a }))
  await launch(
    info,
    { project, profile: info.outputPath('独立设置') },
    async ({ page, app, command }) => {
      // 仅在本用例的 Electron 进程里暂缓目录枚举。工程、源码和窗体仍从真实临时文件读取。
      await app.evaluate(({ app, dialog, ipcMain, BrowserWindow }, { dir, project, names }) => {
        const ready = new Promise((resolve) => app.once('test:allow-index', resolve))
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
        ipcMain.removeHandler('file:readDir')
        ipcMain.handle('file:readDir', async (_event, target) => {
          if (target.replaceAll('\\', '/') !== dir.replaceAll('\\', '/')) return []
          await ready
          return names
        })
        BrowserWindow.getAllWindows()[0].focus()
      }, { project, dir, names: fs.readdirSync(dir) })
      await command('file:openProject')
      await expect(page.locator('.editor-tab')).toHaveCount(2)
      await command('window:columns')
      const first = frame(page, '界面甲')
      const second = frame(page, '界面乙')
      await selectCode(first, 3, '确认按钮')
      await page.keyboard.press('F12')
      await tab(page, '界面乙').click()
      await selectCode(second, 3, '确认按钮')
      await page.keyboard.press('F12')
      await app.evaluate(({ app }) => app.emit('test:allow-index'))
      const choice = page.getByRole('button', { name: '乙窗 · 确认按钮', exact: true })
      await expect(choice).toHaveCount(1)
      await choice.click()
      await expect(page.locator('.vd-control-selected')).toContainText('乙窗')
      await tab(page, '界面甲').click()
      await expect(choice).toHaveCount(0)
      await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
    },
    { empty: true }
  )
})
