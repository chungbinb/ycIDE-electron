import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync, copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { readNativeWindow } from '../../src/main/compilers/native/windowModel'
import { encodeX64 } from '../../src/main/compilers/native/x64'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-native-window-'))
  for (const file of ['原生窗口.epp', '_启动窗口.efw', '_启动窗口.eyc']) {
    copyFileSync(new URL(`../fixtures/native-window/${file}`, import.meta.url), join(projectDir, file))
  }
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

it.skipIf(!canRun).each(['x86','x64'])('%s 运行窗口按外框居中或按手工坐标启动', async arch => {
  const form = JSON.parse(readFileSync(join(projectDir,'_启动窗口.efw'),'utf8'))
  for (const position of [1,0]) {
    form.properties = { 位置:position, 左边:73, 顶边:91, 边框:position ? 2 : 0 }
    const result = buildNativeProject({projectDir,arch,mode:'compile'},new Map([
      ['_启动窗口.efw', JSON.stringify(form)],
      ['_启动窗口.eyc','.版本 2\n.程序集 窗口程序集1\n.子程序 __启动窗口_创建完毕\n']
    ]))
    expect(result.error).toBeUndefined()
    const child = spawn(result.outputFile,[])
    try {
      const probe = spawnSync('powershell.exe',['-NoProfile','-Command',`
        Add-Type -Name Screen -Namespace Test -MemberDefinition '
          [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
          [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, [Out] int[] rect);
        '
        $p=Get-Process -Id ${child.pid}
        for($i=0;$i -lt 40 -and !$p.MainWindowHandle;$i++){Start-Sleep -Milliseconds 50;$p.Refresh()}
        $r=New-Object int[] 4
        if(![Test.Screen]::GetWindowRect($p.MainWindowHandle,$r)){exit 1}
        $r;[Test.Screen]::GetSystemMetrics(0);[Test.Screen]::GetSystemMetrics(1)
      `],{encoding:'utf8',timeout:6000})
      expect(probe.status,probe.stderr).toBe(0)
      const [left,top,right,bottom,width,height] = probe.stdout.trim().split(/\s+/).map(Number)
      if (position) {
        expect(Math.abs(left+right-width)).toBeLessThanOrEqual(1)
        expect(Math.abs(top+bottom-height)).toBeLessThanOrEqual(1)
      } else expect([left,top]).toEqual([73,91])
    } finally {
      if (child.exitCode === null && child.kill()) await new Promise(resolve=>child.once('exit',resolve))
    }
  }
},20000)

it.skipIf(!canRun).each(['x86','x64'])('%s 编辑框修改触发内容被改变事件',arch=>{
  const source=`.版本 2
.程序集 窗口程序集1
.子程序 __启动窗口_创建完毕
编辑框1.内容 = “测试”
销毁 ()
.子程序 _编辑框1_内容被改变
调试输出 (编辑框1.内容)`
  for(const staticLink of [false,true]){
    const result=buildNativeProject({projectDir,arch,mode:'compile',target:staticLink?{outputType:'Project',staticLink}:undefined},
      new Map([['_启动窗口.eyc',source]]))
    expect(result.error).toBeUndefined()
    const child=spawnSync(result.outputFile,[],{timeout:4000,windowsHide:true,encoding:'utf8'})
    expect(child.error).toBeUndefined()
    expect(child.status).toBe(0)
    expect(child.stdout.trim()).toBe('* 测试')
  }
})

it.skipIf(!canRun).each(['x86', 'x64'])('%s 组件名称和类型在查找前、传参后和查找后保持一致', arch => {
  const source = `.版本 2
.程序集 窗口程序集1
.子程序 _启动子程序, 整数型
调试输出 (取组件名称 (标签1) + “/” + 取对象类型 (标签1))
返回 (0)
.子程序 __启动窗口_创建完毕
.局部变量 句柄, 整数型
调试输出 (取组件名称 (_启动窗口) + “/” + 取对象类型 (_启动窗口))
调试输出 (取组件名称 (按钮1) + “/” + 取对象类型 (按钮1))
调试输出 (取组件名称 (编辑框1) + “/” + 取对象类型 (编辑框1))
显示标签 (标签1)
句柄 = 寻找组件 (_启动窗口, “@标签1”, , , )
调试输出 (取组件名称 (取所找到组件 (句柄, 0)) + “/” + 取对象类型 (标签1))
清除组件寻找句柄 (句柄)
销毁 ()
.子程序 显示标签
.参数 组件, 标签
调试输出 (取组件名称 (组件) + “/” + 取对象类型 (组件))`
  for (const staticLink of [false, true]) {
    const target = staticLink ? { outputType: 'Project' as const, staticLink } : undefined
    const result = buildNativeProject({ projectDir, arch, mode: 'compile', target }, new Map([['_启动窗口.eyc', source]]))
    expect(result.error).toBeUndefined()
    const child = spawnSync(result.outputFile, [], { timeout: 5000, windowsHide: true, encoding: 'utf8' })
    expect(child.error).toBeUndefined()
    expect(child.status, child.stderr).toBe(0)
    expect(child.stdout.trim().split(/\r?\n/)).toEqual([
      '* 标签1/标签', '* _启动窗口/窗口', '* 按钮1/按钮', '* 编辑框1/编辑框', '* 标签1/标签', '* 标签1/标签',
    ])
  }
})

