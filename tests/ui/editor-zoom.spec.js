const {test,expect,_electron} = require('@playwright/test')
const {mkdtempSync,writeFileSync,mkdirSync} = require('node:fs')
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

for (const font of [10,13,14,18,26]) {
  test('字号 '+font+' 普通行与流程行的光标、拖选及滚动后的 Ctrl 单击定位',async () => {
    const dir = mkdtempSync(join(tmpdir(),'ycide-zoom-'))
    const profile = join(dir,'profile')
    const project = join(dir,'示例.epp')
    const line = '局_大字节集 ＝ 到字节集 (“HEADER_DATA_1234567890”)'
    mkdirSync(profile)
    writeFileSync(join(profile,'ide-settings.json'),JSON.stringify({editorFontSize:font}))
    writeFileSync(project,['ProjectName=示例','OutputType=WindowsConsole','Platform=windows',
      'File=EYC|入口.eyc|1','File=EYC|工具.eyc|0'].join('\n'))
    writeFileSync(join(dir,'入口.eyc'),['.版本 2','.程序集 入口','.子程序 _启动子程序, 整数型',
      '.局部变量 局_大字节集, 字节集',line,'.如果真 (1 ＝ 1)','    '+line,'.如果真结束',
      '返回 ('+'1 ＋ '.repeat(55)+'跨文件求和 (1))'].join('\n'))
    writeFileSync(join(dir,'工具.eyc'),['.版本 2','.程序集 工具','.子程序 占位','返回 ()',
      '.子程序 跨文件求和, 整数型, 公开','.参数 数, 整数型','返回 (数 + 1)'].join('\n'))
    let app
    try {
      app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+profile,project],env:{...process.env,CI:'1'}})
      const page = await app.firstWindow()
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1760,960))
      await page.setViewportSize({width:1760,height:960})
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
    } finally {
      await app?.close().catch(()=>{})
      await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150})
    }
  })
}
