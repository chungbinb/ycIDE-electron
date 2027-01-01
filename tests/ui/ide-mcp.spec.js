const { test, expect, _electron: electron } = require('@playwright/test')
const { launchIsolatedApp } = require('./helpers/launch-app')
const fs = require('node:fs')
const path = require('node:path')

async function setup(app) {
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'AI 助手', exact: true }).click()
  const directory = path.join(await app.evaluate(({app}) => app.getPath('userData')), '智能体 项目')
  await page.evaluate(defaultProjectPath => window.api.settings.save({defaultProjectPath}).then(() => {}), directory)
  await app.evaluate(({ dialog, clipboard }) => {
    clipboard.writeText = url => { global.url = url }
    clipboard.readText = () => global.url
    clipboard.clear = () => { global.url = '' }
    dialog.showMessageBox = async () => ({ response: global.answer ?? 1 })
  })
  return page
}

test('默认项目目录由设置指定，取消不改变，手动创建后记住父目录', async () => {
  const { app, userData } = await launchIsolatedApp()
  try {
    const page = await app.firstWindow()
    const dir = path.join(userData, '指定 目录')
    const other = path.join(userData, '手动选择')
    fs.mkdirSync(dir)
    fs.mkdirSync(other)
    await app.evaluate(({dialog}, dir) => {
      dialog.showOpenDialog = async () => ({canceled:false, filePaths:[dir]})
    }, dir)
    const popup = app.waitForEvent('window')
    await page.getByRole('menuitem', {name:'工具(T)',exact:true}).click()
    await page.getByRole('menuitem', {name:'系统设置(S)',exact:true}).click()
    const settings = await popup
    const row = settings.locator('.settings-row').filter({hasText:'默认项目目录'})
    await row.getByText('浏览…').click()
    await expect(row.locator('input')).toHaveValue(dir)
    await settings.locator('.settings-btn-primary').click()
    const read = () => page.evaluate(() => window.api.project.getDefaultPath())
    await expect.poll(read).toBe(dir)
    const dialog = page.getByRole('dialog', {name:'新建项目'})
    const input = dialog.locator('.np-path-row input')
    async function open(expected) {
      await page.getByRole('menuitem', {name:'文件(F)',exact:true}).click()
      await page.getByRole('menuitem', {name:/新建项目/}).click()
      await expect(input).toHaveValue(expected)
    }
    await open(dir)
    await input.fill(other)
    await dialog.getByLabel('取消创建项目').click()
    await open(dir)
    await dialog.getByRole('button',{name:/^控制台程序/}).click()
    await input.fill(other)
    await dialog.getByLabel('项目名称：',{exact:true}).fill('目录测试')
    await dialog.getByLabel('确认创建项目').click()
    await expect.poll(read).toBe(other)
    expect(fs.existsSync(path.join(other,'目录测试','目录测试.epp'))).toBe(true)
    await open(other)
    await dialog.getByLabel('取消创建项目').click()
  } finally {
    await app.close()
    fs.rmSync(userData,{recursive:true,force:true,maxRetries:5})
  }
})