it.skipIf(!canRun).each(['x86', 'x64'])('%s 从启动子程序显式载入后可立即查询组件信息', arch => {
  const source = `.版本 2
.程序集 窗口程序集1
.子程序 显示组件
调试输出 (取组件名称 (_启动窗口) + “/” + 取对象类型 (按钮1))
.子程序 _启动子程序, 整数型
显示组件 ()
载入 (_启动窗口, , 假)
显示组件 ()
调试输出 (取组件名称 (_启动窗口.编辑框1))
结束 ()
返回 (0)`
  const result = buildNativeProject({ projectDir, arch, mode: 'compile' }, new Map([['_启动窗口.eyc', source]]))
  expect(result.error).toBeUndefined()
  const child = spawnSync(result.outputFile, [], { timeout: 5000, windowsHide: true, encoding: 'utf8' })
  expect(child.error).toBeUndefined()
  expect(child.status, child.stderr).toBe(0)
  expect(child.stdout.trim().split(/\r?\n/)).toEqual(['* /', '* _启动窗口/按钮', '* 编辑框1'])
})

it('仅在需要组件信息时为没有创建事件的窗口生成注册代码', () => {
  const lower = (body: string) => {
    const form = readNativeWindow('_启动窗口.efw', readFileSync(join(projectDir, '_启动窗口.efw'), 'utf8'))
    const source = `.版本 2
.程序集 窗口程序集1
.子程序 _按钮1_被单击
${body}`
    const program = lowerSources([['_启动窗口.eyc', source]], false, form)
    return program.functions.find(fn => fn.name === '__启动窗口_创建完毕')?.body
      .filter(s => s.kind === 'runtime' && s.bridge?.op === 10340) ?? []
  }
  expect(lower('调试输出 (取组件名称 (取事件组件 ()))')).toHaveLength(4)
  expect(lower('调试输出 (“取组件名称”)')).toHaveLength(0)
})

it('生成 Windows GUI PE，并使用未保存的窗口标题', () => {
  const form = JSON.parse(readFileSync(join(projectDir, '_启动窗口.efw'), 'utf8'))
  form.title = '未保存的标题'
  const result = buildNativeProject({ projectDir }, new Map([['_启动窗口.efw', JSON.stringify(form)]]))
  expect(result.error).toBeUndefined()
  const image = readFileSync(result.outputFile)
  expect(image.readUInt16LE(image.readUInt32LE(0x3c) + 24 + 68)).toBe(2)
  expect(image.includes('RegisterClassExW')).toBe(true)
  expect(image.includes(Buffer.from('未保存的标题', 'utf16le'))).toBe(true)
})

it('BT 任务日志保留窗口回调签名，拒绝把其它日志绑定给服务器', () => {
  const source = `.版本 2
.支持库 btdownload
.程序集 窗口程序集
.子程序 __启动窗口_创建完毕
.局部变量 配置, 任务信息
配置.其它日志 = &通知
.子程序 通知, 逻辑型
.参数 下载号, 整数型
.参数 事件, 整数型
.参数 数值甲, 整数型
.参数 数值乙, 整数型
.参数 文本甲, 文本型
.参数 文本乙, 文本型
返回 (真)`
  const compile = (text:string) => buildNativeProject({ projectDir }, new Map([['_启动窗口.eyc', text]]))
  expect(compile(source).error).toBeUndefined()
  expect(compile(source.replace('其它日志','服务器日志')).error).toContain('服务器日志签名不匹配')
})

