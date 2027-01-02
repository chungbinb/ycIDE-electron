const { test, expect, _electron } = require('@playwright/test')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')

test('查看器分离与停靠保留查询，局部变量重命名可预览并撤销', async () => {
  const dir = mkdtempSync(join(tmpdir(),'ycide-nav-'))
  const project = join(dir,'示例.epp')
  writeFileSync(project,'ProjectName=示例\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|程序集.eyc|1\n')
  writeFileSync(join(dir,'程序集.eyc'),[
    '.版本 2','.程序集 程序集','.子程序 _启动子程序, 整数型','.局部变量 数, 整数型',
    '数 = 数 + 1','调试输出 (数)','返回 (数)'
  ].join('\n'))
  const app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+join(dir,'profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page = await app.firstWindow()
    await page.locator('.editor-tab').first().waitFor()
    await page.getByTitle('支持库',{exact:true}).first().click()
    await page.getByText('支持库查看器',{exact:true}).first().click()
    const view = page.locator('.module-public.library-public')
    await expect(view.locator('article h2')).toContainText('核心支持库')
    await expect(view.locator('nav summary').first()).toContainText('命令')
    await expect(view.locator('article table').first()).toBeVisible()
    await view.locator('input').fill('qwbzj')
    await expect(view.locator('article .mp-name').first()).toHaveText('取文本中间')
    await view.getByRole('button',{name:'取文本中间',exact:true}).first().click()
    await expect(view.locator('article table')).toHaveCount(1)
    await expect(view.locator('article table')).toContainText('参数名')
    await view.getByRole('button',{name:'收藏',exact:true}).click()
    const ready = app.waitForEvent('window')
    await view.getByText('独立窗口').click()
    const child = await ready
    await expect(child.getByText('取消收藏')).toBeVisible()
    await expect(child.locator('article table')).toHaveCount(1)
    await child.keyboard.press('Control+f')
    await expect(child.getByRole('searchbox')).toBeFocused()
    await child.getByText('停靠到主窗口').click()
    await expect(view.locator('input')).toHaveValue('qwbzj')
    await view.locator('input').fill('按钮')
    await view.locator('nav details details summary').filter({hasText:/^按钮（/}).first().click()
    await expect(view.locator('article table').first()).toContainText('成员名')
    await expect(view.locator('article table').first()).toContainText('事件')
    await view.locator('input').fill('')
    const constants = view.locator('nav details').filter({has:page.locator('summary').filter({hasText:/^常量（/})}).first()
    await constants.locator('summary').first().click()
    await constants.locator('button').first().click()
    await expect(view.locator('article table')).toContainText('常量名')
    await page.getByLabel('关闭查看器').click()
    const row = page.locator('[data-line-index="5"]').first()
    await row.dblclick()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Shift+ArrowLeft')
    const selected = () => page.evaluate(() => {
      const input = document.activeElement
      return input.value?.slice(input.selectionStart,input.selectionEnd)
    })
    await expect.poll(selected).toBe('数')
    await page.keyboard.press('F12')
    await expect(page.locator('[data-line-index="3"].highlight-flash')).toBeVisible()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(selected).toBe('数')
    await page.keyboard.press('Alt+ArrowRight')
    await expect(page.locator('.eyc-table-wrapper')).toBeFocused()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(selected).toBe('数')
    await page.keyboard.press('F2')
    await page.getByLabel('新名称').fill('次数')
    await expect(page.locator('.symbol-search')).toContainText('次数 = 次数 + 1')
    await page.getByText('应用修改',{exact:true}).click()
    await expect(row).toContainText('次数')
    await row.click()
    await page.keyboard.press('Control+z')
    await expect(row).not.toContainText('次数')
  } finally {
    await app.close()
    rmSync(dir,{force:true,recursive:true,maxRetries:5})
  }
})

