const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { launchIsolatedApp } = require('./helpers/launch-app')
const { closeAppDiscardingChanges } = require('./helpers/close-app')

async function withNativeProject(id, verify) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ycide-' + id + '-'))
  const { app, userData } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    await page.locator('.titlebar').waitFor()
    expect((await page.evaluate(name => window.api.library.load(name), id)).success).toBe(true)
    await page.getByRole('menuitem', { name: '文件(F)', exact: true }).click()
    await page.getByRole('menuitem', { name: /新建项目/ }).click()
    const dialog = page.getByRole('dialog', { name: '新建项目' })
    await dialog.getByRole('combobox', { name: '目标平台' }).selectOption('windows')
    await dialog.getByLabel('窗口 UI 支持库：', { exact: true }).selectOption('ycide.krnln.win32')
    await dialog.getByLabel('项目名称：', { exact: true }).fill(id + 'Test')
    await dialog.locator('.np-path-row input').fill(directory)
    await dialog.getByRole('button', { name: '确认创建项目' }).click()
    await verify(page, path.join(directory, id + 'Test', '_启动窗口.efw'))
  } finally {
    await closeAppDiscardingChanges(app)
    fs.rmSync(directory, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

test('原生窗口从工具箱添加 ycUI按钮，设置圆角和主色后保存', async () => {
  await withNativeProject('ycui', async (page, form) => {
    await page.getByLabel('组件分类').selectOption({ label: 'Direct2D控件' })
    await page.getByRole('button', { name: 'ycUI按钮 (ycui)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 100, y: 120 } })
    const button = page.locator('.vd-preview-ycui-button')
    await expect(button).toBeVisible()
    await expect(page.locator('select[title="选择并加入事件处理子程序"] option').filter({ hasText: '被单击' })).toHaveCount(1)
    await page.getByRole('button', { name: /编辑圆角半径，当前值/ }).click()
    const radius = page.getByRole('textbox', { name: '编辑圆角半径', exact: true })
    await radius.fill('12')
    await radius.press('Enter')
    await page.locator('.prop-row', { hasText: '主色模式' }).locator('select').selectOption({ label: '真' })
    await expect(button).toHaveCSS('border-radius', '12px')
    await expect(button).toHaveCSS('background-color', 'rgb(15, 108, 189)')
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'ycui', typeId: 'ycButton', properties: { 圆角半径: 12, 主色模式: true },
    })
  })
})

test('图形窗口在设计器显示四个图形事件，保存比例和编辑设置', async () => {
  await withNativeProject('figures', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^GDI控件$/ })
    await expect(group).toHaveCount(1)
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button', { name: '图形窗口 (figures)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 100, y: 120 } })
    await expect(page.locator('.vd-preview-drawpanel')).toBeVisible()
    const events = page.locator('select[title="选择并加入事件处理子程序"] option')
    await expect(events.filter({ hasText: '图形鼠标' })).toHaveCount(4)
    await page.getByRole('button', { name: /编辑显示比例，当前值/ }).click()
    const zoom = page.getByRole('textbox', { name: '编辑显示比例', exact: true })
    await zoom.fill('150')
    await zoom.press('Enter')
    await page.locator('.prop-row', { hasText: '允许编辑文本' }).locator('select').selectOption({ label: '真' })
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'figures', typeId: 'FigureWindow', properties: { 显示比例: 150, 允许编辑文本: true },
    })
  })
})

