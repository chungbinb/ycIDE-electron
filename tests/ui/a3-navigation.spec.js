const {test, expect, _electron} = require('@playwright/test')
const fs = require('node:fs')

async function launch(info, lines, extra, run) {
  const project = info.outputPath('导航.epp')
  fs.writeFileSync(project, ['ProjectName=导航','OutputType=WindowsConsole','Platform=windows','File=EYC|界面.eyc|1', ...extra,''].join('\n'))
  fs.writeFileSync(info.outputPath('界面.eyc'), ['.版本 2','.程序集 界面','.子程序 _启动子程序, 整数型',...lines].join('\n'))
  const app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),project],env:{...process.env,CI:'1'}})
  try {
    const main = await app.firstWindow()
    await expect(main.locator('.eyc-table-editor')).toBeVisible()
    await run(main,app)
  } finally {
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close()
  }
}

async function select(page,line,name) {
  const row = page.locator('[data-line-index="'+line+'"] .eyc-code-line').first()
  await row.dblclick()
  await row.locator('input').evaluate((i,n)=>{ i.focus(); i.setSelectionRange(i.value.indexOf(n),i.value.indexOf(n)+n.length) },name)
}

test('独立源码窗口 F12 选中关联窗口的控件，返回后恢复选区',async ({}, info)=>{
  fs.writeFileSync(info.outputPath('主窗.efw'),JSON.stringify({name:'主窗',sourceFile:'界面.eyc',formWidth:400,formHeight:260,
    controls:[{id:'btn',name:'确认按钮',type:'按钮',left:10,top:20,width:90,height:30,properties:{标题:'确认'}}]}))
  await launch(info,['确认按钮.标题 ＝ “确定”','返回 (0)'],['File=EFW|主窗.efw|0'],async (main,app)=>{
    const ready = app.waitForEvent('window')
    await main.locator('.editor-tab.active .editor-tab-label').dblclick()
    const child = await ready
    const input = child.locator('.eyc-inline-input')
    const expectButtonSelection = async () => {
      // 独立窗口获得焦点和恢复原选区分两步完成，后续按键应在选区就绪后发送。
      await expect(input).toBeFocused()
      await expect.poll(() => input.evaluate(i =>
        i.ownerDocument.hasFocus() ? i.value.slice(i.selectionStart,i.selectionEnd) : ''
      )).toBe('确认按钮')
    }
    await select(child,3,'确认按钮')
    await child.keyboard.press('F12')
    await expect.poll(()=>main.evaluate(()=>document.hasFocus())).toBe(true)
    const selected = main.locator('.vd-control-selected[aria-label^="确认按钮"]')
    await expect(selected).toBeVisible()
    await main.keyboard.press('Alt+ArrowLeft')
    await expectButtonSelection()
    await child.keyboard.press('Alt+ArrowRight')
    await expect(selected).toBeVisible()
    await expect.poll(()=>main.evaluate(()=>document.hasFocus())).toBe(true)
    await main.keyboard.press('Alt+ArrowLeft')
    await expectButtonSelection()
    await child.keyboard.press('ArrowRight')
    await child.keyboard.press('Delete')
    await expect(input).toHaveValue(/^确认按钮标题/)
    await child.keyboard.type('.')
    await expect(input).toHaveValue(/^确认按钮\.标题/)
    const members=child.locator('.eyc-ac-name')
    const title = members.filter({hasText:/^标题$/})
    await expect(title).toBeVisible()
    // 覆盖旧输入框失焦后 150 ms 的延迟关闭，列表不能在用户选择前自行消失。
    await child.waitForTimeout(200)
    await expect(title).toBeVisible()
    await expect(members.filter({hasText:'取文本中间'})).toHaveCount(0)
  })
})

test('模块 F12 打开明文定义，编译模块只显示接口',async ({},info)=>{
  fs.mkdirSync(info.outputPath('modules'),{recursive:true})
  const image = info.outputPath('fixture.cjs')
  require('esbuild').buildSync({entryPoints:['src/main/yec.ts'],platform:'node',bundle:true,outfile:image})
  const header = '.模块版本 1'
  fs.writeFileSync(info.outputPath('modules/a.ycm'),header+'\n.子程序 明文求和, 整数型, 公开\n返回 (42)')
  fs.writeFileSync(info.outputPath('modules/b.yec'),require(image).compileYec(header,['.子程序 编译求和, 整数型, 公开\n返回 (83)']))
  await launch(info,['明文求和 ()','编译求和 ()','返回 (0)'],['Module=modules/a.ycm','Module=modules/b.yec'],async (main,app)=>{
    for (const [line,name] of [[3,'明文求和'],[4,'编译求和']]) {
      await select(main,line,name)
      const ready=app.waitForEvent('window',{timeout:4500})
      await main.keyboard.press('F12')
      const popup=await ready
      await expect(popup.locator('.mp-name').first()).toHaveText(name)
      if (line===3) await expect(popup.locator('article pre')).toContainText('返回 (42)')
      else {
        await expect(popup.locator('article')).toContainText('显示公开接口')
        await expect(popup.locator('article pre')).toHaveCount(0)
      }
      await popup.keyboard.press('Alt+ArrowLeft').catch(error => { if (!popup.isClosed()) throw error })
      await expect.poll(()=>popup.isClosed()).toBe(true)
    }
  })
})

