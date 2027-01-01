const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('@playwright/test')
const { closeAppDiscardingChanges } = require('./helpers/close-app')

test('切换程序集标签后保持滚动位置', async ({}, info) => {
  const root = path.resolve(__dirname, '../..')
  const dir = info.outputPath('project')
  fs.mkdirSync(dir, { recursive: true })
  const mk = (name) => '.版本 2\n.程序集 ' + name + '\n.子程序 _启动子程序\n' + Array.from({ length: 300 }, (_, i) => '调试输出 (' + i + ')').join('\n') + '\n'
  fs.writeFileSync(path.join(dir, '窗口程序集_启动窗口.eyc'), mk('窗口程序集_启动窗口'))
  fs.writeFileSync(path.join(dir, '程序集1.eyc'), mk('程序集1'))
  fs.writeFileSync(path.join(dir, 'p.epp'), ['# YiCode Project File', 'Version=1', 'ProjectName=滚动', 'OutputType=WindowsConsole', 'Platform=windows', '', 'File=EYC|窗口程序集_启动窗口.eyc|1', 'File=EYC|程序集1.eyc|0', ''].join('\n'))
  const app = await electron.launch({ args: [root, '--user-data-dir=' + info.outputPath('profile'), path.join(dir, 'p.epp')], cwd: root, env: { ...process.env, CI: '1' } })
  try {
    const win = await app.firstWindow()
    await expect(win.locator('#sidebar-panel-project .tree-item').first()).toContainText('滚动')
    const eycItems = win.locator('#sidebar-panel-project .tree-item:has([data-file-icon="eyc"])')
    await eycItems.nth(0).dblclick()
    await expect(win.locator('.eyc-table-wrapper:visible').first()).toBeVisible()
    await eycItems.nth(1).dblclick()
    await expect(win.locator('.editor-tab-label').filter({ hasText: '程序集1' }).first()).toBeVisible()
    await win.locator('.editor-tab-label').filter({ hasText: '窗口程序集_启动窗口' }).first().click()
    const wrapper = win.locator('.eyc-table-wrapper:visible').first()
    await wrapper.evaluate(el => { el.scrollTop = el.scrollHeight })
    await win.waitForTimeout(200)
    const ratio = () => wrapper.evaluate(el => el.scrollTop / Math.max(el.scrollHeight - el.clientHeight, 1))
    await expect.poll(ratio).toBeGreaterThan(0.98)
    await win.locator('.editor-tab-label').filter({ hasText: '程序集1' }).first().click()
    await expect(win.locator('.eyc-table-wrapper:visible').first()).toBeVisible()
    await win.locator('.editor-tab-label').filter({ hasText: '窗口程序集_启动窗口' }).first().click()
    await expect(win.locator('.eyc-table-wrapper:visible').first()).toBeVisible()
    await expect.poll(ratio).toBeGreaterThan(0.98)
  } finally {
    await closeAppDiscardingChanges(app)
  }
})

test('长文件切换标签保留中段和横向位置，跨文件跳转优先到达定义',async ({},info)=>{
  const root=path.resolve(__dirname,'../..')
  const dir=info.outputPath('large-project')
  fs.mkdirSync(dir,{recursive:true})
  const project=path.join(dir,'项目.epp')
  fs.writeFileSync(project,['ProjectName=定位','OutputType=WindowsConsole','Platform=windows',
    'File=EYC|入口.eyc|1','File=EYC|工具.eyc|0'].join('\n'))
  fs.writeFileSync(path.join(dir,'入口.eyc'),['.版本 2','.程序集 入口','.子程序 _启动子程序, 整数型',
    '调试输出 (直达顶部 (1))','返回 (直达底部 (1))'].join('\n'))
  const body=['.版本 2','.程序集 工具','.子程序 直达顶部, 整数型, 公开','.参数 甲, 整数型','返回 (甲 + 1)']
  for(let group=0;group<50;group++){
    body.push('.子程序 第'+group+'段, , 公开')
    for(let i=0;i<38;i++){
      const suffix=i===7?'横向滚动'.repeat(75):''
      body.push('调试输出 (“第'+group+'段第'+i+'行'+suffix+'”)')
    }
  }
  body.push('.子程序 直达底部, 整数型, 公开','.参数 乙, 整数型','返回 (乙 + 1)')
  fs.writeFileSync(path.join(dir,'工具.eyc'),body.join('\n'))
  const app=await electron.launch({args:[root,'--user-data-dir='+info.outputPath('profile'),project],cwd:root,env:{...process.env,CI:'1'}})
  try{
    const page=await app.firstWindow()
    await page.setViewportSize({width:1480,height:900})
    const wrapper=page.locator('.eyc-table-wrapper:visible').first()
    const tab=name=>page.locator('.editor-tab-label').filter({hasText:name}).first()
    const anchor=()=>wrapper.evaluate(el=>{
      const bounds=el.getBoundingClientRect()
      for(const row of el.querySelectorAll('[data-line-index]')){
        const r=row.getBoundingClientRect()
        if(r.bottom>bounds.top+1 && r.top<bounds.bottom)
          return [row.dataset.lineIndex,Math.round(r.top-bounds.top),Math.round(el.scrollLeft)]
      }
      return null
    })
    const call=name=>page.locator('.eyc-code-line:visible').getByText(name,{exact:true})
    await expect(call('直达顶部')).toBeVisible()
    await page.locator('#sidebar-panel-project .tree-item:has([data-file-icon="eyc"])').filter({hasText:'工具'}).first().dblclick()
    await expect(tab('工具')).toBeVisible()
    await expect.poll(()=>wrapper.evaluate(el=>el.scrollHeight)).toBeGreaterThan(20000)
    await wrapper.evaluate(el=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*0.52})
    await expect.poll(async()=>Number((await anchor())?.[0])).toBeGreaterThan(500)
    await wrapper.evaluate(el=>{el.scrollLeft=192})
    await expect.poll(async()=>(await anchor())?.[2]).toBe(192)
    await page.waitForTimeout(350)
    const saved=await anchor()
    await tab('入口').click()
    await expect(call('直达顶部')).toBeInViewport()
    await tab('工具').click()
    await expect.poll(anchor).toEqual(saved)
    await wrapper.hover()
    await page.mouse.wheel(-500,100000)
    await expect.poll(async()=>Number((await anchor())?.[0])).toBeGreaterThan(1850)
    for(const name of ['直达顶部','直达底部']){
      await tab('入口').click()
      await call(name).click({modifiers:['Control']})
      const definition=page.locator('tr.eyc-data-row').filter({hasText:name}).first()
      await expect(definition).toBeInViewport({timeout:3000})
      // 导航还有延后居中的任务，确认它和恢复逻辑不会把定义拉出视口。
      await page.waitForTimeout(350)
      await expect(definition).toBeInViewport({timeout:1000})
    }
  }finally{await closeAppDiscardingChanges(app)}
})