test('本机 MCP 读写授权、命令、项目和停止服务', async () => {
  const { app, userData } = await launchIsolatedApp()
  try {
    const page = await setup(app)
    await expect(page.getByTitle('管理本机 MCP 服务')).toHaveCount(0)
    await page.getByRole('button', { name: '插件', exact: true }).click()
    const row = page.locator('.pm-row[data-plugin-id="ycide.mcp"]')
    const detail = page.locator('.pm-item[data-plugin-id="ycide.mcp"]')
    await row.click()
    await expect(detail).toContainText('设置 → 插件 → MCP')
    await expect(detail).toContainText('添加 MCP 服务器')
    await expect(detail).toContainText('流式 HTTP')
    await expect(detail).toContainText('粘贴到 URL')
    await expect(detail).not.toContainText(/PowerShell|Get-Clipboard|codex mcp/i)
    const status = detail.locator('.pm-item-actions button + [role="status"]')
    await expect(status).toContainText('服务已关闭')
    const copy = detail.getByRole('button', { name: '复制连接地址' })
    await expect(copy).toBeDisabled()
    await detail.getByRole('button', { name: '启用', exact: true }).click()
    await expect(status).toContainText('正在运行')
    const buttonBox = await detail.getByRole('button', { name: '停用', exact: true }).boundingBox()
    const statusBox = await status.boundingBox()
    expect(statusBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width)
    expect(Math.abs(statusBox.y + statusBox.height / 2 - buttonBox.y - buttonBox.height / 2)).toBeLessThan(2)
    await copy.click({ timeout: 5000 })
    await expect.poll(() => app.evaluate(() => !!global.url)).toBeTruthy()
    const url = await app.evaluate(() => global.url)
    const rpc = (method, params, headers) => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    const call = async (name, args = {}) => {
      const { result } = await (await rpc('tools/call', { name, arguments: args })).json()
      return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text)
    }
    expect((await rpc('initialize', {})).status).toBe(200)
    expect((await rpc('tools/list', {}, { Origin: 'https://example.com' })).status).toBe(403)
    expect((await fetch(url + '/bad')).status).toBe(403)
    expect((await call('get_state')).projectDir).toBe('')
    expect((await call('list_commands')).length).toBeGreaterThan(5)
    expect(await call('dev_list', { scope: 'compiler' })).toContain('frontend.ts')
    const patch = { scope: 'plugin', path: 'demo.sample/main.js', oldText: '', newText: '// demo' }
    expect((await call('dev_patch', { ...patch, path: '../main.js' })).error).toBeTruthy()
    await app.evaluate(() => { global.answer = 0 })
    expect((await call('dev_patch', patch)).error).toContain('拒绝')
    expect(fs.existsSync(path.join(userData, 'plugins', patch.path))).toBe(false)
    await app.evaluate(() => { global.answer = 1 })
    expect((await call('dev_patch', patch)).created).toBe(true)
    expect(await call('dev_read', { scope: patch.scope, path: patch.path })).toBe('// demo')
    const script = "exports.activate = (ctx, api) => { ctx.subscriptions.push(api.commands.registerCommand('demo:echo', v => 'echo ' + v)) }"
    expect((await call('dev_patch', { ...patch, oldText: '// demo', newText: script })).created).toBe(false)
    const manifest = { id: 'demo.sample', publisher: 'demo', displayName: '测试插件', version: '1.0.0',
      engines: { ycide: '>=0.0.5' }, runtime: { type: 'node', main: 'main.js' },
      contributes: { commands: [{ id: 'demo:echo', title: '测试回显' }] } }
    expect((await call('dev_patch', { ...patch, path: 'demo.sample/plugin.json', newText: JSON.stringify(manifest) })).created).toBe(true)
    const plugins = await call('reload_plugins')
    expect(plugins.find(p => p.id === 'demo.sample')).toMatchObject({ status: 'enabled' })
    await expect.poll(async () => (await call('list_commands')).map(c => c.id)).toContain('demo:echo')
    expect(await call('execute_command', { id: 'demo:echo', args: ['ok'] })).toBe('echo ok')
    const checked = await call('verify_compiler')
    expect(checked.passed, checked.output || checked.error).toBe(true)
    const created = await call('create_project', { name: '外部创建', type: 'windows-app' })
    expect(created, JSON.stringify(created)).toMatchObject({ status: 'created' })
    expect(fs.existsSync(path.join(userData, '智能体 项目', '外部创建', '外部创建.epp'))).toBe(true)
    await expect.poll(() => call('get_project')).toContain('_启动窗口.efw')
    expect((await call('create_project', { name: '外部创建', type: 'console' })).error).toBeTruthy()
    if (!await row.isVisible()) await page.getByRole('button', { name: '插件', exact: true }).click()
    await row.click()
    await detail.getByRole('button', { name: '停用', exact: true }).click()
    await expect(copy).toBeDisabled()
    await expect.poll(() => app.evaluate(() => global.url === '')).toBeTruthy()
    await expect(rpc('ping')).rejects.toThrow()
    await detail.getByRole('button', { name: '启用', exact: true }).click()
    await copy.click()
    expect(await app.evaluate(() => global.url)).not.toBe(url)
  } finally { await app.close() }
})

