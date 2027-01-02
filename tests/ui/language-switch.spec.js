const {test, expect, _electron} = require('@playwright/test')
const fs = require('node:fs')

test('程序集切换语言版本后可连续编辑、补全和搜索内置命令',async ({},info)=>{
  const project = info.outputPath('测试.epp')
  fs.writeFileSync(project,'ProjectName=测试\nOutputType=WindowsApp\nPlatform=windows\nFile=EYC|窗口程序集.eyc|1\n')
  fs.writeFileSync(info.outputPath('窗口程序集.eyc'),'.版本 2\n.程序集 窗口程序集\n.子程序 _按钮1_被单击\n\n')
  const app = await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(6000)
    const tab = page.locator('.editor-tab').filter({hasText:'窗口程序集'}).first()
    const row = page.locator('[data-line-index="3"] .eyc-code-line').first()
    const input = row.locator('input')
    await expect(row).toBeVisible()
    let accept = true
    page.on('dialog',d=>accept?d.accept():d.dismiss())
    const change = async version=>{
      await tab.click({button:'right'})
      await page.getByText('切换到语言版本 '+version,{exact:true}).click()
      await expect(tab).toContainText('V'+(accept?version:5-version),{timeout:3000})
      await expect(input).toBeFocused({timeout:1200})
    }
    const type = async (version,click=true)=>{
      if(click) await row.click()
      await expect(input).toBeFocused({timeout:1200})
      await page.keyboard.press('Home')
      await page.keyboard.press('Shift+End')
      await page.keyboard.insertText('取')
      await page.keyboard.insertText('高')
      await expect(input).toHaveValue('取高',{timeout:1200})
      await expect(page.locator('.eyc-ac-name').filter({hasText:'取高精度'})).toHaveCount(version===3?2:0,{timeout:2000})
      await page.keyboard.press('Escape')
    }
    await type(2)
    await page.getByTitle('支持库',{exact:true}).first().click()
    const panel = page.locator('#sidebar-panel-library')
    const search = panel.getByRole('searchbox',{name:'搜索支持库命令'})
    await search.fill('取高精度')
    await expect(panel.locator('[aria-label^="命令 取高精度"]')).toHaveCount(2)
    for(let i=0;i<6;i++){
      const version = i%2?2:3
      await row.click()
      await page.keyboard.press('Home')
      await page.keyboard.press('Shift+ArrowRight')
      await change(version)
      await expect.poll(()=>input.evaluate(el=>[el.selectionStart,el.selectionEnd])).toEqual([0,1])
      await type(version,false)
      await row.click()
      accept=false
      await change(5-version)
      accept=true
      await type(version,false)
      if(version===3){
        await page.keyboard.press('End')
        await page.keyboard.insertText('精度')
        await page.locator('.eyc-ac-name').filter({hasText:'取高精度时间戳'}).first().click({timeout:1500})
        await expect(input).toBeFocused({timeout:1500})
        await expect(input).toHaveValue(/取高精度时间戳/)
      }
      await search.click()
      await type(version)
    }
  } finally {
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close()
  }
})