it('下载任务区分日志和交互回调签名', () => {
  const source = `.版本 2
.支持库 downlib
.程序集 窗口程序集
.子程序 __启动窗口_创建完毕
.局部变量 配置, 任务参数
配置.日志回调函数 = &记录
配置.交互回调函数 = &通知
.子程序 记录
.参数 线程, 整数型
.参数 时间, 文本型
.参数 内容, 文本型
.参数 类型, 整数型
.参数 对象号, 整数型
.子程序 通知, 整数型
.参数 类型, 整数型
.参数 线程, 整数型
.参数 数量, 整数型
.参数 其余, 整数型
.参数 对象号, 整数型
返回 (0)`
  const compile = (text:string) => buildNativeProject({ projectDir }, new Map([['_启动窗口.eyc', text]]))
  expect(compile(source).error).toBeUndefined()
  expect(compile(source.replace('&记录','&通知')).error).toContain('日志回调函数签名不匹配')
  expect(compile(source.replace('&通知','&记录')).error).toContain('交互回调函数签名不匹配')
})

it('指出原生后端暂未支持的控件', () => {
  const form = JSON.stringify({ name: '_启动窗口', controls: [{ name: '未知控件1', type: '未知控件' }] })
  const result = buildNativeProject({ projectDir }, new Map([['_启动窗口.efw', form]]))
  expect(result).toMatchObject({ success: false, error: expect.stringContaining('暂不支持控件「未知控件1」') })
})

it.each(['__启动窗口_创建完毕', '__启动窗口_被销毁', '_按钮1_被单击', '_启动子程序'])('A06 拒绝错误入口签名 %s', name => {
  for (const suffix of [name === '_启动子程序' ? ', 文本型\n返回 (“错误”)' : ', 整数型\n返回 (1)', '\n.参数 值, 整数型']) {
    const source = '.子程序 ' + name + suffix
    const result = buildNativeProject({ projectDir }, new Map([['_启动窗口.eyc', source]]))
    expect(result).toMatchObject({ success: false, outputFile: '' })
    expect(result.error).toContain(name === '_启动子程序' ? '启动子程序' : '窗口事件')
    expect(result.error).toContain('_启动窗口.eyc:')
  }
})

const withParameters = `.版本 2
.程序集 窗口程序集_启动窗口
.子程序 __启动窗口_创建完毕
调试输出 (17)
.子程序 _按钮1_被单击
.局部变量 结果, 整数型
结果 ＝ 合计 (19, 真, 3, 4, 12, 取文本长度 (编辑框1.内容))
调试输出 (结果)
标签1.标题 ＝ 到文本 (结果)
编辑框1.内容 ＝ 到文本 (2 + 合计 (10, 真, 2, 3, 4, 取文本长度 (标签1.标题)))
.子程序 合计, 整数型
    .参数 甲, 整数型
    .参数 标志, 逻辑型
    .参数 乙, 整数型
    .参数 丙, 整数型
    .参数 丁, 整数型
    .参数 长度, 整数型
.如果真 (标志)
    标签1.标题 ＝ “处理中”
    返回 (甲 + 乙 + 丙 + 丁 + 长度)
.如果真结束
返回 (-1)
.子程序 __启动窗口_被销毁
调试输出 (19)`

it('A06 外层到文本和嵌套查询按需分配文本，栈帧容纳传出参数和隐式句柄', () => {
  const form = readNativeWindow('_启动窗口.efw', readFileSync(join(projectDir, '_启动窗口.efw'), 'utf8'))
  const program = lowerSources([['_启动窗口.eyc', withParameters]], false, form)
  const { frames, bytes, imports } = encodeX64(program)
  const frame = frames[2 + program.functions.findIndex(fn => fn.name === '_按钮1_被单击')]
  const size = bytes.readUInt32LE(frame.start + 3)
  expect(size).toBeGreaterThanOrEqual(7 * 8 + 8 + 7 * 4)
  expect(size).toBeLessThan(256)
  expect(imports.map(item => item.name)).toEqual(expect.arrayContaining(['GetWindowTextLengthW', 'calloc', 'free']))
  const decoded = frame.unwind[2] === 1 ? ((frame.unwind[5] >> 4) + 1) * 8 : frame.unwind.readUInt16LE(6) * 8
  expect(decoded).toBe(size)
})