test('MCP 重启和重载沿用原地址，端口释放后自动恢复', async () => {
  const { app: first, userData } = await launchIsolatedApp()
  let original
  try {
    const page = await setup(first)
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.mcp', true))
    await page.evaluate(() => window.api.plugins.copyMcpUrl())
    original = await first.evaluate(() => global.url)
    expect(!!original).toBe(true)
  } finally { await first.close() }

  const blocker = require('node:net').createServer()
  await new Promise((resolve, reject) => {
    blocker.once('error', reject)
    blocker.listen(Number(new URL(original).port), '127.0.0.1', resolve)
  })
  const root = path.resolve(__dirname, '../..')
  let app
  try {
    app = await electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env: { ...process.env, CI: '1' } })
    const page = await app.firstWindow()
    const status = () => page.evaluate(() => window.api.plugins.mcpStatus())
    await expect.poll(status).toContain('端口被占用')
    await new Promise(resolve => blocker.close(resolve))
    const ping = async () => {
      try {
        const response = await fetch(original, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 22, method: 'ping' }),
        })
        return (await response.json()).id
      } catch { return null }
    }
    await expect.poll(ping, { timeout: 9000 }).toBe(22)
    await page.reload()
    await expect.poll(ping).toBe(22)
    await page.evaluate(() => window.api.plugins.setEnabled('ycide.mcp', false))
    await expect.poll(ping).toBeNull()
    expect(fs.existsSync(path.join(userData, 'mcp-endpoint.json'))).toBe(false)
  } finally {
    if (blocker.listening) blocker.close()
    if (app) await app.close()
  }
})

test('无项目 Agent 创建控制台项目并接续原任务', async () => {
  const { app, userData } = await launchIsolatedApp()
  try {
    const page = await setup(app)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('ai:chatWithTools')
      ipcMain.handle('ai:chatWithTools', (_, request) => {
        if (request.tools.some(t => t.function.name === 'create_project')) return {
          ok: true, message: '', toolCalls: [{ id: 'x', type: 'function', function: {
            name: 'create_project', arguments: JSON.stringify({ name: '无项目测试', type: 'console' }),
          } }],
        }
        return { ok: true, message: request.messages[1].content.includes('打印问候') ? '接续成功' : '缺少原任务' }
      })
    })
    await page.getByLabel('AI 模式').selectOption('agent')
    await page.getByLabel('智能体引擎').selectOption('native')
    const input = page.getByLabel('Agent 任务指令')
    await input.fill('新建控制台项目无项目测试并打印问候')
    await input.press('Enter')
    await page.getByRole('button', { name: '仅允许本次' }).click({ timeout: 8000 })
    await expect(page.getByText('接续成功')).toBeVisible({ timeout: 8000 })
    expect(fs.existsSync(path.join(userData, '智能体 项目', '无项目测试', '无项目测试.epp'))).toBe(true)
  } finally { await app.close() }
})

test('OpenCode 从空工作区发起建项并切换项目工具', async ({}, info) => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64')
  const profile = info.outputPath('profile')
  fs.mkdirSync(profile)
  const requests = []
  const server = require('node:http').createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const data = JSON.parse(body)
    const names = data.tools?.map(t => t.function.name) || []
    if (names.length) requests.push(names)
    const delta = names.includes('ycide_create_project')
      ? { role: 'assistant', tool_calls: [{ id: 'create', index: 0, type: 'function', function: {
        name: 'ycide_create_project', arguments: JSON.stringify({ name: '新建测试', type: 'console' }),
      } }] }
      : { role: 'assistant', content: names.includes('ycide_read_source') ? '可访问新项目源码' : '测试' }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const part of [delta, {}]) res.write('data: ' + JSON.stringify({
      id: 'mock', model: 'mock', object: 'chat.completion.chunk', created: 1,
      choices: [{ index: 0, delta: part, finish_reason: part === delta ? null : delta.tool_calls ? 'tool_calls' : 'stop' }],
    }) + '\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  fs.writeFileSync(path.join(profile, 'ide-settings.json'), JSON.stringify({
    aiModel: 'custom-test', aiCustomModels: [{ id: 'custom-test', label: '本地测试', modelName: 'mock', apiKey: 'test',
      endpoint: 'http://127.0.0.1:' + server.address().port + '/chat/completions' }],
  }))
  const root = path.resolve(__dirname, '../..')
  const app = await electron.launch({ args: [root, '--user-data-dir=' + profile], cwd: root, env: { ...process.env, CI: '1' } })
  try {
    const page = await setup(app)
    await page.getByLabel('AI 模式').selectOption('agent')
    await expect(page.getByLabel('智能体引擎')).toHaveValue('opencode')
    const input = page.getByLabel('Agent 任务指令')
    await input.fill('新建控制台项目新建测试')
    await input.press('Enter')
    await page.getByRole('button', { name: '仅允许本次' }).click({ timeout: 14000 })
    await expect(page.locator('.ai-chat-log')).toContainText('可访问新项目源码', { timeout: 14000 })
    expect(requests[0]).not.toContain('ycide_read_source')
    expect(requests.at(-1)).not.toContain('ycide_create_project')
  } finally { server.close(); await app.close() }
})

