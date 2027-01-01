const {test, expect, _electron}=require('@playwright/test')
const fs=require('node:fs')

async function run(info,body,designer=false) {
  const files={
    '入口.eyc':['.版本 2','.程序集 入口','.子程序 启动','求和 (1)','主窗.按钮1.标题 ＝ “按钮1”','_按钮1_被单击 ()',"调试输出 (“求和”) ' 按钮1"].join('\n'),
    '工具.eyc':['.版本 2','.程序集 工具','.子程序 求和, 整数型, 公开','.参数 值, 整数型','返回 (值)'].join('\n'),
    '界面.eyc':['.版本 2','.程序集 界面','.子程序 _按钮1_被单击','按钮1.标题 ＝ “按钮1”','求和 (3)','.子程序 _按钮1_辅助','返回 ()'].join('\n'),
    '主窗.efw':JSON.stringify({name:'主窗',sourceFile:'界面.eyc',formWidth:400,formHeight:260,controls:[
      {id:'c1',name:'按钮1',type:'按钮',left:15,top:20,width:90,height:30,properties:{标题:'按钮1'}}]})
  }
  const epp=info.outputPath('改名.epp')
  const order=Object.keys(files)
  if(designer) order.reverse()
  for(const file of order) fs.writeFileSync(info.outputPath(file),files[file])
  fs.writeFileSync(epp,['ProjectName=改名','OutputType=WindowsApp','Platform=windows',...order.map((f,i)=>
    'File='+(f.endsWith('efw')?'EFW':'EYC')+'|'+f+'|'+(i?0:1))].join('\n'))
  const app=await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),epp],env:{...process.env,CI:'1'}})
  try {
    const page=await app.firstWindow()
    await page.locator('.editor-tab').first().waitFor()
    await app.evaluate(({clipboard,dialog})=>{
      clipboard.writeText=url=>{global.url=url}
      clipboard.readText=()=>global.url
      clipboard.clear=()=>{global.url=''}
      dialog.showMessageBox=async()=>({response:1})
    })
    await page.evaluate(()=>window.api.plugins.setEnabled('ycide.mcp',true))
    await page.evaluate(()=>window.api.plugins.copyMcpUrl())
    const url=await app.evaluate(()=>global.url)
    async function call(name,args){
      const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
      const {result}=await r.json()
      if(result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    const read=path=>call('read_source',{path})
    const dialog=page.getByRole('dialog',{name:'工程重命名'})
    async function open(line,name,next){
      if (line!==null) {
        const row=page.locator('[data-line-index="'+line+'"] .eyc-code-line').first()
        await row.click()
        await expect(row.locator('input')).toBeFocused()
        await row.locator('input').evaluate((i,s)=>i.setSelectionRange(i.value.indexOf(s),i.value.indexOf(s)+s.length),name)
      } else await page.locator('.vd-control').first().click()
      await page.keyboard.press('F2')
      await dialog.getByLabel('新名称').fill(next)
      await expect(dialog.getByRole('status')).not.toContainText('正在检查')
    }
    await body({page,open,dialog,call,read,files,apply:dialog.getByText('应用修改'),dirty:page.locator('.editor-tab-modified')})
    for (const f of order) expect(fs.readFileSync(info.outputPath(f),'utf8')).toBe(files[f])
  }finally{
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close()
  }
}

test('重命名初始紧凑，输入后按预览内容展开',async({},info)=>{
  await run(info,async({open,dialog,apply})=>{
    await open(3,'求和','')
    const initial=await dialog.boundingBox()
    expect(initial.width).toBeLessThanOrEqual(440)
    expect(initial.height).toBeLessThan(190)
    await expect(apply).toBeDisabled()
    await dialog.getByLabel('新名称').fill('计算总数')
    await expect(dialog).toContainText('3 个文件')
    const expanded=await dialog.boundingBox()
    expect(expanded.width).toBe(initial.width)
    expect(expanded.height).toBeGreaterThan(initial.height)
    expect(expanded.height).toBeLessThanOrEqual(560)
    await dialog.getByLabel('新名称').press('Escape')
    await expect(dialog).toHaveCount(0)
  })
})

test('跨文件子程序改名保留已有修改，撤销与重做各一步',async({},info)=>{
  await run(info,async({page,open,dialog,call,read,apply,dirty})=>{
    await call('edit_source',{path:'入口.eyc',oldText:'求和 (1)',newText:'求和 (2)'})
    await open(3,'求和','计算总数')
    await expect(dialog).toContainText('3 个文件')
    await apply.click()
    await expect(dialog).toHaveCount(0)
    await expect(dirty).toHaveCount(3)
    expect(await read('入口.eyc')).toContain('计算总数 (2)')
    expect(await read('工具.eyc')).toContain('.子程序 计算总数')
    expect(await read('界面.eyc')).toContain('计算总数 (3)')
    expect(await read('入口.eyc')).toContain('“求和”')
    await page.keyboard.press('Control+z')
    await expect(dirty).toHaveCount(1)
    expect(await read('入口.eyc')).toContain('求和 (2)')
    expect(await read('工具.eyc')).toContain('.子程序 求和')
    expect(await read('界面.eyc')).toContain('求和 (3)')
    await page.keyboard.press('Control+y')
    await expect(dirty).toHaveCount(3)
    expect(await read('工具.eyc')).toContain('.子程序 计算总数')
  })
})

for(const designer of [false,true])test((designer?'设计器':'源码')+'改名联动事件、引用与窗口，保留同前缀子程序',async({},info)=>{
  await run(info,async({page,open,dialog,read,apply,dirty})=>{
    await open(designer?null:4,'按钮1','登录按钮')
    await expect(dialog).toContainText('3 个文件')
    await apply.click()
    await expect(dialog).toHaveCount(0)
    await expect(dirty).toHaveCount(3)
    expect(JSON.parse(await read('主窗.efw')).controls[0].name).toBe('登录按钮')
    expect(await read('入口.eyc')).toContain('主窗.登录按钮.标题')
    expect(await read('入口.eyc')).toContain('_登录按钮_被单击 ()')
    expect(await read('界面.eyc')).toContain('.子程序 _登录按钮_被单击')
    expect(await read('界面.eyc')).toContain('登录按钮.标题 ＝ “按钮1”')
    expect(await read('界面.eyc')).toContain('_按钮1_辅助')
    await page.keyboard.press('Control+z')
    await expect(dirty).toHaveCount(0)
    expect(JSON.parse(await read('主窗.efw')).controls[0].name).toBe('按钮1')
    expect(await read('入口.eyc')).toContain('主窗.按钮1.标题')
    expect(await read('界面.eyc')).toContain('.子程序 _按钮1_被单击')
  },designer)
})

test('取消和磁盘版本冲突不产生部分修改',async({},info)=>{
  await run(info,async({open,dialog,read,apply,dirty,files})=>{
    await open(3,'求和','启动')
    await expect(dialog).toContainText('冲突')
    await expect(apply).toBeDisabled()
    await dialog.getByText('取消').click()
    await expect(dirty).toHaveCount(0)
    await open(3,'求和','新求和')
    await expect(apply).toBeEnabled()
    const path=info.outputPath('工具.eyc')
    fs.appendFileSync(path,"\n' 外部修改")
    await apply.click()
    await expect(dialog).toContainText('已变化')
    await expect(dirty).toHaveCount(0)
    expect(await read('入口.eyc')).toContain('求和 (1)')
    expect(await read('界面.eyc')).toContain('求和 (3)')
    expect(fs.readFileSync(path,'utf8')).toContain('外部修改')
    fs.writeFileSync(path,files['工具.eyc'])
  })
})

test('只读调用文件阻止整批应用',async({},info)=>{
  await run(info,async({open,dialog,apply,dirty})=>{
    const path=info.outputPath('界面.eyc')
    fs.chmodSync(path,0o444)
    try {
      await open(3,'求和','累计')
      await expect(dialog).toContainText('只读文件')
      await expect(apply).toBeDisabled()
      await expect(dirty).toHaveCount(0)
    } finally {fs.chmodSync(path,0o666)}
  })
})

test('属性面板修改控件名也必须通过预览，取消保持原名',async({},info)=>{
  await run(info,async({page,dialog,dirty})=>{
    await page.locator('.vd-control').first().click()
    await page.locator('.prop-value-text[aria-label*="控件名称"]:visible').first().click({timeout:3500})
    const field=page.locator('input.prop-edit-input[aria-label*="控件名称"]')
    await field.fill('登录按钮')
    await field.press('Enter')
    await expect(dialog).toContainText('_登录按钮_被单击')
    await dialog.getByText('取消').click()
    await expect(page.locator('.vd-control[aria-label^="按钮1"]')).toBeVisible()
    await expect(dirty).toHaveCount(0)
  },true)
})

test('普通程序集声明 F2 修改标签与声明，一次撤销恢复原名',async({},info)=>{
  await run(info,async({page,dialog,read,apply,dirty})=>{
    await page.locator('tr.eyc-data-row td').filter({hasText:'入口'}).first().click()
    const input=page.locator('.eyc-cell-input')
    await expect(input).toBeFocused()
    await input.press('F2')
    await dialog.getByLabel('新名称').fill('主逻辑')
    await expect(dialog).toContainText('1 个文件')
    await apply.click()
    await expect(page.locator('.editor-tab.active .editor-tab-label')).toHaveText('主逻辑')
    expect(await read('入口.eyc')).toContain('.程序集 主逻辑')
    await page.keyboard.press('Control+z')
    await expect(dirty).toHaveCount(0)
    await expect(page.locator('.editor-tab.active .editor-tab-label')).toHaveText('入口')
  })
})

test('预览期间其他标签收到编辑，保留新内容并拒绝过期事务',async({},info)=>{
  await run(info,async({open,dialog,read,apply,call,dirty})=>{
    await open(3,'求和','改名测试')
    await expect(apply).toBeEnabled()
    await call('edit_source',{path:'工具.eyc',oldText:'返回 (值)',newText:'返回 (42)'})
    await apply.click()
    await expect(dialog).toContainText('编辑状态已变化')
    await expect(dirty).toHaveCount(1)
    expect(await read('入口.eyc')).toContain('求和 (1)')
    expect(await read('工具.eyc')).toContain('返回 (42)')
    expect(await read('界面.eyc')).toContain('求和 (3)')
  })
})