test('拼音首字母命中取文本中间',async ({},info)=>{
  await launch(info,['返回 (0)'],[],async main=>{
    await select(main,3,'返回 (0)')
    await main.keyboard.type('qwbzj')
    await expect(main.locator('.eyc-ac-item-active .eyc-ac-name')).toHaveText('取文本中间')
  })
})

test('独立窗口从长文件跳到主窗口另一程序集，往返恢复滚动、选区和焦点',async ({},info)=>{
  fs.writeFileSync(info.outputPath('工具.eyc'),['.版本 2','.程序集 工具','.子程序 远程相加, 整数型, 公开','返回 (2)'].join('\n'))
  await launch(info,[...Array(400).fill('调试输出 (0)'),'返回 (远程相加 ())'],['File=EYC|工具.eyc|0'],async (main,app)=>{
    const ready=app.waitForEvent('window')
    await main.locator('.editor-tab.active .editor-tab-label').dblclick()
    const child=await ready
    const wrapper=child.locator('.eyc-table-wrapper')
    await wrapper.evaluate(el=>{ el.scrollTop=el.scrollHeight })
    await select(child,403,'远程相加')
    const top=await wrapper.evaluate(el=>el.scrollTop)
    expect(top).toBeGreaterThan(1000)
    await child.keyboard.press('F12')
    const target=main.locator('[data-line-index="2"]').filter({hasText:'远程相加'})
    await expect(target).toBeInViewport()
    await expect.poll(()=>main.evaluate(()=>document.hasFocus())).toBe(true)
    await main.keyboard.press('Alt+ArrowLeft')
    await expect.poll(()=>child.evaluate(()=>{const i=document.activeElement;return i.value?.slice(i.selectionStart,i.selectionEnd)})).toBe('远程相加')
    await expect.poll(()=>wrapper.evaluate(el=>el.scrollTop)).toBeCloseTo(top,0)
    await child.keyboard.press('Alt+ArrowRight')
    await expect(target).toBeInViewport()
    await expect.poll(()=>main.evaluate(()=>document.hasFocus())).toBe(true)
  })
})

test('两个其他窗口含同名控件时选择设计器',async ({},info)=>{
  const forms=['甲窗','乙窗']
  for(const name of forms) fs.writeFileSync(info.outputPath(name+'.efw'),JSON.stringify({name,formWidth:400,formHeight:260,
    controls:[{id:name,name:'确认按钮',type:'按钮',left:10,top:20,width:90,height:30,properties:{标题:name}}]}))
  await launch(info,['确认按钮.标题 ＝ “确定”','返回 (0)'],forms.map(name=>'File=EFW|'+name+'.efw|0'),async main=>{
    await select(main,3,'确认按钮')
    await main.keyboard.press('F12')
    await main.getByRole('button',{name:'乙窗 · 确认按钮'}).click()
    await expect(main.locator('.vd-control-selected')).toContainText('乙窗')
  })
})

test('补全按简单赋值左侧类型排序',async ({},info)=>{
  await launch(info,['.局部变量 目标, 文本型','.局部变量 结果甲, 整数型','.局部变量 结果乙乙, 文本型','目标 ＝ 0','返回 (0)'],[],async main=>{
    await select(main,6,'0')
    await main.keyboard.insertText('结果')
    await expect(main.locator('.eyc-ac-item-active .eyc-ac-name')).toHaveText('结果乙乙')
  })
})

test('代码行输入跨诊断、退格到空行和中文组合后保留焦点',async ({},info)=>{
  await launch(info,['返回 (0)'],[],async main=>{
    await select(main,3,'返回 (0)')
    const input=main.locator('.eyc-inline-input')
    await main.keyboard.type('zzqx')
    await main.waitForTimeout(600)
    await expect(input).toBeFocused()
    await expect(input).toHaveValue('zzqx')
    for(let n=0;n<4;n++) await main.keyboard.press('Backspace')
    await main.waitForTimeout(450)
    await expect(input).toBeFocused()
    await expect(input).toHaveValue('')
    const session=await main.context().newCDPSession(main)
    await session.send('Input.imeSetComposition',{text:'tiaoshi',selectionStart:7,selectionEnd:7})
    await main.waitForTimeout(450)
    await expect(input).toBeFocused()
    await session.send('Input.insertText',{text:'调试输出'})
    await session.detach()
    await main.keyboard.insertText('(到文本(1)')
    await main.keyboard.type(')')
    await expect(input).toHaveValue(/调试输出\s*[(（]到文本\s*[(（]1[)）][)）]/)
    await expect(input).toBeFocused()
    await main.keyboard.press('Control+s')
    await expect.poll(()=>fs.readFileSync(info.outputPath('界面.eyc'),'utf8')).toContain('调试输出')
  })
})