test('MCP P0 组件、带参事件、工程授权、保存和两种编译',async()=>{
  test.setTimeout(180000)
  const {app,userData}=await launchIsolatedApp()
  try{
    const page=await setup(app)
    await page.evaluate(async()=>{
      await window.api.settings.save({mcpSessionEdits:true,mcpSessionCompile:true,compilerDefaultStaticLink:true})
      await window.api.plugins.setEnabled('ycide.mcp',true)
      await window.api.plugins.copyMcpUrl()
    })
    await app.evaluate(({dialog})=>{
      global.requests=[]
      dialog.showMessageBox=async(_win,options)=>{
        if(options.title!=='ycIDE · 外部 MCP 请求')return {response:1}
        global.requests.push(options.buttons)
        return {response:global.rejectNext ? 0 : options.buttons.length===3 ? 2 : 1}
      }
    })
    const url=await app.evaluate(()=>global.url)
    let id=0
    const call=async(name,args={},denied=false)=>{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:++id,method:'tools/call',params:{name,arguments:args}})})
      const {result}=await res.json()
      expect(result.isError,name+' '+result.content[0].text.slice(0,900)).toBe(denied)
      if(denied)return result.content[0].text
      expect(result.structuredContent.data).toEqual(JSON.parse(result.content[0].text))
      return result.structuredContent.data
    }
    const catalog=await call('query_library',{kind:'controls',keyword:'进度条',detail:true})
    const progress=catalog.items.find(u=>u.name==='进度条')
    expect(progress.events.find(e=>e.name==='鼠标左键被按下').args).toHaveLength(3)
    expect(progress.properties.some(p=>p.name==='位置')).toBeTruthy()
    expect((await call('query_library',{kind:'methods',owner:'表格'})).total).toBeGreaterThan(0)
    expect((await call('query_library',{kind:'commands',keyword:'到整数'})).total).toBeGreaterThan(0)
    await call('create_project',{name:'不可创建',type:'console',path:path.parse(userData).root},true)
    const parent=path.join(userData,'已授权目录')
    fs.mkdirSync(parent)
    const created=await call('create_project',{name:'自动构建',type:'windows-app',path:parent})
    expect(created.projectDir).toBe(path.join(parent,'自动构建'))
    const form='_启动窗口.efw', source='_启动窗口.eyc'
    const disk=f=>fs.readFileSync(path.join(created.projectDir,f),'utf8')
    const initial=disk(form)
    await call('add_control',{path:form,type:'进度条',name:'进度条1',left:20,top:20,width:180,height:24,text:''})
    const set=(property,value,deny=false)=>call('set_property',{path:form,target:'进度条1',property,value},deny)
    const read=property=>call('get_property',{path:form,target:'进度条1',property})
    expect((await read('位置')).value).toBe(0)
    await set('位置',67)
    await set('显示方式','连续')
    expect(await read('显示方式')).toMatchObject({value:1,option:'连续'})
    await set('禁止',false)
    await set('显示方式','无效值',true)
    await set('不存在',0,true)
    const control=JSON.parse(await call('get_window',{path:form})).controls[0]
    expect(control).toMatchObject({enabled:true,properties:{位置:67,显示方式:1}})
    const event={path:source,target:'进度条1',event:'鼠标左键被按下',body:'返回 (真)'}
    await call('add_event',event)
    await call('add_event',event,true)
    const code=await call('read_source',{path:source})
    expect(code).toMatch(/_进度条1_鼠标左键被按下,\s*逻辑型[\s\S]*横向位置,\s*整数型[\s\S]*功能键状态/)
    expect(disk(form)).toBe(initial)
    await call('compile',{staticLink:'true'},true)
    const replaceBody=(oldText,newText)=>call('edit_source',{path:source,oldText,newText})
    await replaceBody('返回 (真)','测试中不存在的命令 ()')
    expect((await call('get_errors')).length).toBeGreaterThan(0)
    await replaceBody('测试中不存在的命令 ()','进度条1.位置 ＝ 横向位置\n返回 (真)')
    const diagnostics=await call('get_errors')
    expect(diagnostics).toEqual([])
    const regular=await call('compile',{staticLink:false})
    expect(regular.diagnostics).toEqual(diagnostics)
    expect(regular).toMatchObject({success:true,staticLink:false})
    expect(fs.existsSync(regular.outputFile)).toBeTruthy()
    require('node:child_process').execFileSync('powershell.exe',['-NoProfile','-File',
      path.join(__dirname,'helpers/mcp-progress.ps1'),regular.outputFile,'dynamic'],{cwd:path.dirname(regular.outputFile),windowsHide:true,timeout:15000})
    expect(disk(form)).toBe(initial)
    await app.evaluate(()=>{global.rejectNext=true})
    await call('save_file',{path:form},true)
    expect(disk(form)).toBe(initial)
    await app.evaluate(()=>{global.rejectNext=false})
    for(const file of [form,source])expect((await call('save_file',{path:file})).saved).toBe(true)
    expect(disk(form)).toContain('进度条1')
    expect(disk(source)).toContain('功能键状态')
    const resource=async(method,params={})=>(await (await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params})})).json())
    const templates=(await resource('prompts/list')).result.prompts
    expect(templates.map(p=>p.name)).toContain('wire-event')
    expect((await resource('prompts/get',{name:'wire-event',arguments:{control:'进度条1',event:'鼠标左键被按下',goal:'更新位置'}})).result.messages[0].content.text).toContain('进度条1')
    const resources=(await resource('resources/list')).result.resources
    const readResource=async uri=>(await resource('resources/read',{uri})).result.contents[0].text
    expect(await readResource(resources.find(r=>r.name===form).uri)).toContain('进度条1')
    expect(await readResource(resources.find(r=>r.name===source).uri)).toContain('功能键状态')
    expect(JSON.parse(await readResource('ycide://project/commands')).length).toBeGreaterThan(5)
    expect(Array.isArray(JSON.parse(await readResource('ycide://diagnostics/latest')))).toBeTruthy()
    expect((await resource('resources/read',{uri:'ycide://project/files/../bad.eyc'})).error.code).toBe(-32002)
    const result=await call('compile')
    expect(result).toMatchObject({success:true,staticLink:true})
    expect(fs.statSync(result.outputFile).size).toBeGreaterThan(1000)
    const version='2026-07-28'
    const streamed=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',
      'Mcp-Method':'tools/call','Mcp-Name':'compile','MCP-Protocol-Version':version},
      body:JSON.stringify({jsonrpc:'2.0',id:++id,method:'tools/call',params:{name:'compile',arguments:{staticLink:true},
        _meta:{progressToken:'build','io.modelcontextprotocol/protocolVersion':version,
          'io.modelcontextprotocol/clientInfo':{name:'test',version:'1'},'io.modelcontextprotocol/clientCapabilities':{}}}})})
    const messages=await streamed.text()
    expect(messages).toContain('启动独立编译工作线程')
    expect(messages).toContain('"resultType":"complete"')
    const taskPost=async(method,input)=> (await (await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',
      'Mcp-Method':method,'Mcp-Name':input.taskId||input.name,'MCP-Protocol-Version':version},
      body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params:{...input,_meta:{
        'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientInfo':{name:'test',version:'1'},
        'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/tasks':{}}}
      }}})})).json()).result
    const job=await taskPost('tools/call',{name:'compile',arguments:{staticLink:true}})
    expect(job.resultType).toBe('task')
    await expect.poll(async()=> (await taskPost('tasks/get',{taskId:job.taskId})).status,{timeout:30000}).toBe('completed')
    expect((await taskPost('tasks/get',{taskId:job.taskId})).result.structuredContent.data.success).toBe(true)
    const solo=path.join(userData,'仅有EXE')
    fs.mkdirSync(solo)
    const exe=path.join(solo,'standalone.exe')
    fs.copyFileSync(result.outputFile,exe)
    require('node:child_process').execFileSync('powershell.exe',['-NoProfile','-File',
      path.join(__dirname,'helpers/mcp-progress.ps1'),exe],{cwd:solo,windowsHide:true,timeout:15000})
    expect((await app.evaluate(()=>global.requests)).filter(b=>b.length===3)).toHaveLength(2)
    await page.evaluate(()=>window.api.settings.save({mcpSessionEdits:false}))
    await app.evaluate(()=>{global.rejectNext=true})
    await set('位置',96,true)
    expect((await read('位置')).value).toBe(67)
    await app.evaluate(()=>{global.rejectNext=false})
    await set('位置',75)
    const external=disk(form).replace('进度条1','磁盘改动')
    fs.writeFileSync(path.join(created.projectDir,form),external)
    expect(await call('save_file',{path:form},true)).toContain('外部修改')
    expect(disk(form)).toEqual(external)
  }finally{
    await app.close()
    fs.rmSync(userData,{recursive:true,force:true,maxRetries:5})
  }
})

