const {test,expect,_electron}=require('@playwright/test')
const fs=require('node:fs')
async function run(info,designer,body){
  const path=info.outputPath('测试.epp')
  fs.writeFileSync(path,'ProjectName=测试\nOutputType=WindowsApp\nPlatform=windows\n'+(designer?'File=EFW|主窗.efw|1\n':'')+'File=EYC|界面.eyc|'+Number(!designer)+'\n')
  fs.writeFileSync(info.outputPath('界面.eyc'),'.版本 2\n.程序集 界面\n.子程序 示例\n调试输出 (0)')
  fs.writeFileSync(info.outputPath('主窗.efw'),JSON.stringify({name:'主窗',sourceFile:'界面.eyc',formWidth:400,formHeight:260,controls:[
    {id:'c1',name:'按钮1',type:'按钮',left:15,top:20,width:90,height:30,properties:{标题:'按钮1'}}]}))
  const app=await _electron.launch({args:[process.cwd(),'--user-data-dir='+info.outputPath('profile'),path],env:{...process.env,CI:'1'}})
  try{
    const page=await app.firstWindow()
    page.setDefaultTimeout(6000)
    await page.locator('.editor-tab').first().waitFor()
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
    await body(page,page.locator('.library-public'),app)
  } finally {await app.close()}
}
async function open(page){
  await page.getByTitle('支持库',{exact:true}).first().click()
  await page.getByText('支持库查看器',{exact:true}).first().click()
}
test('按钮类型、分离停靠与树定位',async({},info)=>run(info,true,async(page,view,app)=>{
  const control=page.locator('.vd-control').first()
  await control.click()
  await control.click({button:'right'})
  await page.getByText('查看数据类型定义').first().click()
  await page.getByText('在支持库中查看').click()
  await expect(view.getByRole('searchbox')).toHaveValue('按钮')
  const wait=app.waitForEvent('window')
  await view.getByText('独立窗口').click()
  const child=await wait
  await expect(child.locator('article')).toContainText('被单击')
  await child.getByText('停靠到主窗口').click()
  await expect(view.getByRole('searchbox')).toHaveValue('按钮')
  await view.getByText('定位支持库树').first().click()
  await expect(page.locator('[data-interface-key][aria-label^="窗口组件 按钮，"]').first()).toBeFocused()
}))
test('全拼查询、源码证据、恢复和 AI 草稿',async({},info)=>run(info,false,async(page,view)=>{
  await open(page)
  await expect(view.locator('article h2')).toContainText('核心支持库')
  await view.getByRole('searchbox').fill('quwenbenzhongjian')
  await view.getByRole('button',{name:'取文本中间',exact:true}).first().click()
  await expect(view.getByText('实测通过',{exact:true})).toHaveCount(6)
  await expect(view.getByLabel('本库样例验证')).toContainText('x86 / x64 · 自研普通、自研静态')
  await expect(view.getByLabel('本库文档覆盖率')).toContainText(/命令摘要 \d+\/829 · 参数说明 \d+\/\d+/)
  await expect(view.getByText(/发布验证.*compiler-matrix/)).toContainText('mid=cdefg')
  await view.getByText('查看源码',{exact:false}).first().click()
  await expect(view.getByLabel('只读实现源码')).toContainText('krnln_mid')
  await page.reload()
  await expect(view.getByRole('searchbox')).toHaveValue('quwenbenzhongjian')
  await expect(view.locator('article .mp-name')).toHaveText('取文本中间')
  await view.getByText('请 AI 解释').click()
  await expect(page.locator('.ai-textarea-composer')).toHaveValue(/取文本中间/)
}))

test('管理和查看器互相定位',async({},info)=>run(info,false,async(page,view)=>{
  await open(page)
  await view.getByText('管理此库').first().click()
  const detail=page.getByLabel('支持库详情',{exact:true})
  await expect(detail).toContainText('核心支持库')
  await detail.getByText('查看接口').click()
  await expect(view.getByLabel('选择支持库')).toHaveValue('krnln')
}))
test('未加载库确认后才加载并替换光标选区',async({},info)=>run(info,false,async(page,view)=>{
  const [id,name]=await page.evaluate(async()=>{
    const lib=window.api.library
    const list=await lib.getList()
    for(const item of list.filter(l=>!l.isCore && l.name!=='krnln').sort((a,b)=>Number(a.loaded)-Number(b.loaded))){
      const info=await lib.getInfo(item.name)
      const c=info?.commands.find(c=>!c.ownerTypeName&&!c.isHidden&&!c.interfaceOnly&&(!c.supportedPlatforms?.length||c.supportedPlatforms.includes('windows')))
      if(c && (!item.loaded || (await lib.unload(item.name)).success))return [item.name,c.name]
    }
    throw Error('缺少可选支持库')
  })
  await page.getByTitle('支持库',{exact:true}).first().click()
  const row=page.locator('[data-line-index="3"]').first()
  await row.dblclick()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.getByText('支持库查看器',{exact:true}).first().click()
  await view.getByLabel('选择支持库').selectOption(id)
  await expect(view.getByLabel('选择支持库')).toHaveValue(id)
  await expect(view.locator('article .mp-name').first()).toBeVisible()
  await view.getByRole('searchbox').fill(name)
  await view.getByRole('button',{name,exact:true}).first().click()
  await expect(view.getByText('未验证',{exact:true})).toHaveCount(6)
  await view.getByText('插入源码').click()
  await expect(view.getByText('加载并插入')).toBeVisible()
  await expect(row).toContainText('0')
  await view.getByText('取消',{exact:true}).click()
  await view.getByText('插入源码').click()
  await view.getByText('加载并插入').click()
  await expect(view).toHaveCount(0)
  await expect(row).toContainText('调试输出 ('+name)
  await row.click()
  await page.keyboard.press('Control+z')
  await expect(row).toContainText('调试输出 (0)')
}))

test('Zig 和 EUI 的库样例与单条接口的兼容性分别显示',async({},info)=>run(info,false,async(page,view)=>{
  await open(page)
  for (const [id,name,label] of [['cnvpe','转换可执行文件数据','Zig'],['eui','EUI取文本','EUI 静态']]) {
    await view.getByLabel('选择支持库').selectOption(id)
    await view.getByRole('searchbox').fill(name)
    await view.getByRole('button',{name,exact:true}).first().click()
    await expect(view.getByLabel('本库样例验证')).toContainText('x86 / x64 · '+label)
    await expect(view.getByText('未验证',{exact:true})).toHaveCount(6)
    await expect(view.getByText('实测通过',{exact:true})).toHaveCount(0)
  }
}))
