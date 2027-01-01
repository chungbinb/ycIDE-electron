import test from 'node:test'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'

async function openWebDemo(t) {
  const server = await preview({configFile:false,root:resolve('out/web'),build:{outDir:resolve('out/web')},
    preview:{host:'127.0.0.1',port:0},logLevel:'error'})
  t.after(()=>server.close())
  const browser = await chromium.launch(!existsSync(chromium.executablePath()) && process.platform==='win32' ? {channel:'msedge'} : {})
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:1450,height:920}})
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',msg=>{if (msg.type()==='error') console.error(msg.text().slice(0,260))})
  await page.goto(server.resolvedUrls.local[0])
  t.after(() => expect(errors).toEqual([]))
  return page
}

test('网页版用示例工程检查分屏、事件改名与删除、重载后的虚拟文件',async t=>{
  const page = await openWebDemo(t)
  const modes = page.getByRole('group',{name:'窗口视图'})
  const split = modes.getByRole('button',{name:'分屏'})
  const control = name=>page.locator('.vd-control[aria-label="'+name+'"]')
  await split.click().catch(async e=>{
    await page.screenshot({path:'test-results/forms-web/failure.png'})
    console.error(await page.locator('body').innerText().then(t=>t.slice(0,340)))
    throw e
  })
  const editor = page.locator('.form-source .monaco-editor').first()
  await expect(editor).toContainText('ycIDE 在线体验')
  const file = 'C:\\ycIDE\\示例项目\\_启动窗口.efw'
  const read = name=>page.evaluate(path=>window.api.project.readFile(path),name)
  const original = await read(file)
  const changed = original.replace('"按钮1"','"问候按钮"').replace('ycIDE 在线体验','窗口示例')
  await editor.click({position:{x:112,y:48}})
  await page.keyboard.press('Control+a')
  await expect(editor.locator('.selected-text').first()).toBeVisible()
  await page.evaluate(text=>{
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain',text)
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}))
  },changed)
  await page.getByText('预览重命名',{exact:true}).click()
  const dialog = page.getByRole('dialog',{name:'工程重命名'})
  await expect(dialog).toContainText('_问候按钮_被单击')
  await dialog.getByText('应用修改').click()
  await expect(control('问候按钮')).toBeVisible()
  await expect(page.locator('.vd-form-titlebar-text')).toHaveText('窗口示例')
  await control('问候按钮').click()
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(()=>read(file)).toBe(changed)
  await expect.poll(()=>read(file.replace('.efw','.eyc'))).toContain('_问候按钮_被单击')
  await page.reload()
  await expect(control('问候按钮')).toBeVisible()
  await control('问候按钮').click()
  await page.keyboard.press('Delete')
  const confirm = page.getByRole('dialog',{name:'删除组件'})
  await expect(confirm).toContainText('_问候按钮_被单击')
  await confirm.getByText('取消').click()
  await expect(control('问候按钮')).toBeVisible()
  await split.click()
  await page.setViewportSize({width:940,height:920})
  await expect(page.getByRole('separator',{name:'调整分屏比例'})).toHaveAttribute('aria-orientation','horizontal')
  await expect(page.locator('.vd-form-canvas')).toBeVisible()
  await expect(editor).toBeVisible()
})

test('网页端不启用本机 Git，关闭自动恢复后可手动打开已保存的示例', async t=>{
  const page = await openWebDemo(t)
  const modes = page.getByRole('group',{name:'窗口视图'})
  await expect(modes).toBeVisible()
  const status = await page.evaluate(async () => {
    const { plugins, manifests } = await window.api.plugins.getState()
    return {
      git: typeof window.api.git,
      listed: [...plugins, ...manifests].some(item => item.id === 'ycide.git'),
    }
  })
  expect(status).toEqual({git:'undefined',listed:false})
  await expect(page.getByRole('button',{name:'源代码管理'})).toHaveCount(0)
  await page.getByRole('menuitem',{name:'查看(V)',exact:true}).click()
  await expect(page.getByRole('menuitem',{name:/源代码管理/})).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+g')
  await expect(page.locator('.git-panel')).toHaveCount(0)
  await expect(modes).toBeVisible()

  await page.evaluate(() => window.api.settings.save({restoreLastProject:false}))
  await page.reload()
  const recent = page.getByRole('region',{name:'最近打开的项目'})
  await expect(recent).toBeVisible()
  expect(await page.evaluate(async () => (await window.api.settings.get()).restoreLastProject)).toBe(false)
  await expect(modes).toHaveCount(0)
  await recent.getByRole('button',{name:/示例项目/}).click()
  await expect(modes).toBeVisible()
})
