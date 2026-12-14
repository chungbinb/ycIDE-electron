const { test, expect, _electron: electron } = require('@playwright/test')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

test('真实 OpenCode 通过 ACP 规划和执行，MCP 读取源码并经确认修改编辑器', async ({}, info) => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64')
  const root = path.resolve(__dirname, '../..')
  const dir = info.outputPath('工程')
  const profile = info.outputPath('profile')
  fs.mkdirSync(dir)
  fs.mkdirSync(profile)
  const project = path.join(dir, '测试.epp')
  fs.writeFileSync(project, '# YiCode Project File\nVersion=1\nProjectName=测试\nOutputType=WindowsApp\nPlatform=windows\nUiProvider=ycide.krnln.win32\nFile=EFW|主窗.efw|1\nFile=EYC|计算.eyc|0\n')
  fs.writeFileSync(path.join(dir, '主窗.efw'), JSON.stringify({ name: '主窗', sourceFile: '计算.eyc', controls: [], width: 400, height: 300 }))
  const file = path.join(dir, '计算.eyc')
  fs.writeFileSync(file, '.版本 2\n.程序集 计算\n.子程序 旧名称\n')
  const agent = [{ role: 'user', content: '添加按钮事件', elapsedMs: 121000 }]
  for (let i = 0; i < 10; i++) {
    agent.push({ role: 'assistant', content: '添加事件', toolTrace: {
      id: String(i), tool: 'add_event', ok: i !== 3, args: JSON.stringify({ target: '按钮' + i, event: '被单击' }),
      result: i === 3 ? '事件已存在' : '成功',
    } }, { role: 'assistant', content: '' })
  }
  agent.push({ role: 'assistant', content: '已添加九个按钮事件。' })
  fs.writeFileSync(path.join(dir, '.ycide-ai-chat.json'), JSON.stringify({ version: 1, agent }))
  const requests = []
  const chats = []
  const server = http.createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const data = JSON.parse(text)
    let delta = { role: 'assistant', content: '测试任务' }
    if (!data.tools?.length) chats.push(data)
    if (data.tools?.length) {
      requests.push(data)
      const step = requests.length
      if ([1, 3, 5, 7, 9].includes(step)) {
        const name = step === 1 ? 'ycide_read_source' : 'ycide_edit_source'
        const args = { path: '计算.eyc' }
        if (step === 3) Object.assign(args, { oldText: '旧名称', newText: '新名称\n返回 ()' })
        if (step === 5) Object.assign(args, { oldText: '.子程序 新名称', newText: '.子程序 前置\n.子程序 新名称' })
        if (step === 7 || step === 9) Object.assign(args, { oldText: '新名称', newText: '拒绝名称' })
        delta = { role: 'assistant', tool_calls: [{ id: 'call_' + step, index: 0, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }
      } else delta.content = step === 2 ? '计划：修改子程序名' : step === 6 ? '第二次完成' : step === 8 ? '已拒绝操作' : '已执行修改。A：插入前置子程序，B：保留现状。'
    }
    const stream = [delta, {}].map((d, i) => 'data: ' + JSON.stringify({
      id: 'mock', model: data.model, object: 'chat.completion.chunk', created: 1,
      choices: [{ index: 0, delta: d, finish_reason: i === 0 ? null : delta.tool_calls ? 'tool_calls' : 'stop' }],
    })).join('\n\n')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(stream + '\n\ndata: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  fs.writeFileSync(path.join(profile, 'ide-settings.json'), JSON.stringify({
    aiModel: 'custom-test', aiCustomModels: [{ id: 'custom-test', label: '本地测试', modelName: 'mock', apiKey: 'test',
      endpoint: 'http://127.0.0.1:' + server.address().port + '/chat/completions' }],
  }))
  const app = await electron.launch({ args: [root, '--user-data-dir=' + profile, project], cwd: root, env: { ...process.env, CI: '1' } })
  try {
    const main = await app.firstWindow()
    const approval = main.getByRole('region', { name: '权限请求' })
    const allow = approval.getByRole('button', { name: '仅允许本次' })
    const pasteImage = locator => locator.evaluate(el => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 24
      const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0))
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([bytes], '截图.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
    await main.getByRole('button', { name: 'AI 助手', exact: true }).click()
    await main.getByLabel('AI 模式').selectOption('agent')
    const group = main.locator('.ai-tool-group > button')
    await expect(group).toContainText('添加事件 10 次')
    await expect(group).toContainText('1 次失败')
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await group.click()
    const events = main.locator('.ai-tool-children details')
    await expect(events).toHaveCount(10)
    await events.nth(3).getByText(/按钮3/).first().click()
    await expect(events.nth(3).getByText('事件已存在')).toBeVisible()
    await group.click()
    await main.getByText('用时 2 分钟 1 秒').click()
    await expect(group).toHaveCount(0)
    await expect(main.getByText('已添加九个按钮事件。')).toBeVisible()
    await main.getByLabel('AI 模式').selectOption('plan')
    await expect(main.getByLabel('智能体引擎')).toHaveValue('opencode')
    await expect(main.getByLabel('AI 模型', { exact: true })).toHaveValue('custom-test')
    const permission = main.getByLabel('AI 权限')
    await expect(permission).toHaveValue('ask')
    await expect(permission.locator('option')).toHaveText(['请求批准', '完全权限'])
    const plan = main.getByLabel('计划指令')
    await pasteImage(plan)
    await expect(main.getByAltText('待发送图片 1')).toBeVisible()
    await main.getByLabel('移除图片 1').click()
    await expect(main.getByAltText('待发送图片 1')).toHaveCount(0)
    await pasteImage(plan)
    await expect(main.getByAltText('待发送图片 1')).toBeVisible()
    await main.getByLabel('计划指令').fill('重命名子程序')
    await main.getByLabel('计划指令').press('Enter')
    await expect(main.locator('.ai-chat-log')).toContainText('计划：修改子程序名', { timeout: 16000 })
    expect(JSON.stringify(requests[0].messages)).toContain('data:image/png;base64,')
    await expect(main.getByAltText('附图 1')).toBeVisible()
    expect(requests[0].tools.map(t => t.function.name)).not.toContain('ycide_edit_source')
    expect(JSON.stringify(requests[1].messages)).toContain('旧名称')
    await main.getByRole('button', { name: '开始实施' }).click()
    await expect(approval).toContainText('允许修改编辑器中的源码？', { timeout: 12000 })
    await expect(approval).toContainText('新名称')
    await expect(permission).toBeDisabled()
    await allow.click()
    await expect(main.locator('.ai-chat-log')).toContainText('已执行修改', { timeout: 12000 })
    await expect(main.locator('.ai-tool-trace-label').first()).toHaveText('修改源码（成功）')
    expect(requests[2].tools.map(t => t.function.name)).toContain('ycide_edit_source')
    expect(JSON.stringify(requests[3].messages)).toContain('已更新编辑器')
    expect(fs.readFileSync(file, 'utf8')).toContain('旧名称')
    const edited = main.locator('tr.eyc-data-row.eyc-diff-edited').filter({ hasText: '新名称' })
    const added = main.locator('.eyc-block-row-wrap.eyc-diff-added').filter({ hasText: '返回' })
    await expect(edited).toBeVisible()
    await expect(added).toBeVisible()
    for (const row of [edited.locator('td').first(), added]) {
      await expect(row).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    }
    await main.locator('.editor-tab:has([data-file-icon="efw"]) .editor-tab-label').click()
    await expect(main.locator('.vd-form-canvas')).toBeVisible()
    await main.locator('.editor-tab:has([data-file-icon="eyc"]) .editor-tab-label').click()
    await expect(edited).toBeVisible()
    await expect(added).toBeVisible()
    const input = main.getByLabel('Agent 任务指令')
    await permission.selectOption('full')
    // 模拟前一轮结束后 ACP 进程丢失。用户只回复选项，不能依赖下一条消息重复目标。
    await main.evaluate(() => window.api.ai.openCodeStop())
    await input.fill('选A')
    await input.press('Enter')
    await expect(main.locator('.ai-chat-log')).toContainText('第二次完成', { timeout: 16000 })
    const resumed = JSON.stringify(requests[4].messages)
    expect(resumed).toContain('A：插入前置子程序')
    expect(resumed).toContain('选A')
    expect(resumed).toContain('项目级 Agent 执行模式')
    expect(resumed).not.toContain('data:image/png;base64,')
    expect(requests[4].tools.map(t => t.function.name)).toContain('ycide_add_control')
    await expect(approval).toHaveCount(0)
    await permission.selectOption('ask')
    await expect(main.locator('tr.eyc-data-row.eyc-diff-added')).toHaveCount(1)
    await expect(added).toBeVisible()
    const tab = main.locator('.editor-tab:has([data-file-icon="eyc"]) .editor-tab-label')
    await tab.click({ button: 'right' })
    await main.getByText('切换为文本模式', { exact: true }).click()
    await expect(main.locator('.monaco-editor .ai-diff-edited-line').first()).toBeVisible()
    await expect(main.locator('.monaco-editor .ai-diff-added-line').first()).toBeVisible()
    await tab.click({ button: 'right' })
    await main.getByText('切换为表格模式', { exact: true }).click()
    await expect(added).toBeVisible()
    await input.fill('再改一次')
    await input.press('Enter')
    await expect(approval).toBeVisible()
    const opened = app.waitForEvent('window')
    await main.locator('.ai-window-action').click()
    const popup = await opened
    await expect(popup.getByLabel('AI 权限')).toHaveValue('ask')
    await popup.getByRole('region', { name: '权限请求' }).getByRole('button', { name: '拒绝' }).click()
    await popup.getByText('停靠到主窗口').click()
    await expect(main.locator('.ai-chat-log')).toContainText('已拒绝操作')
    expect(JSON.stringify(requests[7].messages)).toContain('用户拒绝')
    await input.fill('长时间执行')
    await input.press('Enter')
    await expect.poll(() => requests.length).toBe(9)
    await expect(approval).toBeVisible()
    await main.locator('.ai-panel').getByRole('button', { name: '停止', exact: true }).click()
    await expect(main.locator('.ai-status')).toHaveText('已停止当前 AI 任务。')
    await expect(main.locator('.ai-elapsed').last()).toContainText('已停止 · 用时')
    for (const request of requests) {
      expect(request.messages.find(m => m.role === 'system').content).toContain('面向用户的输出语言为简体中文')
    }
    await expect(approval).toHaveCount(0)
    await tab.click()
    await main.keyboard.press('Control+s')
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('新名称')
    await expect(main.locator('.eyc-diff-highlight')).toHaveCount(0)
    await main.getByLabel('智能体引擎').selectOption('native')
    await expect(main.getByLabel('智能体引擎')).toHaveValue('native')
    expect(fs.readFileSync(file, 'utf8')).not.toContain('拒绝名称')
    await main.getByLabel('AI 模式').selectOption('chat')
    const openedChat = app.waitForEvent('window')
    await main.locator('.ai-window-action').click()
    const chatWindow = await openedChat
    const chat = chatWindow.getByLabel('聊天输入')
    await pasteImage(chat)
    await expect(chatWindow.getByAltText('待发送图片 1')).toBeVisible()
    await chat.press('Enter')
    await expect(chatWindow.locator('.ai-msg-assistant')).toContainText('测试任务')
    expect(chats.at(-1).messages.at(-1).content[1].image_url.url).toMatch(/^data:image\/png;base64,/)
    await chatWindow.getByText('停靠到主窗口').click()
  } finally {
    const exited = app.waitForEvent('close', { timeout: 6000 })
    await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows().forEach(w => w.destroy()), 0) }).catch(() => {})
    await exited
    server.closeAllConnections()
    server.close()
  }
})