test('加载转换后的界面库并在侧栏搜索成员命令', async () => {
  const { app } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    await page.locator('.titlebar').waitFor()
    const result = await page.evaluate(() => window.api.library.load('iext'))
    expect(result.success).toBe(true)
    await page.getByTitle('支持库', { exact: true }).first().click()
    const panel = page.locator('#sidebar-panel-library')
    await expect(panel.getByText('扩展界面支持库一', { exact: true })).toBeVisible()
    await panel.getByRole('searchbox').fill('取缩进层次')
    await expect(panel.getByText('取缩进层次', { exact: true })).toBeVisible()
    await expect(panel.getByText('树型框', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('数据图表支持库的三个图表可用，设计器预览标题并保存双精度数值', async () => {
  await withNativeProject('echartbar', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^GDI控件$/ })
    await categories.selectOption(await group.getAttribute('value'))
    for (const type of ['柱状图控件', '饼形图控件', '曲线图控件']) {
      await expect(page.getByRole('button', { name: type + ' (echartbar)', exact: true })).toBeVisible()
    }
    await page.getByRole('button', { name: '柱状图控件 (echartbar)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 60, y: 60 } })
    const preview = page.locator('.vd-preview-chart')
    await expect(preview).toBeVisible()
    for (const [key, value] of [['标题文字', '测试销售额'], ['当前数据值', '12.375'], ['显示小数位', '3']]) {
      await page.getByRole('button', { name: new RegExp('^编辑' + key + '(，|$)') }).click()
      const input = page.getByRole('textbox', { name: '编辑' + key, exact: true })
      await input.fill(value)
      await input.press('Enter')
    }
    await expect(preview).toContainText('测试销售额')
    await expect(preview).toContainText('12.375')
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      libraryId: 'echartbar', typeId: 'BarChart', properties: { 标题文字: '测试销售额', 当前数据值: 12.375, 显示小数位: 3 },
    })
  })
})

test('语音识别作为功能组件保存并生成识别文本事件', async () => {
  await withNativeProject('espeechengine', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^功能组件$/ })
    await expect(group).toHaveCount(1)
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button', { name: '语音识别 (espeechengine)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 90, y: 90 } })
    await expect(page.locator('.vd-preview-speech')).toHaveText('语音')
    const events = page.locator('select[title="选择并加入事件处理子程序"]')
    const event = events.locator('option').filter({ hasText: /^[✓\s]*识别到语音$/ })
    await expect(event).toHaveCount(1)
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      type: '语音识别', libraryId: 'espeechengine', typeId: 'ESpeechReco', width: 32, height: 32,
    })
    await events.selectOption(await event.getAttribute('value'))
    await expect(page.getByText('识别文本', { exact: true }).first()).toBeVisible()
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(form.replace(/\.efw$/, '.eyc'), 'utf8'))
      .toMatch(/\.子程序\s+_\S+_识别到语音[\s\S]*\.参数\s+识别文本,\s*文本型/)
  })
})

test('ZIP压缩作为功能组件保存，提供压缩及解压缩进度事件', async () => {
  await withNativeProject('ecompress', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: /^功能组件$/ })
    await expect(group).toHaveCount(1)
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button', { name: 'ZIP压缩 (ecompress)', exact: true }).click()
    await page.locator('.vd-form-canvas').click({ position: { x: 90, y: 90 } })
    await expect(page.locator('.vd-preview-zip')).toHaveText('ZIP')
    const events = page.locator('select[title="选择并加入事件处理子程序"]')
    const options = events.locator('option')
    const progress = options.filter({ hasText: /^[✓\s]*压缩进度$/ })
    await expect(progress).toHaveCount(1)
    await expect(options.filter({ hasText: /^[✓\s]*解压缩进度$/ })).toHaveCount(1)
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
      type: 'ZIP压缩', libraryId: 'ecompress', typeId: 'ZIP', width: 32, height: 32,
    })
    await events.selectOption(await progress.getAttribute('value'))
    await expect(page.getByText('已完成百分比', { exact: true }).first()).toBeVisible()
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(form.replace(/\.efw$/, '.eyc'), 'utf8'))
      .toMatch(/\.子程序\s+_\S+_压缩进度,\s*逻辑型[\s\S]*\.参数\s+已完成百分比,\s*整数型/)
  })
})

for (const [id, category, controls] of [
  ['vclbase', '扩展界面控件', ['VCL表格','VCL面板','键值编辑器','VCL高级组合框']],
  ['jedi', '扩展界面控件', ['鼠标手势框','目录编辑框','文件名编辑框','字体选择框','带按钮编辑框']],
  ['eexcel2000', '功能组件', ['Excel程序','Excel工作簿','Excel图表']],
  ['eppt2000', '功能组件', ['PPT程序','PPT文稿','PPT播放']],
  ['edirectx', '功能组件', ['输入设备']],
  ['htmlview', '扩展界面控件', ['超文本浏览框']],
  ['eoalib', '扩展界面控件', ['办公组件']],
  ['eword2000', '功能组件', ['Word程序', 'Word文档集', 'Word图形']],
  ['egrid', '扩展界面控件', ['高级表格']],
  ['codestyleedit', '扩展界面控件', ['代码编辑框']],
  ['emmedia', '功能组件', ['系统音量', '录音', 'MIDI演奏', '录音音波', 'CD播放', '媒体播放', '音频转换']],
  ['phonecortrol', '功能组件', ['电话控制']],
  ['iext2', '扩展界面控件', ['超级编辑框', '超级按钮', '分隔条', '高级影像框', 'IP编辑框', '动画框', '动画物体']],
  ['iext3', '扩展界面控件', ['高级选择夹', '卷帘式菜单']],
  ['iext5', '扩展界面控件', ['简单超文本框', '气球提示框']],
  ['iext6', '扩展界面控件', ['多功能条']],
  ['iext', '扩展界面控件', ['树型框', '状态条', '工具条', '超级列表框', '透明标签']],
  ['edb', '功能组件', ['数据库连接', '记录集']],
  ['cncalendar', '农历控件', ['农历日期框', '农历月历']],
  ['evectoraframe', '矢量动画控件', ['矢量动画框']],
]) {
  test('本批迁移工具箱加载并保存 ' + id, async () => {
    await withNativeProject(id, async (page, form) => {
      const categories = page.getByLabel('组件分类')
      const option = categories.locator('optgroup[label="第三方组件"] option').filter({ hasText: category })
      await expect(option).toHaveCount(1)
      await categories.selectOption(await option.getAttribute('value'))
      for (const name of controls) {
        await expect(page.getByRole('button', { name: name + ' (' + id + ')', exact: true })).toBeVisible()
      }
      await page.getByRole('button', { name: controls[0] + ' (' + id + ')', exact: true }).click()
      await page.locator('.vd-form-canvas').click({ position: { x: 70, y: 70 } })
      await page.keyboard.press('Control+s')
      await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls[0]).toMatchObject({
        libraryId: id, type: controls[0],
      })
    })
  })
}

