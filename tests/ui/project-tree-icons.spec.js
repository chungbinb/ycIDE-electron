const { test, expect, _electron: electron } = require('@playwright/test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('项目树按分类、文件和声明显示图标，搜索后保留对应类型', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ycide-tree-icons-'))
  const root = path.resolve(__dirname, '../..')
  const project = path.join(tmp, '测试.epp')
  const files = [
    ['EFW', '主窗.efw', JSON.stringify({ name: '主窗', sourceFile: '界面.eyc', controls: [], width: 400, height: 300 })],
    ['EYC', '界面.eyc', '.程序集 界面\n.子程序 初始化\n返回 ()\n.子程序 刷新界面\n返回 ()'],
    ['EYC', '计算.eyc', '.程序集 计算\n.子程序 求结果'],
    ['EYC', '向量.ecc', '.程序集 向量\n.子程序 取长度'],
    ['EGV', '共享数据.egv', '.全局变量 当前值, 整数型'],
    ['ECS', '数学常量.ecs', '.常量 圆周率, 3.14\n.长文本常量 使用说明, "说明"'],
    ['EDT', '结构.edt', '.数据类型 坐标'],
    ['ELL', '外部调用.ell', '.DLL命令 取时间\n.指针命令 回调'],
    ['ERC', '素材.erc', '.资源 背景图, "image.png"\n.资源 音效, "tap.wav", 声音\n.资源 演示, "intro.mp4", 视频\n.资源 数据, "data.dat", 其它'],
  ]
  let app
  try {
    const entries = files.map(([type, name, source]) => {
      fs.writeFileSync(path.join(tmp, name), type === 'EFW' ? source : '.版本 2\n' + source)
      return 'File=' + type + '|' + name + '|0'
    })
    fs.writeFileSync(project, ['# YiCode Project File', 'Version=1', 'ProjectName=测试', 'OutputType=WindowsApp',
      'Platform=windows', 'UiProvider=ycide.krnln.win32', ...entries, ''].join('\n'))
    app = await electron.launch({
      args: [root, '--user-data-dir=' + path.join(tmp, 'profile'), project],
      cwd: root, env: { ...process.env, CI: '1' },
    })
    const page = await app.firstWindow()
    await page.locator('.vd-form-canvas').waitFor()
    const panel = page.locator('#sidebar-panel-project')
    if (!await panel.isVisible()) await page.getByTitle('项目管理器', { exact: true }).click()
    await expect(panel.locator('[data-symbol="project"]')).toBeVisible()
    const collapsed = panel.locator('.tree-branch:has(> .tree-arrow:not(.expanded))')
    for (let i = 0; i < 20 && await collapsed.count(); i++) await collapsed.first().click()
    await panel.locator('.tree-item:has([data-file-icon="eyc"])').first().dblclick()
    const tabIcons = page.locator('.editor-tab-icon')
    const paths = []
    for (const type of ['efw', 'eyc']) {
      const icon = tabIcons.locator('[data-file-icon="' + type + '"]')
      const outline = icon.locator('.file-icon-outline svg')
      await expect(outline).toBeVisible()
      await expect(icon.locator('.file-icon-color')).toBeHidden()
      paths.push(await outline.locator('path').last().getAttribute('d'))
    }
    expect(paths[0]).not.toEqual(paths[1])
    const fileIcons = panel.locator('[data-file-icon]')
    expect(await fileIcons.evaluateAll(items => items.map(item => item.dataset.fileIcon))).toEqual([
      'epp', 'efw', 'eyc', 'eyc', 'ecc', 'egv', 'ecs', 'edt', 'ell', 'erc',
    ])
    await expect(fileIcons.first().locator('.file-icon-outline svg')).toBeVisible()
    await expect(fileIcons.first().locator('.file-icon-color')).toBeHidden()
    const icons = panel.locator('.project-tree-icon')
    const names = () => icons.evaluateAll(items => items.map(item => item.dataset.symbol))
    expect(await names()).toEqual([
      'project', 'windows', 'window', 'sources', 'windowAssembly', 'sub', 'sub', 'assembly', 'sub', 'class', 'method',
      'globals', 'globalFile', 'field', 'constants', 'constantFile', 'constant', 'longConstant',
      'datatypes', 'datatypeFile', 'datatype', 'dllcmds', 'dllFile', 'dll', 'pointer',
      'resources', 'resourceFile', 'image', 'audio', 'video', 'resource', 'references',
    ])
    const active = panel.locator('.tree-item-active')
    await expect(active).toHaveCount(1)
    await expect(active).toHaveText('界面')
    for (const name of ['初始化', '刷新界面']) {
      await panel.getByText(name, { exact: true }).click()
      await expect(active).toHaveCount(1)
      await expect(active).toHaveText(name)
      await expect(panel.locator('[aria-current="page"]')).toHaveCount(1)
    }
    await panel.getByRole('searchbox').fill('取长度')
    await expect(icons).toHaveCount(4)
    expect(await names()).toEqual(['project', 'sources', 'class', 'method'])
  } finally {
    await app?.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
