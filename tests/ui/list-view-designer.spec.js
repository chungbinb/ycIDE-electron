const {test, expect, _electron} = require('@playwright/test')
const {mkdtempSync,writeFileSync,readFileSync} = require('node:fs')
const {rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')

test('超级列表框按列打开报表，编辑后可撤销、保存和重开',async ({}, info) => {
  const dir = mkdtempSync(join(tmpdir(),'ycide-list-view-'))
  const profile = join(dir,'profile')
  const file = join(dir,'_启动窗口.efw')
  const project = join(dir,'采购.epp')
  const columns = [
    {title:'编号',width:80,align:0,image:-1,right:false},
    {title:'名称',width:135,align:1,image:-1,right:false},
    {title:'数量',width:75,align:2,image:-1,right:false},
  ]
  const form = {name:'_启动窗口',title:'采购明细',width:470,height:328,sourceFile:'采购.eyc',controls:[
    {id:'old',name:'导入清单',type:'超级列表框',libraryId:'iext',left:16,top:12,width:415,height:116,
      properties:{列:columns,显示表格线:true,是否有检查框:true}},
    {id:'new',name:'采购清单',type:'ListView',libraryId:'iext',left:16,top:144,width:415,height:112,
      properties:{类型:3,报表列:JSON.stringify(columns.slice(0,1)),显示表格线:true}},
  ]}
  writeFileSync(file,JSON.stringify(form,null,2))
  writeFileSync(project,['ProjectName=采购','OutputType=WindowsApp','Platform=windows',
    'File=EFW|_启动窗口.efw|1','File=EYC|采购.eyc|0'].join('\n'))
  writeFileSync(join(dir,'采购.eyc'),'.版本 2\n.支持库 iext\n.程序集 窗口程序集1\n')
  const launch = (...files) => _electron.launch({args:[process.cwd(),'--user-data-dir='+profile,...files],env:{...process.env,CI:'1'}})
  let app
  try {
    app = await launch()
    const initial = await app.firstWindow()
    await initial.locator('.titlebar').waitFor()
    expect((await initial.evaluate(()=>window.api.library.load('iext'))).success).toBe(true)
    await app.close()
    app = await launch(project)
    const page = await app.firstWindow()
    await page.setViewportSize({width:1580,height:990})
    const control = name => page.locator('.vd-control[aria-label="'+name+'"]')
    const imported = control('导入清单')
    const list = control('采购清单')
    const headers = list.locator('.vd-preview-listview-header > span')
    await expect(imported.locator('.vd-preview-listview')).toHaveAttribute('data-view','report')
    await expect(imported.locator('.vd-preview-listview-check')).toHaveCount(3)
    const geometry = await imported.evaluate(element => {
      const boxes = selector => Array.from(element.querySelectorAll(selector), e => [e.getBoundingClientRect().x,e.getBoundingClientRect().width,getComputedStyle(e).textAlign])
      return [boxes('.vd-preview-listview-header > span'),boxes('.vd-preview-listview-item:first-child .vd-preview-listview-cell')]
    })
    expect(geometry[1]).toEqual(geometry[0])
    expect(geometry[0].map(g=>g[2])).toEqual(['left','center','right'])
    await imported.click()
    await expect(page.getByLabel('编辑类型',{exact:true})).toHaveValue('3')
    await expect(headers).toHaveText(['编号'])
    await list.click()
    const edit = page.getByRole('button',{name:'编辑报表列'})
    const dialog = page.getByRole('dialog',{name:'报表列'})
    const add = dialog.getByRole('button',{name:/添加列/})
    await edit.click()
    await add.click()
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(headers).toHaveText(['编号'])
    await edit.click()
    await add.click()
    await dialog.getByLabel('第2列标题').fill('商品名称')
    await dialog.getByLabel('第2列宽度').fill('140')
    await dialog.getByLabel('第2列对齐').selectOption('1')
    await add.click()
    await dialog.getByLabel('第3列标题').fill('库存')
    await dialog.getByLabel('第3列宽度').fill('86')
    await dialog.getByLabel('第3列对齐').selectOption('2')
    await dialog.getByLabel('上移第3列').click()
    await expect(dialog.getByLabel('第2列标题')).toHaveValue('库存')
    await dialog.getByLabel('下移第2列').click()
    await add.click()
    await dialog.getByLabel('删除第4列').click()
    await dialog.screenshot({path:info.outputPath('报表列编辑.png')})
    await dialog.getByRole('button',{name:'确定'}).click()
    await expect(headers).toHaveText(['编号','商品名称','库存'])
    await page.keyboard.press('Control+z')
    await expect(headers).toHaveText(['编号'])
    await page.keyboard.press('Control+y')
    await expect(headers).toHaveText(['编号','商品名称','库存'])
    await page.keyboard.press('Control+s')
    const saved = () => JSON.parse(readFileSync(file,'utf8')).controls[1].properties
    await expect.poll(()=>saved().列?.length).toBe(3)
    expect(saved().报表列).toBeUndefined()
    expect(saved().列[2]).toMatchObject({title:'库存',align:2,width:86,image:-1,right:false})
    await page.locator('.vd-form-canvas').first().screenshot({path:info.outputPath('报表预览.png')})
    await app.close()
    app = await launch(project)
    const reopened = await app.firstWindow()
    await expect(reopened.locator('.vd-control[aria-label="采购清单"] .vd-preview-listview-header > span')).toHaveText(['编号','商品名称','库存'])
  } finally {
    await app?.close().catch(()=>{})
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150})
  }
})
