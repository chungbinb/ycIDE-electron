import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('核心库实际编译运行，验证配置文件、音乐状态与常量', () => {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-core-test-'))
  try {
    writeFileSync(join(projectDir,'测试.epp'), '# YiCode Project File\nVersion=1\nProjectName=测试\nOutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir,'启动.eyc'), [
      '.版本 2', '.程序集 启动', '.子程序 _启动子程序',
      '.局部变量 项目, 列表框', '.局部变量 图板, 画板', '.局部变量 字典, 对象', '.局部变量 变体, 变体型',
      '.局部变量 外库, 外部数据库', '.局部变量 接口, 对象',
      '.局部变量 源, 数据源', '.局部变量 副本, 数据源',
      '.局部变量 打印设备, 打印机',
      '.局部变量 视图, 表格',
      '.局部变量 纸张, 打印设置信息', '.局部变量 字形, 字体', '.局部变量 字体对象, 对象',
      '纸张 = 源.取打印设置 ()', '纸张.左边距 = 200', '源.置打印设置 (纸张)', '调试输出 (源.取打印页宽 ())',
      '字形.字体大小 = 18', '字体对象.创建字体对象 (字形)', '字形 = 字体对象.取回字体 ()', '调试输出 (字形.字体大小)',
      '调试输出 (打印设备.取设备句柄 ())', '调试输出 (打印设备.换页 ())',
      '打印设备.取消打印 ()',
      '源.初始尺寸 (3, 4)', '源.置文本 (2, 3, “测试”)', '源.置文本色 (1, 1, 3, 4, 255)',
      '源.合并 (1, 1, 1, 2)', '源.插入行 (1, 1)', '副本.从字节集读 (源.存到字节集 ())',
      '调试输出 (副本.取文本 (3, 3))', '调试输出 (副本.取文本色 (3, 3))', '调试输出 (副本.是否被合并 (2, 1, 3))',
      '视图.数据源 = 副本', '视图.选择 (2, 3, 2, 1)', '调试输出 (视图.取光标列号 ())',
      '视图.全部选择 ()', '调试输出 (视图.取选择行数 ())',
      '副本.添加 (源, 1, 2)', '调试输出 (副本.取行数 ())',
      '外库.打开 (“DSN=ycide_missing_for_test”, 假, 真)',
      '调试输出 (外库.查询 (“SELECT 1”))',
      '外库.关闭 ()',
      '字典.创建 (“Scripting.Dictionary”)',
      '字典.方法 (“Add”, “key”, “value”)',
       '接口.取接口 (字典, “IDispatch”)', '调试输出 (接口.读文本属性 (“Item”, “key”))',
      '变体.赋值 (“variant”)', '调试输出 (变体.取文本 ())',
      '写配置项 (“测试.ini”, “项目”, “选项”, “abc”)',
      '调试输出 (读配置项 (“测试.ini”, “项目”, “选项”, “fail”))',
      '写配置项 (“测试.ini”, “项目”, “选项”, )',
      '调试输出 (读配置项 (“测试.ini”, “项目”, “选项”, “fallback”))',
      '调试输出 (取数值注册项 (3, “Software\\ycIDE-NoSuchTestKey\\NotPresent”, 123))',
      '播放MP3 (1, “missing.mp3”, “missing2.mp3”)',
      '同步播放MP3 (“missing.mp3”, 50)', '暂停播放MP3 ()', '继续播放MP3 ()', '停止播放 ()',
      '调试输出 (取MP3播放状态 ())', '调试输出 (#透明)',
      '项目.加入项目 (“甲”, )','调试输出 (项目.取项目数 ())','调试输出 (项目.取项目文本 (0))',
      '绘制 (图板)','调试输出 (取字节集长度 (图板.取图片 (, )))',
      '.子程序 绘制','.参数 板, 画板','板.宽度 = 8','板.高度 = 4',
      '板.画板背景色 = 255','板.清除 (, , , )','板.刷子颜色 = 0',
      '板.填充矩形 (0, 0, 2, 2)','板.定位写出 (0, 0, “A”)',
    ].join('\n'))
    const result = buildNativeProject({projectDir})
    expect(result.error).toBeUndefined()
    const execution = spawnSync(result.outputFile, [], {cwd:projectDir,timeout:10000,encoding:'utf8',windowsHide:true})
    expect(execution.status).toBe(0)
    expect(execution.stdout.replace(/\r/g,'')).toBe('* 1800\n* 18\n* 0\n* 假\n* 测试\n* 255\n* 真\n* 3\n* 4\n* 6\n* 0\n* value\n* variant\n* abc\n* fallback\n* 123\n* 0\n* -16777216\n* 1\n* 甲\n* 150\n')
  } finally {
    rmSync(projectDir,{recursive:true,force:true,maxRetries:5})
  }
})

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('画板补齐取设备句柄、画点、弧线、弦、饼、渐变矩形、多边形与单位转换', () => {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-core-canvas-'))
  try {
    writeFileSync(join(projectDir,'测试.epp'),'OutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir,'启动.eyc'), `.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 图板, 画板
图板.宽度 = 20
图板.高度 = 20
图板.画板背景色 = 0
图板.清除 (, , , )
调试输出 (图板.取设备句柄 () ≠ 0)
图板.画笔粗细 = 1
图板.画笔颜色 = 16777215
图板.刷子颜色 = 16777215
图板.画点 (1, 2, 255)
调试输出 (图板.取点 (1, 2))
图板.画多边形 ({2, 2, 18, 2, 10, 18})
调试输出 (图板.取点 (12, 5))
图板.画弧线 (0, 0, 10, 10, 0, 0, 10, 10)
图板.画弦 (0, 0, 10, 10, 0, 0, 10, 10)
图板.画饼 (0, 0, 10, 10, 0, 0, 10, 10)
图板.画渐变矩形 (0, 0, 20, 20, 2, 255, 16711680)
调试输出 (图板.取点 (0, 0))
调试输出 (图板.取点 (10, 0))
调试输出 (图板.取点 (19, 0))
调试输出 (图板.单位转换 (12, 3))
调试输出 (取字节集长度 (图板.取图片 (, )))`)
    const result = buildNativeProject({projectDir})
    expect(result.error).toBeUndefined()
    const execution = spawnSync(result.outputFile, [], {cwd:projectDir,timeout:10000,encoding:'utf8',windowsHide:true})
    expect(execution.status).toBe(0)
    expect(execution.stdout.replace(/\r/g,'')).toBe('* 真\n* 255\n* 16777215\n* 255\n* 8388736\n* 15859725\n* 12\n* 1254\n')
  } finally {
    rmSync(projectDir,{recursive:true,force:true,maxRetries:5})
  }
})

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('原生核心库在本机临时端口传递 TCP、UDP 数据', () => {
  const projectDir = mkdtempSync(join(tmpdir(),'yc-core-io-'))
  try {
    writeFileSync(join(projectDir,'测试.epp'),'OutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir,'启动.eyc'), `.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 收方, 数据报
.局部变量 发方, 数据报
.局部变量 服务, 服务器
.局部变量 客户端, 客户
.局部变量 串行, 端口
.局部变量 对方, 文本型
.局部变量 接收, 字节集
收方.端口 = 0
调试输出 (发方.发送数据 (“127.0.0.1”, 收方.端口, “abc”))
.计次循环首 (100, )
接收 = 收方.取回数据 ()
.如果真 (取字节集长度 (接收) > 0)
跳出循环 ()
.如果真结束
延时 (5)
.计次循环尾 ()
调试输出 (取字节集长度 (接收))
服务.端口 = 0
调试输出 (客户端.连接 (“127.0.0.1”, 服务.端口))
调试输出 (客户端.发送数据 (“ping”))
.计次循环首 (100, )
接收 = 服务.取回数据 ()
.如果真 (取字节集长度 (接收) > 0)
跳出循环 ()
.如果真结束
延时 (5)
.计次循环尾 ()
对方 = 服务.取回客户 ()
调试输出 (取字节集长度 (接收))
调试输出 (服务.发送数据 (对方, “pong”, 1))
.计次循环首 (100, )
接收 = 客户端.取回数据 ()
.如果真 (取字节集长度 (接收) > 0)
跳出循环 ()
.如果真结束
延时 (5)
.计次循环尾 ()
调试输出 (取字节集长度 (接收))
服务.断开客户 (对方)
客户端.断开连接 ()
串行.端口号 = 0
调试输出 (串行.启动 ())
串行.停止 ()`)
    const result = buildNativeProject({projectDir})
    expect(result.error).toBeUndefined()
    const child = spawnSync(result.outputFile, [], {cwd:projectDir,timeout:10000,encoding:'utf8',windowsHide:true})
    expect(child.status,child.stderr).toBe(0)
    expect(child.stdout.replace(/\r/g,'').trim().split('\n')).toEqual(['* 真','* 3','* 真','* 真','* 4','* 真','* 4','* 假'])
  } finally { rmSync(projectDir,{recursive:true,force:true,maxRetries:5}) }
})

// compiler/ 是不入库的本地工具链，CI 与其他无 Zig 环境应跳过（与下方样例文件的 existsSync 判断一致）
const hasLocalZig = existsSync(join(process.cwd(), 'compiler', 'zig', 'zig.exe'))
it.skipIf(process.platform !== 'win32' || !hasLocalZig)('Zig 窗口编译菜单、标记、外形图片和托盘命令，不显示窗口',async()=>{
  const {setRuntimeEnv}=await import('../../src/main/runtimeEnv')
  const {setCompilerHost,compileProject}=await import('../../src/main/compiler')
  const projectDir=mkdtempSync(join(tmpdir(),'yc-zig-menu-'))
  const messages:string[]=[]
  try {
    setRuntimeEnv({appPath:process.cwd(),isPackaged:false,userDataPath:projectDir,appVersion:'test'})
    setCompilerHost({emitOutput:m=>messages.push(m.text),requestFocusIdeWindow:()=>{},notifyProcessExit:()=>{},openPathExternally:async()=>{}})
    writeFileSync(join(projectDir,'窗口.epp'),'ProjectName=窗口\nOutputType=WindowsApp\nPlatform=x64\nFile=EFW|_启动窗口.efw|1\nFile=EYC|_启动窗口.eyc|0\n')
    writeFileSync(join(projectDir,'_启动窗口.efw'),JSON.stringify({
      name:'_启动窗口',title:'窗口',width:400,height:300,sourceFile:'_启动窗口.eyc',
      controls:[{name:'标签1',type:'标签',x:10,y:10,width:80,height:24,properties:{标记:'123'}}],
      menu:[{name:'菜单一',caption:'菜单',children:[{name:'项目一',caption:'项目'}]}]
    }))
    writeFileSync(join(projectDir,'_启动窗口.eyc'),[
      '.版本 2','.程序集 窗口程序集_启动窗口','.子程序 __启动窗口_创建完毕','.局部变量 图, 字节集',
      '标签1.调用反馈事件 (1, 2, 真)','标签1.置父窗口 (_启动窗口)',
      '_启动窗口.弹出菜单 (菜单一, , 10)','_启动窗口.取标记组件 (123)',
      '_启动窗口.置外形图片 (图, )','_启动窗口.置外形图片 (“示例.png”)',
      '_启动窗口.置托盘图标 (图, “测试”)','_启动窗口.弹出托盘菜单 (菜单一)','_启动窗口.置托盘图标 ()',
    ].join('\n'))
    const result=await compileProject({projectDir,mode:'build'})
    expect(result.success,messages.slice(-15).join('\n')).toBe(true)
    const temp=join(projectDir,'temp')
    const code=readdirSync(temp).filter(n=>n.endsWith('.cpp')).map(n=>readFileSync(join(temp,n),'utf8')).join('\n')
    for (const marker of ['ycide.feedback.', 'SetParent(', 'yc_window::tagged(', 'yc_window::shape(', 'yc_window::tray(', 'yc_window::remove(', 'SetPropW(hCtrl,L"yc.tag"', 'SetPropW(hWnd,L"yc.menu.菜单一"']) {
      expect(code.includes(marker),marker).toBe(true)
    }
    expect(code.match(/yc_window::popup\(/g)).toHaveLength(2)
  } finally { rmSync(projectDir,{recursive:true,force:true,maxRetries:5}) }
},120000)

const samples = process.env.YCIDE_CORE_SAMPLES || 'F:/Program Files (x86)/e/lib/krnln/samples'
it.skipIf(process.platform !== 'win32' || !existsSync(join(samples,'地理.edb'))).each([false,true])('用原生核心库样例核对跨位数读取及定位，数组索引参数 %s', arrayKeys => {
  const projectDir = mkdtempSync(join(tmpdir(),'yc-core-db-'))
  try {
    for(const ext of ['edb','edt']) copyFileSync(join(samples,'地理.'+ext),join(projectDir,'示例.'+ext))
    writeFileSync(join(projectDir,'测试.epp'),'# YiCode Project File\nVersion=1\nProjectName=测试\nOutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir,'启动.eyc'),[
      '.版本 2','.程序集 启动','.子程序 _启动子程序',
      '.局部变量 索引字段, 文本型, , "0"',
      '.局部变量 表结构, 字段信息, , "0"', '.局部变量 列, 字段信息',
      '列.名称 = “编号”','列.类型 = 3','加入成员 (表结构, 列)',
      '调试输出 (创建 (“新库.edb”, 表结构))',
      '打开 (“示例.edb”, “成绩”, 假)',
      '索引字段 = 取索引字段 (999)', '调试输出 (取数组成员数 (索引字段))',
      '调试输出 (取错误码 ())','调试输出 (取当前库 ())',
      '调试输出 (取记录数 ())','到首记录 ()','调试输出 (读 (1))',
      '调试输出 (读 (2))','到尾记录 ()','调试输出 (取记录号 ())', '调试输出 (求和 (读 (2)))','调试输出 (取记录号 ())','到首记录 ()',
      '调试输出 (查找 (取记录号 () = 2))','调试输出 (取记录号 ())',
      '调试输出 (计算数目 (取记录号 () > 1))',
      '调试输出 (复制记录 (“部分.edb”, 取记录号 () > 1, “学号”))',
      '调试输出 (计算排序 (“排序.edb”, 读 (2)))',
      '加入成员 (索引字段, “学号”, “期中成绩”)',
      arrayKeys?'调试输出 (新建索引 (“测试.edx”, , , , 索引字段))':'调试输出 (新建索引 (“测试.edx”, , , , “学号”, “期中成绩”))',
      '索引字段 = 取索引字段 (1)', '索引字段 = 复制易包常量 (索引字段)','调试输出 (复制易包常量 (索引字段 [1]))','调试输出 (索引字段 [2])','关闭 (“成绩”)',
      '打开 (“部分.edb”, “部分”)','调试输出 (取记录数 ())','调试输出 (取字段数 ())','关闭 (“部分”)',
      '打开 (“排序.edb”)','调试输出 (取记录数 ())','到首记录 ()','调试输出 (读 (2))',
      '调试输出 (取平均值 (读 (2), 取记录号 () > 1))','调试输出 (取最大值 (读 (2)))',
      '调试输出 (取记录号 ())','调试输出 (取最小值 (读 (2)))','调试输出 (取记录号 ())',
      '调试输出 (替换 (取记录号 () = 2, “期中成绩”, 77))','调试输出 (取记录号 ())',
      '调试输出 (读 (2))','跳过 (1)','调试输出 (读 (2))',
    ].join('\n'))
    const result=buildNativeProject({projectDir})
    expect(result.error).toBeUndefined()
    const run=spawnSync(result.outputFile,[],{cwd:projectDir,timeout:10000,encoding:'utf8',windowsHide:true})
    expect(run.status,run.stderr).toBe(0)
    expect(run.stdout.replace(/\r/g,'')).toBe('* 真\n* 0\n* 0\n* 成绩\n* 3\n* 010101\n* 98\n* 3\n* 176\n* 3\n* 真\n* 2\n* 2\n* 真\n* 真\n* 真\n* 学号\n* 期中成绩\n* 2\n* 1\n* 3\n* 0\n* 88\n* 98\n* 3\n* 0\n* 1\n* 真\n* 1\n* 0\n* 77\n')
  } finally {
    rmSync(projectDir,{recursive:true,force:true,maxRetries:5})
  }
})

it.skipIf(process.platform !== 'win32' || !hasLocalZig || !existsSync(join(samples,'地理.edb')))('Zig 编译使用同一核心库读取样例并处理配置项', async () => {
  const { setRuntimeEnv } = await import('../../src/main/runtimeEnv')
  const { setCompilerHost, compileProject } = await import('../../src/main/compiler')
  const projectDir = mkdtempSync(join(tmpdir(),'yc-zig-db-'))
  const messages: string[] = []
  try {
    setRuntimeEnv({appPath:process.cwd(),isPackaged:false,userDataPath:projectDir,appVersion:'test'})
    setCompilerHost({emitOutput:m=>messages.push(m.text),requestFocusIdeWindow:()=>{},notifyProcessExit:()=>{},openPathExternally:async()=>{}})
    for(const ext of ['edb','edt']) copyFileSync(join(samples,'地理.'+ext),join(projectDir,'示例.'+ext))
    writeFileSync(join(projectDir,'测试.epp'),'ProjectName=测试\nOutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|0\n')
    writeFileSync(join(projectDir,'启动.eyc'),[
      '.版本 2','.程序集 启动','.子程序 _启动子程序',
      '.局部变量 字典, 对象', '.局部变量 源, 数据源', '.局部变量 密码, 文本型',
      '源.初始尺寸 (3, 4)', '源.置文本 (2, 3, “test”)',
      '标准输出 (0, 源.取文本 (2, 3) ＋ #换行符)',
      '字典.创建 (“Scripting.Dictionary”)',
      '字典.方法 (“Add”, “key”, “value”)',
      '标准输出 (0, 字典.读文本属性 (“Item”, “key”) ＋ #换行符)',
      '打开 (“示例.edb”, “成绩”, 真)', '到首记录 ()',
      '标准输出 (0, 取当前库 () ＋ “=” ＋ 到文本 (读 (1)) ＋ #换行符)',
      '标准输出 (0, 到文本 (求和 (读 (2))) ＋ #换行符)',
      '.如果真 (假)','密码输入框 (密码, 0)','.如果真结束',
      '关闭 (“成绩”)', '同步播放MP3 (“missing.mp3”, 50)', '播放MP3 (1, “missing.mp3”)','停止播放 ()',
      '写配置项 (“测试.ini”, “test”, “id”, “abc”)',
      '标准输出 (0, 读配置项 (“测试.ini”, “test”, “id”, “fail”))',
    ].join('\n'))
    const result=await compileProject({projectDir,mode:'build'})
    expect(result.success,messages.slice(-12).join('\n')).toBe(true)
    const run=spawnSync(result.outputFile,[],{cwd:projectDir,timeout:10000,encoding:'utf8',windowsHide:true})
    expect(run.status,run.stderr).toBe(0)
    expect(run.stdout.replace(/\r/g,'')).toContain('test\nvalue\n成绩=010101\n176\nabc')
  } finally {
    rmSync(projectDir,{recursive:true,force:true,maxRetries:5})
  }
},180000)
