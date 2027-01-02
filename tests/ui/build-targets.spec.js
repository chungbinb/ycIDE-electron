const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')

test('指定类型编译仅通过菜单触发，不拦截 Ctrl+1 到 Ctrl+4', async () => {
  test.skip(process.platform !== 'win32' || !fs.existsSync('compiler/zig/zig.exe'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ycide-target-menu-'))
  const project = path.join(dir, '验证.epp')
  const config = 'Version=1\nProjectName=编译菜单验证\nOutputType=Console\nPlatform=windows\nFile=EYC|主.eyc|1\n'
  fs.writeFileSync(project, config)
  fs.writeFileSync(path.join(dir, '主.eyc'), [
    '.版本 2', '.程序集 主程序集', '.子程序 _启动子程序, 整数型', '返回 (0)',
    '.子程序 Add, 整数型, 公开', '.参数 数, 整数型', '返回 (数 + 1)', '',
  ].join('\n'))
  const { app, userData } = await launchIsolatedApp()
  try {
    const win = await app.firstWindow()
    const menu = win.locator('.titlebar-menu-item > button').filter({ hasText: '编译' })
    await expect(menu).toBeVisible()
    await app.evaluate(({ BrowserWindow, shell }, file) => {
      shell.showItemInFolder = () => {}
      BrowserWindow.getAllWindows()[0].webContents.send('menu:action', {
        command: 'file:openRecent', args: [{ type: 'project', path: file }],
      })
    }, project)
    await expect(win.getByText('编译菜单验证').first()).toBeVisible()
    await win.evaluate(() => {
      window.testDigitKeys = []
      window.addEventListener('keydown', event => {
        if (event.ctrlKey && /^[1-4]$/.test(event.key)) window.testDigitKeys.push(event)
      }, true)
    })
    for (const key of ['1', '2', '3', '4']) await win.keyboard.press('Control+' + key)
    expect(await win.evaluate(() => window.testDigitKeys.map(e => e.defaultPrevented))).toEqual([false, false, false, false])
    await menu.click()
    const entries = win.locator('.titlebar-dropdown > .titlebar-dropdown-item')
    await expect(entries.nth(0)).toContainText('普通编译')
    await expect(entries.nth(1)).toHaveText('静态编译(S)')
    await entries.nth(1).click()
    const output = path.join(dir, 'build', 'native', 'windows-x64')
    await expect.poll(() => fs.existsSync(path.join(output, 'static-console', '验证.exe')), { timeout: 30000 }).toBe(true)
    await expect(win.getByText(/原生编译成功/).first()).toBeVisible()
    expect(fs.readdirSync(path.join(output, 'static-console'))).toEqual(['验证.exe'])
    expect(fs.readdirSync(output)).toEqual(['static-console'])
    await menu.click()
    await win.locator('.titlebar-has-submenu').filter({ hasText: /^编译为指定类型/ }).hover()
    const submenu = win.locator('.titlebar-submenu:visible')
    const labels = ['1. 窗口程序', '2. 控制台程序', '3. 动态链接库', '4. yc 模块（按工程配置）',
      '5. yc 编译模块 (.yec)', '6. yc 源码模块 (.ycm)', '7. yc 模块分发包 (.zip)']
    await expect(submenu.getByRole('menuitem')).toHaveText(labels)
    await expect(submenu.locator('.titlebar-dropdown-shortcut')).toHaveCount(0)
    await win.locator('.titlebar-has-submenu').filter({ hasText: '静态编译为指定类型' }).hover()
    // 静态子菜单不提供三种额外的模块格式。
    await expect(submenu.getByRole('menuitem')).toHaveText(labels.slice(0, 4))
    await submenu.getByText('1. 窗口程序', { exact: true }).click()
    await expect.poll(() => fs.existsSync(path.join(output, 'static-window', '验证.exe')), { timeout: 30000 }).toBe(true)
    await expect(win.getByText(/原生编译成功/).first()).toBeVisible()
    await menu.click()
    await win.locator('.titlebar-has-submenu').filter({ hasText: /^编译为指定类型/ }).hover()
    await submenu.getByText(labels[3], { exact: true }).click()
    await expect.poll(() => fs.existsSync(path.join(output, 'module', '验证.ycm'))).toBe(true)
    expect(fs.readFileSync(project, 'utf8')).toBe(config)
    await menu.click()
    await win.locator('.titlebar-has-submenu').filter({ hasText: /^编译为指定类型/ }).hover()
    await submenu.getByText(labels[4], { exact: true }).click()
    await expect.poll(() => fs.existsSync(path.join(output, 'module', '验证.yec'))).toBe(true)
    expect(fs.readFileSync(project, 'utf8')).toBe(config)

    const platform = win.locator('#toolbar-platform-select')
    await platform.selectOption('linux')
    await expect(platform).toHaveValue('linux')
    await menu.click()
    await win.locator('.titlebar-has-submenu').filter({ hasText: /^编译为指定类型/ }).hover()
    await expect(submenu.getByRole('menuitem')).toHaveText(labels)
    await submenu.getByText('1. 窗口程序', { exact: true }).click()
    await expect(win.getByText(/指定类型编译需要先在工具栏选择 Windows/).first()).toBeVisible()
    expect(fs.existsSync(path.join(output, 'window'))).toBe(false)
  } finally {
    await app.close()
    for (const folder of [dir, userData]) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  }
})
