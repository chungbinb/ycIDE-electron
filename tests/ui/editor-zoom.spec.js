const {test,expect,_electron} = require('@playwright/test')
const {mkdtempSync,writeFileSync,readFileSync,mkdirSync} = require('node:fs')
const {rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')

// 从排版后的文字读取真实边界，不使用编辑器自己的坐标换算函数。
async function boundary(row, token) {
  return row.evaluate((node, token) => {
    const nodes = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    for (let text = nodes.nextNode(); text; text = nodes.nextNode()) {
      const offset = text.data.indexOf(token)
      if (offset < 0) continue
      const range = document.createRange()
      range.setStart(text,offset)
      range.collapse(true)
      const {x,y,height} = range.getBoundingClientRect()
      return {x,y:y+height/2}
    }
    throw Error('找不到 ' + token)
  }, token)
}

// 让 Chromium 从实际编辑控件建立组合。系统输入法候选窗位于应用外，
// 此处验证它所依赖的焦点、输入框边界、组字偏移和取消后的源码。
async function checkComposition(page, input, boundary, original) {
  const session = await page.context().newCDPSession(page)
  const offset = original.indexOf('_DATA')
  try {
    await input.evaluate((el) => {
      el.addEventListener(
        'compositionstart',
        (e) => {
          el.dataset.composing = String(e.isTrusted)
        },
        { once: true }
      )
    })
    await session.send('Input.imeSetComposition', { text: '易承', selectionStart: 2, selectionEnd: 2 })
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        )
    )
    await expect(page.locator('.editor-tab-modified')).toHaveCount(0)
    const value = await page.evaluate(({ x, y }) => {
      const el = document.activeElement
      const box = el.getBoundingClientRect()
      return {
        value: el.value,
        trusted: el.dataset.composing,
        start: el.selectionStart,
        end: el.selectionEnd,
        inside: x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
        visible: document.elementFromPoint(x, y) === el,
      }
    }, boundary)
    expect(value).toEqual({
      value: original.replace('_DATA', '易承_DATA'),
      trusted: 'true',
      start: offset + 2,
      end: offset + 2,
      inside: true,
      visible: true,
    })
    await session.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await expect(input).toHaveValue(original)
    await expect(input).toBeFocused()
  } finally {
    await session.detach()
  }
}