test('原生进度条提供鼠标事件并创建带参逻辑型处理程序', async () => {
  await withNativeProject('krnln', async (page, form) => {
    await page.getByRole('button', { name: /^进度条( |$)/ }).first().click()
    await page.locator('.vd-form-canvas').click({ position: { x: 90, y: 90 } })
    const events = page.locator('select[title="选择并加入事件处理子程序"]')
    await expect(events).toBeEnabled()
    for (const name of ['鼠标左键被按下', '鼠标左键被放开', '被双击', '鼠标右键被按下', '鼠标右键被放开', '鼠标位置被移动', '滚轮被滚动']) {
      await expect(events.locator('option').filter({ hasText: name })).toHaveCount(1)
    }
    await events.selectOption(await events.locator('option').filter({ hasText: '鼠标左键被按下' }).getAttribute('value'))
    await expect(page.getByText('横向位置', { exact: true }).first()).toBeVisible()
    await page.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(form.replace(/\.efw$/, '.eyc'), 'utf8'))
      .toMatch(/\.子程序\s+_进度条1_鼠标左键被按下,\s*逻辑型[\s\S]*\.参数\s+横向位置,\s*整数型[\s\S]*\.参数\s+纵向位置,\s*整数型[\s\S]*\.参数\s+功能键状态,\s*整数型/)
  })
})

test('核心库新增的七种原生控件同时提供专属事件和鼠标事件', async () => {
  await withNativeProject('krnln', async (page, form) => {
    const cases = [
      ['驱动器框', '驱动器被改变'], ['目录框', '目录被改变'], ['文件框', '选择文件被改变'],
      ['颜色选择器', '颜色被改变'], ['调节器', '调节钮被按下'], ['表格','尺寸被扩展'], ['数据源','添加记录'],
    ]
    for (const [i, [name, event]] of cases.entries()) {
      await page.getByRole('button', { name: name + ' (krnln)', exact: true }).click()
      await page.locator('.vd-form-canvas').click({ position: { x: 20 + (i % 3) * 180, y: 40 + Math.floor(i / 3) * 150 } })
      const options = page.locator('select[title="选择并加入事件处理子程序"] option')
      await expect(options.filter({ hasText: event })).toHaveCount(1)
      await expect(options.filter({ hasText: '鼠标左键被按下' })).toHaveCount(1)
    }
    await page.keyboard.press('Control+s')
    await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).controls.map(c => c.type)).toEqual(cases.map(c => c[0]))
  })
})

test('核心库端口保存并提供信号和数据事件', async () => {
  await withNativeProject('krnln', async (page, form) => {
    const categories = page.getByLabel('组件分类')
    const group = categories.locator('option').filter({hasText:/^功能组件$/}).first()
    await categories.selectOption(await group.getAttribute('value'))
    await page.getByRole('button',{name:'端口 (krnln)',exact:true}).click()
    await page.locator('.vd-form-canvas').click({position:{x:90,y:90}})
    const events = page.locator('select[title="选择并加入事件处理子程序"] option')
    for(const event of ['收到信号','数据到达']) await expect(events.filter({hasText:event})).toHaveCount(1)
    await page.keyboard.press('Control+s')
    await expect.poll(()=>JSON.parse(fs.readFileSync(form,'utf8')).controls[0].type).toBe('端口')
  })
})