it.skipIf(!canRun)('未定义创建事件时仍初始化列表和时钟，按导入语法判断并转换数值', () => {
  const form = JSON.parse(readFileSync(join(projectDir, '_启动窗口.efw'), 'utf8'))
  form.controls.push(
    { type:'颜色选择器', name:'选色1', properties:{ 颜色:123 } },
    { type:'外形框', name:'外形1', properties:{ 填充颜色:456 } },
    { type:'超级链接框', name:'链接1', properties:{ 标题:'示例' } },
    { type:'滑块条', name:'滑块1', properties:{ 最小位置:10, 最大位置:80, 位置:15 } },
    { type:'组合框', name:'选择框1', properties:{ 列表项目:['甲','乙'], 现行选中项:1 } },
    { type:'时钟', name:'时钟1', properties:{ 时钟周期:25 } },
  )
  const source = `.版本 2
.程序集 窗口程序集1
.子程序 _启动子程序, 整数型
载入 (_启动窗口, , 假)
返回 (0)
.子程序 _时钟1_周期事件
.局部变量 数值, 整数型
时钟1.时钟周期 = 0
数值 = 到数值 (“123.9”)
编辑框1.内容 = “甲”
编辑框1.加入文本 (选择框1.内容, “丙”)
.判断开始
.判断 (编辑框1.内容 = “甲乙丙” 且 _启动窗口.滑块1.位置 = 15 且 选色1.颜色 = 123)
    调试输出 (数值)
.默认
    调试输出 (-1)
.判断结束
销毁 ()`
  const result = buildNativeProject({ projectDir, mode:'run' }, new Map([
    ['_启动窗口.eyc', source], ['_启动窗口.efw', JSON.stringify(form)],
  ]))
  expect(result.error).toBeUndefined()
  const run = spawnSync(result.outputFile, [], { timeout:5000, windowsHide:true, encoding:'utf8' })
  expect(run.error).toBeUndefined()
  expect(run.status).toBe(0)
  expect(run.stdout.trim()).toBe('* 123')
}, 10000)

it.skipIf(!canRun).each([[false,false],[true,false],[true,true]])('多窗口按程序集分派同名时钟事件，等待模式 %s，父窗口变量 %s', (wait,withOwner) => {
  const epp=join(projectDir,'原生窗口.epp')
  writeFileSync(epp,readFileSync(epp,'utf8')+'\nFile=EFW|窗口2.efw|1\nFile=EYC|窗口2.eyc|0\n')
  for (const name of ['_启动窗口','窗口2']) {
    writeFileSync(join(projectDir,name+'.efw'),JSON.stringify({name,sourceFile:name+'.eyc',
      controls:[{name:'时钟1',type:'时钟',properties:{时钟周期:60}}]}))
  }
  const body = `.版本 2
.程序集 窗口程序集
.子程序 _时钟1_周期事件
时钟1.时钟周期 = 0
`
  writeFileSync(join(projectDir,'_启动窗口.eyc'),body+`调试输出 (10)
${withOwner?'打开子窗口 (_启动窗口)':'载入 (窗口2, , '+(wait?'真':'假')+')'}
调试输出 (20)
销毁 ()
${withOwner?'.子程序 打开子窗口\n.参数 父窗, 窗口\n.局部变量 目标, 窗口\n目标 = 窗口2\n载入 (目标, 父窗, 真)':''}`)
  writeFileSync(join(projectDir,'窗口2.eyc'),body+'调试输出 (30)\n销毁 ()')
  const result=buildNativeProject({projectDir,mode:'run'})
  expect(result.error).toBeUndefined()
  const run=spawnSync(result.outputFile,[],{timeout:4000,windowsHide:true,encoding:'utf8'})
  expect(run.error).toBeUndefined()
  expect(run.status).toBe(0)
  expect(run.stdout.trim().split(/\r?\n/)).toEqual(wait?['* 10','* 30','* 20']:['* 10','* 20','* 30'])
},10000)