const profiles = [
  ...[10, 13, 14, 18, 26].map((font) => ({ font })),
  ...[
    [10, 1],
    [16, 1.25],
    [24, 1.5],
    [14, 2],
  ].flatMap(([font, scale]) => [
    { font, scale },
    { font, scale, dark: true },
  ]),
]
for (const {font, scale, dark} of profiles) {
  test((scale ? '经典皮肤 '+scale*100+'% '+(dark?'深色 ':'浅色 ') : '')+'字号 '+font+' 普通行与流程行的光标、拖选及滚动后的 Ctrl 单击定位',async () => {
    const dir = mkdtempSync(join(tmpdir(),'ycide-zoom-'))
    const profile = join(dir,'profile')
    const project = join(dir,'示例.epp')
    const line = '局_大字节集 ＝ 到字节集 (“HEADER_DATA_1234567890”)'
    mkdirSync(profile)
    writeFileSync(join(profile,'ide-settings.json'),JSON.stringify({editorFontSize:font, ...(scale ? {editorLineHeight:font + 6} : {})}))
    writeFileSync(project,['ProjectName=示例','OutputType=WindowsConsole','Platform=windows',
      'File=EYC|入口.eyc|1','File=EYC|工具.eyc|0'].join('\n'))
    writeFileSync(join(dir,'入口.eyc'),['.版本 2','.程序集 入口','.子程序 _启动子程序, 整数型',
      '.局部变量 局_大字节集, 字节集',line,'.如果真 (1 ＝ 1)','    '+line,'.如果真结束',
      '返回 ('+'1 ＋ '.repeat(55)+'跨文件求和 (1))'].join('\n'))
    writeFileSync(join(dir,'工具.eyc'),['.版本 2','.程序集 工具','.子程序 占位','返回 ()',
      '.子程序 跨文件求和, 整数型, 公开','.参数 数, 整数型','返回 (数 + 1)'].join('\n'))
    const original = readFileSync(join(dir,'入口.eyc'),'utf8')
    let app
    try {
      app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+profile,...(scale?['--force-device-scale-factor='+scale]:[]),project],env:{...process.env,CI:'1'}})
      const page = await app.firstWindow()
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1760,960))
      // Playwright 的视口模拟会把 Electron 的真实显示比例重置成 1。
      if (!scale) await page.setViewportSize({width:1760,height:960})
      if (scale) {
        await page.getByRole('menuitem',{name:'查看(V)'}).click()
        await page.getByRole('menuitem',{name:'皮肤与布局…'}).click()
        await page.locator('[data-skin-id="ycide.classic"]').click()
        if(dark)await page.locator('.skin-manager').getByRole('combobox',{name:'配色'}).selectOption('dark')
        await page.locator('.skin-manager').getByRole('button',{name:'预览',exact:true}).click()
        await page.locator('.skin-preview').getByRole('button',{name:'保留',exact:true}).click()
        await expect(page.locator('.skin-preview')).toHaveCount(0)
        const active=page.locator('.mdi-frame.is-active')
        if(await active.getAttribute('data-maximized')!=='true')await active.locator('.mdi-caption').dblclick()
        await expect(active).toHaveAttribute('data-maximized','true')
        expect(await page.evaluate(()=>devicePixelRatio)).toBeCloseTo(scale,2)
        expect(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--bg-primary')==='#efefef')).toBe(!dark)
      }
      const lines = page.locator('.eyc-code-line:visible')
      const rows = lines.filter({hasText:'HEADER_DATA'})
      await expect(rows).toHaveCount(2)
      await page.evaluate(()=>document.fonts.ready)
      for (const row of [rows.first(),rows.last()]) {
        const p = await boundary(row,'_DATA')
        await page.mouse.click(p.x,p.y)
        const input = row.locator('.eyc-inline-input')
        await expect(input).toBeFocused()
        await expect(input).toHaveJSProperty('selectionStart',line.indexOf('_DATA'))
        await expect(input).toHaveJSProperty('selectionEnd',line.indexOf('_DATA'))
        await checkComposition(page,input,p,line)
      }

      const a = await boundary(rows.first(),'HEADER')
      const b = await boundary(rows.first(),'_DATA')
      await page.mouse.move(a.x,a.y)
      await page.mouse.down()
      await page.mouse.move(b.x,b.y,{steps:12})
      await page.mouse.up()
      const edited = rows.first().locator('.eyc-inline-input')
      await expect(edited).toBeFocused()
      await expect.poll(()=>edited.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe('HEADER')

      // 从有缩进的流程行移到普通行，旧输入框的 blur 不得使用新行的缩进再次提交。
      expect(await page.locator('.editor-tab-modified').count()).toBe(0)
      const long = lines.filter({hasText:'跨文件求和'}).first()
      const box = await long.boundingBox()
      await page.mouse.click(box.x+45,box.y+box.height/2)
      const input = long.locator('.eyc-inline-input')
      await expect(input).toBeFocused()
      await input.press('End')
      const end = await input.evaluate(async el=>{
        let parent = el.parentElement
        while (parent) {
          if (parent.scrollWidth>parent.clientWidth && /scroll|auto/.test(getComputedStyle(parent).overflowX)) {
            parent.scrollLeft = parent.scrollWidth
            break
          }
          parent = parent.parentElement
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        const text = el.parentElement.querySelector('.eyc-code-inline-edit-measure').firstChild
        const start = text.data.indexOf('跨文件求和')
        const range = document.createRange()
        range.setStart(text,start)
        range.setEnd(text,start+1)
        const rect = range.getBoundingClientRect()
        const x = rect.x+rect.width*0.4, y = rect.y+rect.height/2
        return {x,y,visible:document.elementFromPoint(x,y)===el,scroll:el.scrollLeft+(parent?.scrollLeft??0)}
      })
      expect(end.visible).toBe(true)
      expect(end.scroll).toBeGreaterThan(0)
      await page.keyboard.down('Control')
      try { await page.mouse.click(end.x,end.y) } finally { await page.keyboard.up('Control') }
      await expect(page.locator('tr.eyc-data-row:visible').filter({hasText:'跨文件求和'})).toBeVisible()
      await expect(page.locator('.editor-tab')).toHaveCount(2)
      expect(await page.locator('.editor-tab-modified').count()).toBe(0)
      expect(readFileSync(join(dir,'入口.eyc'),'utf8')).toBe(original)
    } catch (error) {
      // 若回归产生了未保存标记，清理测试实例时不能让“保存更改”对话框掩盖首个断言。
      await app?.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
      throw error
    } finally {
      await app?.close().catch(()=>{})
      await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150})
    }
  })
}