test('内置 AI 与本机 MCP 查询同一份未保存源码，查询不写盘',async ({},info)=>{
  const root = path.resolve(__dirname,'../..')
  const project = info.outputPath('查询.epp')
  const file = info.outputPath('主.eyc')
  const original = ['.版本 2','.程序集 主','.子程序 计算','.局部变量 计数, 整数型','计数 = 1','返回 ()'].join('\n')
  fs.writeFileSync(file,original)
  fs.writeFileSync(project,'ProjectName=查询\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|主.eyc|1\n')
  const app=await electron.launch({args:[root,'--user-data-dir='+info.outputPath('profile'),project],env:{...process.env,CI:'1'}})
  try {
    const page=await setup(app)
    await page.evaluate(()=>window.api.plugins.setEnabled('ycide.mcp',true))
    await page.evaluate(()=>window.api.plugins.copyMcpUrl())
    const url=await app.evaluate(()=>global.url)
    const call=async (name,args={})=>{
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
      const {result}=await response.json()
      if(result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    const input={path:'主.eyc',name:'计数',line:5}
    const {projectDir}=await call('get_state')
    expect((await call('query_symbol',input)).referenceCount).toBe(1)
    await call('edit_source',{path:input.path,oldText:'计数 = 1',newText:'计数 = 计数 + 1'})
    const result=await call('query_symbol',input)
    expect(result).toMatchObject({status:'resolved',path:input.path,declarationCount:1,referenceCount:2,
      declarations:[{line:4,kind:'局部变量'}],references:[{line:5,column:1,endColumn:expect.any(Number),tableLine:expect.any(Number)},{line:5,column:6}]})
    const builtin=await call('execute_command',{id:'aiTool:querySymbol',args:[input,{projectDir}]})
    expect(builtin.data).toEqual(result)
    await expect(call('query_symbol',{...input,path:'../主.eyc'})).rejects.toThrow()
    expect(fs.readFileSync(file,'utf8')).toBe(original)
    const row=page.locator('[data-line-index="4"] .eyc-code-line').first()
    await row.click()
    await expect(row.locator('input')).toBeFocused()
    await page.keyboard.press('Home')
    await page.keyboard.press('F2')
    await page.getByLabel('新名称').fill('次数')
    const apply=page.getByText('应用修改',{exact:true})
    await expect(apply).toBeEnabled()
    await call('edit_source',{path:input.path,oldText:'计数 = 计数 + 1',newText:'计数 = 2'})
    await expect(page.locator('.symbol-search')).toContainText('文档已变化')
    await expect(apply).toBeDisabled()
    expect((await call('query_symbol',input)).referenceCount).toBe(1)
    expect(fs.readFileSync(file,'utf8')).toBe(original)
  } finally {
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close()
  }
})