test('Ctrl+单击跨程序集跳转，后退与前进切换到对应代码', async () => {
  const dir = mkdtempSync(join(tmpdir(),'ycide-cross-'))
  const project = join(dir,'示例.epp')
  writeFileSync(project,[
    'ProjectName=示例','OutputType=WindowsConsole','Platform=windows',
    'File=EYC|入口.eyc|1','File=EYC|工具.eyc|0'
  ].join('\n'))
  writeFileSync(join(dir,'入口.eyc'),[
    '.版本 2','.程序集 入口','.子程序 _启动子程序, 整数型','返回 (跨文件求和 (1))'
  ].join('\n'))
  writeFileSync(join(dir,'工具.eyc'),[
    '.版本 2','.程序集 工具','.子程序 占位',...Array(400).fill('调试输出 (1)'),
    '.子程序 跨文件求和, 整数型, 公开','.参数 数, 整数型','返回 (数 + 1)'
  ].join('\n'))
  const app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+join(dir,'profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page = await app.firstWindow()
    const call = page.locator('.eyc-code-line:visible').getByText('跨文件求和',{exact:true})
    const definition = page.locator('tr.eyc-data-row:visible').filter({hasText:'跨文件求和'})
    // 跳转高亮只持续 900 ms。点击前开始逐帧观察，避免等待跨文件重排后才读取瞬时状态。
    await expect(call).toBeVisible()
    await Promise.all([
      page.waitForFunction(() => {
        const row = document.querySelector('tr.eyc-data-row.highlight-flash[data-line-index="403"]')
        if (!row?.textContent.includes('跨文件求和')) return false
        const rect = row.getBoundingClientRect()
        return rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0
      }, undefined, {timeout:10000}),
      call.click({modifiers:['Control']}),
    ])
    await expect(definition).toBeInViewport()
    await expect(definition).toContainText('整数型')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(call).toBeVisible()
    await page.keyboard.press('Alt+ArrowRight')
    await expect(definition).toBeInViewport()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(call).toBeVisible()
  } finally {
    await app.close()
    rmSync(dir,{force:true,recursive:true,maxRetries:5})
  }
})

test('F2 程序集变量支持预览、取消、冲突拦截和一次撤销，保留同名局部变量',async ({},info)=>{
  const project=info.outputPath('改名.epp')
  const file=info.outputPath('主.eyc')
  const original=['.版本 2','.程序集 主','.程序集变量 数量, 整数型','.子程序 甲','数量 = 数量 + 1',
    '.子程序 乙','.局部变量 数量, 整数型','数量 = 3','.子程序 丙','.参数 增量, 整数型','数量 = 增量'].join('\n')
  writeFileSync(file,original)
  writeFileSync(project,'ProjectName=改名\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|主.eyc|1\n')
  const app=await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page=await app.firstWindow()
    const row=i=>page.locator('[data-line-index="'+i+'"] .eyc-code-line').first()
    const open=async()=>{
      await row(4).click()
      await expect(row(4).locator('input')).toBeFocused()
      await page.keyboard.press('Home')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('F2')
      await expect(page.getByLabel('新名称')).toBeVisible()
    }
    await open()
    const field=page.getByLabel('新名称')
    const apply=page.getByText('应用修改',{exact:true})
    await field.fill('增量')
    await expect(apply).toBeDisabled()
    await expect(page.locator('.symbol-search')).toContainText('遮蔽')
    await field.fill('调试输出')
    await expect(apply).toBeDisabled()
    await field.fill('总数量')
    await expect(page.locator('.symbol-search')).toContainText('总数量 = 总数量 + 1')
    await field.press('Escape')
    await expect(page.locator('.editor-tab.active .editor-tab-modified')).toHaveCount(0)
    await expect(row(4)).not.toContainText('总数量')
    await open()
    await field.fill('总数量')
    await apply.click()
    await expect(row(4)).toContainText('总数量')
    await expect(row(10)).toContainText('总数量')
    await expect(row(7)).not.toContainText('总数量')
    await page.locator('.eyc-table-wrapper').focus()
    await page.keyboard.press('Control+z')
    await expect(row(4)).not.toContainText('总数量')
    await expect(row(10)).not.toContainText('总数量')
    await expect(page.locator('.editor-tab.active .editor-tab-modified')).toHaveCount(0)
    expect(require('node:fs').readFileSync(file,'utf8')).toBe(original)
  } finally {
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close()
  }
})

test('Ctrl+单击菜单名、类名和类方法跳到对应声明', async ({},info) => {
  const project=info.outputPath('导航.epp')
  writeFileSync(project,[
    'ProjectName=导航','OutputType=WindowsConsole','Platform=windows',
    'File=EYC|入口.eyc|1','File=EDT|类型.edt|0','File=ECC|菜单类.ecc|0'
  ].join('\n'))
  writeFileSync(info.outputPath('入口.eyc'),[
    '.版本 2','.程序集 入口','.子程序 测试','.局部变量 项, 菜单项','.局部变量 对象, 菜单类',
    '项.菜单名 = “文件”','对象.显示菜单 ()'
  ].join('\n'))
  writeFileSync(info.outputPath('类型.edt'),'.版本 2\n.数据类型 其他\n.成员 菜单名, 整数型\n.数据类型 菜单项\n.成员 菜单名, 文本型')
  writeFileSync(info.outputPath('菜单类.ecc'),'.版本 2\n.程序集 菜单类\n.子程序 显示菜单, , 公开')
  const app=await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page=await app.firstWindow()
    const code=page.locator('.eyc-code-line:visible')
    const rows=page.locator('tr.eyc-data-row:visible')
    async function jump(from,line,name) {
      await expect(from).toBeVisible()
      const position=await from.evaluate((el,name)=>{
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          const start=node.data.indexOf(name)
          if(start<0) continue
          const range=document.createRange()
          range.setStart(node,start)
          range.setEnd(node,start+name.length)
          const rect=range.getBoundingClientRect(),box=el.getBoundingClientRect()
          return {x:rect.left+rect.width/2-box.left,y:rect.top+rect.height/2-box.top}
        }
      },name)
      await from.click({position,modifiers:['Control'],timeout:10000})
      await expect(rows.filter({hasText:name}).and(page.locator('.highlight-flash[data-line-index="'+line+'"]'))).toBeVisible()
      await page.keyboard.press('Alt+ArrowLeft')
      await expect(from).toBeVisible()
    }
    await jump(code.filter({hasText:'菜单名'}),4,'菜单名')
    await jump(rows.locator('td[data-field="1"]').filter({hasText:'菜单类'}),1,'菜单类')
    await jump(code.filter({hasText:'显示菜单'}),2,'显示菜单')
  } finally {
    await app.close()
  }
})

