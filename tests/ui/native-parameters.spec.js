const { copyFileSync, existsSync, mkdirSync, readFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { test, expect, _electron: electron } = require('@playwright/test')
const { closeAppDiscardingChanges } = require('./helpers/close-app')

for (const [sample, manifest, files, first, last] of [
  ['examples/native-json', 'JSON解析器.epp', ['启动.eyc', '解析.eyc', '输入.json'], '* 成功  10', '* 10  9  字符串  表情  49  51'],
  ['bootstrap/lexer', '词法分析器.epp', ['启动.eyc', '扫描.eyc', '输入.eyc'], '* 1  1  标点  .', '* 9  1  结束'],
]) {
  test('IDE 从工程目录读取相对路径并返回原生诊断 ' + manifest, async ({}, info) => {
    test.skip(process.platform !== 'win32' || process.arch !== 'x64')
    const root = resolve(__dirname, '..', '..')
    const dir = info.outputPath('project')
    mkdirSync(dir, { recursive: true })
    for (const file of [manifest, ...files]) copyFileSync(join(root, sample, file), join(dir, file))
    const app = await electron.launch({
      args: [root, '--user-data-dir=' + info.outputPath('profile'), join(dir, manifest)],
      cwd: root, env: { ...process.env, CI: '1' },
    })
    try {
      const win = await app.firstWindow()
      await expect(win.locator('.eyc-table-wrapper:visible').first()).toBeVisible()
      const failure = await win.evaluate(projectDir => window.api.compiler.run(projectDir, {
        '启动.eyc': '.版本 2\n.子程序 _启动子程序\n    取文本长度 (真)',
      }), dir)
      expect(failure.diagnostics).toEqual([expect.objectContaining({
        code: 'call.type', file: '启动.eyc', line: 3, column: 5,
      })])
      expect(existsSync(join(dir, 'build'))).toBe(false)
      await win.evaluate(() => {
        window.nativeOutput = []
        window.api.on('compiler:output', message => window.nativeOutput.push(message.text))
        window.api.on('compiler:processExit', code => { window.nativeExit = code })
      })
      await win.locator('.toolbar-btn-run').click()
      await expect.poll(() => win.evaluate(() => window.nativeExit)).toBe(0)
      const output = await win.evaluate(() => window.nativeOutput.filter(line => line.startsWith('* ')))
      expect(output[0]).toBe(first)
      expect(output.at(-1)).toBe(last)
      expect(existsSync(join(dir, '.ycdbg_cmd'))).toBe(false)
    } finally {
      await closeAppDiscardingChanges(app)
    }
  })
}

test('V05/A01 未保存版本修改、切换、撤销、折叠跳转后编译跨文件调用', async ({}, info) => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64')
  const root = resolve(__dirname, '..', '..')
  const dir = info.outputPath('project')
  mkdirSync(dir, { recursive: true })
  for (const name of ['标量调用.epp', '启动.eyc', '运算.eyc']) {
    copyFileSync(join(root, 'tests', 'fixtures', 'native-parameters', name), join(dir, name))
  }
  const app = await electron.launch({
    args: [root, '--user-data-dir=' + info.outputPath('profile'), join(dir, '标量调用.epp')],
    cwd: root,
    env: { ...process.env, CI: '1' },
  })
  try {
    const win = await app.firstWindow()
    const table = win.locator('.eyc-table-wrapper:visible')
    const startup = win.locator('.editor-tab-label').filter({ hasText: '启动' }).first()
    const invocation = table.locator('.eyc-subrefcolor:visible').filter({ hasText: /^求和$/ }).last()
    await expect(invocation).toBeVisible()
    await table.locator('.eyc-sub-fold').last().click()
    await table.locator('.eyc-subrefcolor:visible').filter({ hasText: /^显示$/ }).first().dblclick()
    await expect(table.locator('tr.highlight-flash[data-line-index="7"]')).toContainText('显示')
    await table.locator('tr.eyc-data-row[data-line-index="7"]').first().click()
    await invocation.dblclick({ timeout: 5000 })
    await expect(table.locator('tr.highlight-flash[data-line-index="3"]')).toContainText('求和')
    await startup.click()
    await startup.click({ button: 'right' })
    await win.getByText('切换为文本模式', { exact: true }).click()
    await startup.click()
    const editor = win.locator('.editor-eyc-textmode-main .monaco-editor:visible')
    await editor.locator('.view-line').first().click()
    await win.keyboard.press('Control+Home')
    await win.keyboard.press('End')
    await win.keyboard.press('Shift+ArrowLeft')
    await win.keyboard.type('4')
    const issue = win.locator('.editor-eyc-fallback-banner:visible')
    await expect(issue).toContainText('未知语言版本「4」')
    await win.locator('.editor-tab-label').filter({ hasText: '运算' }).first().click()
    await expect(table).toContainText('求和')
    await expect(issue).toHaveCount(0)
    await win.locator('.toolbar-btn-run').click()
    await expect(win.getByText(/未知语言版本「4」/).first()).toBeVisible()
    expect(existsSync(join(dir, 'build', 'native', 'windows-x64', '标量调用.exe'))).toBe(false)
    expect(readFileSync(join(dir, '启动.eyc'), 'utf8')).toMatch(/^\.版本 2/)
    await startup.click()
    await editor.locator('.view-line').first().click()
    await win.keyboard.press('Control+z')
    await expect(issue).toHaveCount(0)
    await expect(editor.locator('.view-line').first()).toContainText(/版本\s*2/)
    await win.evaluate(() => {
      window.nativeOutput = []
      window.api.on('compiler:output', message => window.nativeOutput.push(message.text))
      window.api.on('compiler:processExit', code => { window.nativeExit = code })
    })
    await win.locator('.toolbar-btn-run').click()
    await expect.poll(() => win.evaluate(() => window.nativeOutput)).toContain('* 42')
    await expect.poll(() => win.evaluate(() => window.nativeExit)).toBe(0)
    await editor.locator('.view-line').first().click()
    await win.keyboard.press('Control+Home')
    await win.keyboard.press('End')
    await win.keyboard.press('Shift+ArrowLeft')
    await win.keyboard.type('3')
    await expect(editor.locator('.view-line').first()).toContainText(/版本\s*3/)
    await expect(issue).toHaveCount(0)
    await win.evaluate(() => { window.nativeOutput = []; window.nativeExit = null })
    await win.locator('.toolbar-btn-run').click()
    await expect.poll(() => win.evaluate(() => window.nativeOutput)).toContain('* 42')
    await expect.poll(() => win.evaluate(() => window.nativeExit)).toBe(0)
  } finally {
    await closeAppDiscardingChanges(app)
  }
})