it.skipIf(!canRun).each([false, true])('在 Windows 创建实际窗口，执行创建和按钮事件，再正常关闭，A06 有参调用 %s', async useParams => {
  const form=JSON.parse(readFileSync(join(projectDir,'_启动窗口.efw'),'utf8'))
  form.controls.push({type:'列表框',name:'列表框1',left:0,top:160,width:64,height:20},
    {type:'画板',name:'画板1',left:70,top:160,width:64,height:20})
  form.menu=[{name:'文件',caption:'文件',children:[{name:'测试',caption:'测试'}]}]
  form.controls.push({type:'通用对话框',name:'文件对话框',properties:{文件名:'测试文件'}})
  const typed = withParameters.replace('调试输出 (17)', '初始化 (画板1, 列表框1, 标签1, 编辑框1, _启动窗口)')
    .replace('标签1.标题 ＝ “处理中”','显示 (标签1)') + `
.子程序 初始化
.参数 板, 画板
.参数 项目, 列表框
.参数 标签项, 标签
.参数 输入, 编辑框
.参数 主窗, 窗口
板.清除 (, , , )
项目.加入项目 (“甲”, )
调试输出 (项目.取项目数 () + 16)
.子程序 显示
.参数 标签项, 标签
标签项.标题 = “处理中”
标签项.刷新显示 ()
.子程序 _测试_被选择
.局部变量 次数, 整数型, 静态
次数 = 次数 + 1
.如果真 (#pi > 3 且 1 ÷ 2 > 0 且 寻找文本 (“甲Ab”, “a”, , 真) = 2 且 倒找文本 (“甲乙甲”, “甲”, , 假) = 3 且 次数 = 2 且 位或 (1, 2, 4) = 7)
    标签1.标题 = 文件对话框.文件名
.如果真结束`
  const files = useParams ? new Map([['_启动窗口.eyc', typed],['_启动窗口.efw',JSON.stringify(form)]]) : undefined
  const result = buildNativeProject({ projectDir, mode: 'run' }, files)
  expect(result.error).toBeUndefined()
  const child = spawn(result.outputFile, [], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  try {
    expect(child.pid).toBeDefined()
    const verifyWindow = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace ycIDE -Name WindowProbe -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="FindWindowExW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr FindChild(System.IntPtr parent, System.IntPtr after, string className, System.IntPtr title);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr SendMessage(System.IntPtr window, uint msg, System.IntPtr wParam, System.IntPtr lParam);
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr GetText(System.IntPtr window, uint msg, int size, System.Text.StringBuilder buffer);
'@
$process = Get-Process -Id ${child.pid}
for ($i = 0; $i -lt 100; $i++) {
  $process.Refresh()
  if ($process.MainWindowHandle -ne [IntPtr]::Zero) { break }
  if ($process.HasExited) { throw 'native process exited before showing a window' }
  Start-Sleep -Milliseconds 50
}
if ($process.MainWindowTitle -ne '自研编译器窗口') { throw "unexpected window: $($process.MainWindowTitle)" }
$zero = [IntPtr]::Zero
$window = $process.MainWindowHandle
$button = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Button', $zero)
$label = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Static', $zero)
$input = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Edit', $zero)
if ($button -eq $zero -or $label -eq $zero -or $input -eq $zero) { throw 'missing native controls' }
$null = [ycIDE.WindowProbe]::SendMessage($button, 0x00f5, $zero, $zero)
if (${useParams ? '$true' : '$false'}) {
  $text = New-Object System.Text.StringBuilder 256
  $null = [ycIDE.WindowProbe]::GetText($label, 13, 256, $text)
  if ($text.ToString() -ne '处理中') { throw "unexpected label: $text" }
  $null = [ycIDE.WindowProbe]::GetText($input, 13, 256, $text)
  if ($text.ToString() -ne '23') { throw "unexpected result: $text" }
  $null = [ycIDE.WindowProbe]::SendMessage($window, 273, [IntPtr]1, $zero)
  $null = [ycIDE.WindowProbe]::SendMessage($window, 273, [IntPtr]1, $zero)
  $null = [ycIDE.WindowProbe]::GetText($label, 13, 256, $text)
  if ($text.ToString() -ne '测试文件') { throw "unexpected menu result: $text" }
}
if (-not $process.CloseMainWindow()) { throw 'could not close window' }
`
    const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(verifyWindow, 'utf16le').toString('base64')], {
      timeout: 11000, windowsHide: true, encoding: 'utf8',
    })
    expect(probe.error).toBeUndefined()
    expect(probe.status, probe.stderr).toBe(0)
    expect(await Promise.race([exited, delay(3000, '未退出', { ref: false })])).toBe(0)
    expect(stdout.replace(/\r\n/g, '\n')).toBe('* 17\n* 42\n* 19\n')
  } finally {
    if (child.exitCode === null) child.kill()
    await exited.catch(() => undefined)
  }
}, 15000)

it.skipIf(!canRun).each(['x86','x64'])('%s 编译表格、数据源和端口事件并点击添加记录', arch => {
  const form=JSON.parse(readFileSync(join(projectDir,'_启动窗口.efw'),'utf8'))
  form.controls=['表格','数据源','端口','标签'].map((type,i)=>({
    type,name:type+'1',libraryId:'krnln',typeId:['Grid','DataSrc','SerialPort','Label'][i],
    left:0,top:i*60,width:160,height:50,visible:true,enabled:true,
    properties:[{数据源:'数据源1'},{允许添加:true},{自动启动:false}][i]
  }))
  const src=['.版本 2','.程序集 窗口程序集1','.子程序 __启动窗口_创建完毕','数据源1.初始尺寸 (2, 2)',
    '.子程序 _表格1_尺寸被扩展','调试输出 (1)', '.子程序 _数据源1_添加记录','标签1.标题 ＝ “record_added”',
    '.子程序 _端口1_数据到达','.参数 值, 整数型','调试输出 (值)'].join('\n')
  const result=buildNativeProject({projectDir,arch,mode:'compile'},new Map([
    ['_启动窗口.efw',JSON.stringify(form)],['_启动窗口.eyc',src]
  ]))
  expect(result.error).toBeUndefined()
  const child=spawn(result.outputFile,[])
  try {
    const probe=spawnSync('powershell.exe',['-NoProfile','-Command',`
      $ErrorActionPreference='Stop'
      Add-Type -Namespace Test -Name Nav -MemberDefinition '
        [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
        public static extern System.IntPtr FindWindowEx(System.IntPtr h,System.IntPtr last,string cls,string name);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        public static extern System.IntPtr GetDlgItem(System.IntPtr h,int id);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        public static extern System.IntPtr SendMessage(System.IntPtr h,int m,System.IntPtr w,System.IntPtr l);'
      $p=Get-Process -Id ${child.pid}
      for($i=0;$i -lt 60 -and !$p.MainWindowHandle.ToInt64();$i++){Start-Sleep -Milliseconds 50;$p.Refresh()}
      $h=$p.MainWindowHandle
      if(!$h.ToInt64()){throw 'Window missing'}
      $next=[IntPtr]::Zero
      do {
        $next=[Test.Nav]::FindWindowEx($h,$next,'Static',$null)
        if(!$next.ToInt64()){throw 'Navigator missing'}
        $button=[Test.Nav]::GetDlgItem($next,5)
      } while(!$button.ToInt64())
      [void][Test.Nav]::SendMessage($button,0xf5,0,0)
      if(![Test.Nav]::FindWindowEx($h,0,'Static','record_added').ToInt64()){throw 'Callback missing'}
    `],{encoding:'utf8',windowsHide:true,timeout:10000})
    expect(probe.status,probe.stderr).toBe(0)
  } finally { child.kill() }
})

it.skipIf(!canRun).each(['x86','x64'])('%s 窗口与控件返回不同的有效句柄', arch => {
  const source = `.版本 2
.程序集 窗口程序集1
.子程序 __启动窗口_创建完毕
调试输出 (取窗口句柄 ())
调试输出 (_启动窗口.取窗口句柄 ())
调试输出 (按钮1.取窗口句柄 ())
销毁 ()`
  const result = buildNativeProject({projectDir,arch,mode:'compile'}, new Map([['_启动窗口.eyc',source]]))
  expect(result.error).toBeUndefined()
  const child = spawnSync(result.outputFile,[],{timeout:5000,windowsHide:true,encoding:'utf8'})
  expect(child.status,child.stderr).toBe(0)
  const handles = child.stdout.trim().split(/\r?\n/).map(line => Number(line.replace(/^\* /,'')))
  expect(handles).toHaveLength(3)
  expect(handles.every(h => Number.isInteger(h) && h !== 0)).toBe(true)
  expect(handles[0]).toBe(handles[1])
  expect(handles[0]).not.toBe(handles[2])
})

it('弹出菜单拒绝拼写错误及普通整数，接受菜单变量', () => {
  const form = JSON.parse(readFileSync(join(projectDir,'_启动窗口.efw'),'utf8'))
  form.menu = [{name:'文件菜单',caption:'文件'},{name:'编辑菜单',caption:'编辑'}]
  const compile = (arg:string) => buildNativeProject({projectDir,arch:'x64',mode:'compile'},new Map([
    ['_启动窗口.efw',JSON.stringify(form)],
    ['_启动窗口.eyc','.版本 2\n.程序集 窗口程序集1\n.子程序 __启动窗口_创建完毕\n.局部变量 目标, 菜单\n.局部变量 编号, 整数型\n目标 = 编辑菜单\n弹出菜单 ('+arg+')']
  ])).error
  expect(compile('目标')).toBeUndefined()
  expect(compile('编号')).toContain('弹出菜单需要')
  expect(compile('拼错菜单')).toContain('弹出菜单需要')
})
