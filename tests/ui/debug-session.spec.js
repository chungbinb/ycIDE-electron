const fs = require('node:fs')
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')

for (const arch of ['x86', 'x64']) test(arch + ' 运行中暂停、堆栈、监视、数组和条件断点', async () => {
  const { app, userData } = await launchIsolatedApp()
  const win = await app.firstWindow()
  try {
    const project = path.join(userData, 'debug')
    fs.mkdirSync(project)
    const epp = path.join(project, 'debug.epp')
    fs.writeFileSync(epp, 'ProjectName=demo\nCompiler=ycide.native\nOutputType=WindowsConsole\nPlatform=' + arch + '\nFile=EYC|启动.eyc|1\n')
    fs.writeFileSync(path.join(project, '启动.eyc'), `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 外层值, 整数型
外层值 ＝ 55
返回 (运行测试 ())
.子程序 运行测试, 整数型
.局部变量 数, 整数型
.局部变量 列表, 整数型, , "0"
.局部变量 字节数据, 字节集
.局部变量 样式甲, 字体
.局部变量 样式乙, 字体
.局部变量 对话框, 通用对话框
.局部变量 矩阵, 整数型, , "3,30"
.局部变量 立体, 整数型, , "2,3,4"
矩阵[3][30] ＝ 34
立体[2][3][4] ＝ 56
重定义数组 (列表, 假, 130)
列表 [130] ＝ 100
样式乙.字体大小 ＝ 20
列表 [1] ＝ 42
.判断循环首 (数 < 1000000000)
数 ＝ 数 ＋ 1
.判断循环尾 ()
返回 (0)`)
    await app.evaluate(({ dialog, BrowserWindow }, p) => {
      BrowserWindow.getAllWindows()[0].focus()
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })
    }, epp)
    await expect(async () => {
      await win.bringToFront()
      if (!(await win.locator('.toolbar-btn-run').isEnabled())) {
        await win.getByRole('menuitem', { name: '文件(F)', exact: true }).click()
        await win.getByRole('menuitem', { name: /打开项目/ }).first().click()
      }
      await expect(win.locator('.toolbar-btn-run')).toBeEnabled({ timeout: 2500 })
    }).toPass({ timeout: 12000 })
    await win.locator('.toolbar-btn-run').click()
    const pause = win.getByRole('button', { name: '暂停', exact: true })
    await expect(pause).toBeEnabled({ timeout: 10000 })
    const directory = path.join(project, 'build', 'native', 'windows-' + arch)
    const exe = fs.readdirSync(directory).find(name => name.endsWith('.exe'))
    const pe = fs.readFileSync(path.join(directory, exe))
    expect(pe.readUInt16LE(pe.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
    await pause.click()
    const panel = win.locator('#output-panel-debug')
    await expect(panel).toContainText('_启动子程序')
    await panel.getByPlaceholder('例如 表[2] + 点.横').fill('列表[1] + 1')
    await panel.getByText('添加监视').click()
    await expect(panel).toContainText('43')
    const step = win.getByRole('button', {name:'逐过程', exact:true})
    await expect(step).toBeEnabled()
    await win.getByRole('menuitem', {name:/^调试\(/}).click()
    await expect(win.getByRole('menuitem', {name:/^逐过程/})).toBeEnabled()
    await win.getByRole('menuitem', {name:/^调试\(/}).click()
    await require('./workbench-fixture').cycleLayouts(win)
    await expect(panel).toContainText('_启动子程序')
    await expect(panel).toContainText('43')
    await expect(step).toBeEnabled()
    await panel.getByPlaceholder('例如 表[2] + 点.横').fill('列表[130] + 列表[1]')
    await panel.getByText('添加监视').click()
    await expect(panel.locator('.debug-tools')).toContainText('142')
    await expect(panel.locator('table')).not.toContainText('列表[130]')
    await panel.getByPlaceholder('例如 表[2] + 点.横').fill('矩阵[3][30] + 立体[2][3][4]')
    await panel.getByText('添加监视').click()
    await expect(panel.locator('.debug-tools')).toContainText('90')
    await panel.locator('summary').filter({ hasText: '2 × 3 × 4' }).click()
    await panel.getByText('立体[2]',{exact:true}).click()
    await panel.getByText('立体[2][3]',{exact:true}).click()
    await panel.getByRole('button', { name: '修改 立体[2][3][4]' }).click()
    await panel.getByLabel('立体[2][3][4] 的新值').fill('66')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel.locator('.debug-tools')).toContainText('100')
    await panel.getByRole('button', { name: '修改 字节数据' }).click()
    await panel.getByLabel('字节数据 的新值').fill('00 FF AB' + ' 11'.repeat(5000) + ' FE')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel).toContainText('11 11 FE')
    await panel.locator('summary').filter({ hasText: '对话框' }).click()
    await panel.getByRole('button', { name: '读取 对话框.类型', exact: true }).click()
    await expect(panel.getByText(/对话框.类型.*整数型.*\d/)).toBeVisible()
    await panel.getByRole('button', { name: '修改 对话框.类型', exact: true }).click()
    await panel.getByLabel('对话框.类型 的新值').fill('2')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel.getByText(/对话框.类型.*整数型.*2/)).toBeVisible()
    await panel.locator('summary').filter({ hasText: '样式甲' }).click()
    await panel.getByRole('button', { name: '更换引用 样式甲' }).click()
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel.getByText(/样式甲.字体大小.*整数型.*20/)).toBeVisible()
    await panel.getByRole('button', { name: '修改 样式甲.字体大小' }).click()
    await panel.getByLabel('样式甲.字体大小 的新值').fill('28')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel.getByText(/样式甲.字体大小.*整数型.*28/)).toBeVisible()
    await panel.locator('summary').filter({ hasText: '列表' }).click()
    await expect(panel.getByText(/列表\[1\].*整数型.*42/)).toBeVisible()
    await panel.getByRole('button', { name: '下一页' }).click()
    await expect(panel).toContainText('列表[65]')
    await panel.getByRole('button', { name: '下一页' }).click()
    await expect(panel).toContainText('列表[130]')
    await panel.getByRole('button', { name: '修改 列表[130]' }).click()
    await panel.getByLabel('列表[130] 的新值').fill('888')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel).toContainText('888')
    await expect(panel.locator('.debug-tools')).toContainText('930')
    await panel.getByRole('button', { name: '修改长度 列表' }).click()
    await panel.getByLabel('列表 的新值').fill('100')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel.locator('.debug-tools')).toContainText('数组下标越界')
    await expect(panel.locator('summary').filter({ hasText: '列表' })).toContainText('100')
    await panel.getByRole('button', { name: /_启动子程序/ }).click()
    await expect(panel).toContainText('外层值')
    await panel.getByRole('button', { name: '修改 外层值' }).click()
    await panel.getByLabel('外层值 的新值').fill('66')
    await panel.getByText('写入', { exact: true }).click()
    await expect(panel).toContainText('66')
    await panel.getByRole('button', { name: /运行测试/ }).click()
    await expect(panel.locator('summary').filter({ hasText: '列表' })).toBeVisible()
    await win.locator('.toolbar-btn-stop').click()
    await win.locator('[data-line-index="22"]').first().click()
    await win.keyboard.press('F9')
    await win.locator('#output-tab-debug').click()
    const condition = panel.getByPlaceholder(/留空总是中断/)
    await condition.fill('数 = 2')
    await win.locator('.toolbar-btn-run').click()
    await expect(panel.locator('tr').filter({ hasText: '数整数型' }).first().locator('td').last()).toHaveText(/^2\s*修改$/)
    await win.locator('.toolbar-btn-stop').click()
  } finally {
    await app.close()
    await fs.promises.rm(userData, { recursive: true, force: true, maxRetries: 5 })
  }
})