test('Ctrl+单击大数据类型成员与DLL命令会滚动到可视声明行', async ({},info)=>{
  const project=info.outputPath('大表导航.epp')
  writeFileSync(project,[
    'ProjectName=大表导航','OutputType=WindowsConsole','Platform=windows',
    'File=EYC|入口.eyc|1','File=EDT|类型.edt|0','File=ELL|外部.ell|0'
  ].join('\n'))
  const edtLines=[]
  for(let i=0;i<24;i++){
    edtLines.push('.数据类型 类型'+i)
    for(let j=0;j<4;j++) edtLines.push('.成员 成员'+i+'_'+j+', 整数型')
  }
  edtLines.push('.数据类型 其他','.成员 结构大小, 整数型','.数据类型 窗口类','.成员 结构大小, 整数型, , , 窗口类大小')
  for(let j=0;j<8;j++) edtLines.push('.成员 字段'+j+', 文本型')
  writeFileSync(info.outputPath('类型.edt'),edtLines.join('\n'))
  const ellLines=[]
  for(let i=0;i<35;i++){
    ellLines.push('.DLL命令 准备'+i+', 整数型, "user32.dll", "Prepare'+i+'W"')
    for(let j=0;j<4;j++) ellLines.push('.参数 参数'+i+'_'+j+', 整数型')
  }
  ellLines.push('.DLL命令 目标DLL, 整数型, "user32.dll", "TargetDLLW", , 目标命令')
  ellLines.push('.参数 甲, 整数型','.参数 乙, 整数型')
  writeFileSync(info.outputPath('外部.ell'),ellLines.join('\n'))
  writeFileSync(info.outputPath('入口.eyc'),[
    '.版本 2','.程序集 入口','.子程序 测试','.局部变量 窗口, 窗口类','.局部变量 结果, 整数型',
    '窗口.结构大小 ＝ 80','结果 ＝ 目标DLL (1, 2)'
  ].join('\n'))
  const app=await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile-big'),project],env:{...process.env,CI:'1'}})
  try{
    const page=await app.firstWindow()
    const code=page.locator('.eyc-code-line:visible')
    const press=async(line,name)=>{
      await expect(line).toBeVisible()
      const position=await line.evaluate((el,name)=>{
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          const start=node.data.indexOf(name)
          if(start<0) continue
          const range=document.createRange()
          range.setStart(node,start); range.setEnd(node,start+name.length)
          const rect=range.getBoundingClientRect(),box=el.getBoundingClientRect()
          return {x:rect.left+rect.width/2-box.left,y:rect.top+rect.height/2-box.top}
        }
      },name)
      await expect(line).toContainText(name)
      await line.click({position,modifiers:['Control'],timeout:10000})
    }
    const flash=page.locator('tr.highlight-flash, .highlight-flash')
    await press(code.filter({hasText:'结构大小 ＝ 80'}),'结构大小')
    const memberFlash=flash.filter({hasText:'结构大小'}).first()
    await expect(memberFlash).toBeVisible({timeout:10000})
    await expect(memberFlash).toContainText('窗口类大小')
    await expect(memberFlash).toBeInViewport()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(code.filter({hasText:'结构大小 ＝ 80'})).toBeVisible()
    await press(code.filter({hasText:'目标DLL (1, 2)'}),'目标DLL')
    const dllFlash=flash.filter({hasText:'目标DLL'}).first()
    await expect(dllFlash).toBeVisible({timeout:10000})
    await expect(dllFlash).toBeInViewport()
  } finally {
    await app.close()
  }
})
