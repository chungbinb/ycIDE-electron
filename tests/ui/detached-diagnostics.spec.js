const { test, expect, _electron: electron } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')

test('设计器分离或重新获得焦点时，源码仍按关联窗口校验控件', async ({}, info) => {
  const root = path.resolve(__dirname, '../..')
  const project = info.outputPath('测试.epp')
  fs.writeFileSync(project, ['# YiCode Project File', 'Version=1', 'ProjectName=测试', 'OutputType=WindowsApp',
    'Platform=windows', 'UiProvider=ycide.krnln.win32', 'File=EFW|主窗.efw|1', 'File=EYC|计算.eyc|0', ''].join('\n'))
  const controls = ['左值', '右值', '结果'].map((name, i) => ({
    id: 'ctrl' + i, name, type: i === 2 ? '标签' : '编辑框', left: 12, top: i * 40, width: 120, height: 26, properties: {},
  }))
  fs.writeFileSync(info.outputPath('主窗.efw'), JSON.stringify({ name: '主窗', sourceFile: '计算.eyc', controls, width: 400, height: 300 }))
  fs.writeFileSync(info.outputPath('计算.eyc'), '.版本 2\n.程序集 窗口程序集_主窗\n.子程序 加法\n结果.标题 = 到文本 (到数值 (左值.内容) + 到数值 (右值.内容))\n不存在的控件.标题 = “测试”')
  const app = await electron.launch({ args: [root, '--user-data-dir=' + info.outputPath('profile'), project], cwd: root, env: { ...process.env, CI: '1' } })
  try {
    const main = await app.firstWindow()
    await expect(main.locator('.vd-form-canvas')).toBeVisible()
    const panel = main.locator('#sidebar-panel-project')
    if (!await panel.isVisible()) await main.getByTitle('项目管理器', { exact: true }).click()
    const collapsed = panel.locator('.tree-branch:has(> .tree-arrow:not(.expanded))')
    for (let i = 0; i < 8 && await collapsed.count(); i++) await collapsed.first().click()
    await panel.locator('.tree-item:has([data-file-icon="eyc"])').first().dblclick()
    const errors = main.locator('.eyc-code-line-error')
    await expect(errors).toHaveCount(1)
    await expect(errors).toContainText('不存在的控件')
    const popup = app.waitForEvent('window')
    await main.locator('.editor-tab:has([data-file-icon="efw"]) .editor-tab-label').dblclick()
    const designer = await popup
    await designer.locator('.vd-form-canvas').click()
    await expect(main.locator('.eyc-table-editor')).toBeVisible()
    await expect(errors).toHaveCount(1)
    await expect(errors).toContainText('不存在的控件')
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
    await app.close()
  }
})
