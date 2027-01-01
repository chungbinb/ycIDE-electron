import { execFileSync } from 'node:child_process'
import { utimesSync, mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { compileProject, setCompilerHost } from '../../src/main/compiler'
import { libraryManager } from '../../src/main/libraryManager'

const root = resolve(__dirname, '../..')
it.skipIf(process.platform !== 'win32' || !existsSync(join(root, 'compiler/zig/zig.exe')))('核心库数据组件回调及新增控件高级属性', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ycide-core-events-'))
  try {
    setRuntimeEnv({ appPath: root, isPackaged: false, userDataPath: dir, appVersion: 'test' })
    const errors: string[] = []
    setCompilerHost({
      emitOutput: m => { if (m.type === 'error' || m.text.includes('未解析事件绑定')) errors.push(m.text) },
      requestFocusIdeWindow: () => {}, notifyProcessExit: () => {}, openPathExternally: async () => '',
    })
    libraryManager.getList()

    const font = JSON.stringify({name:'Arial',size:15,bold:true})
    const props:Record<string,Record<string,unknown>> = {
      进度条:{}, 表格:{数据源:'数据源1',缩放比:125,允许粘贴扩展:true}, 数据源:{允许添加:true,允许删除:true},
      驱动器框:{类型:2,驱动器:dir[0],文本颜色:123456,背景颜色:123457,字体:font},
      目录框:{目录:dir,边框:5,背景颜色:123458,字体:font},
      文件框:{目录:dir,通配符:'*.txt;*.md',被选择文件:'a.txt;b.md',允许选择多项:true,
        通常:true,存档:true,只读:true,系统:false,隐藏:false,最小日期:'2024-01-01',最大日期:'2024-01-31',
        边框:5,文本颜色:123459,背景颜色:123460,字体:font},
      颜色选择器:{颜色:197121,允许透明:true}, 调节器:{方向:1,热点跟踪:true},
      端口:{端口号:8,波特率:19200,数据位数:7,停止位数:2,等待时间:300,流控制方案:5,事件字符:'X',自动启动:false}
    }
    mkdirSync(join(dir,'folder'))
    for(const name of ['a.txt','b.md','c.log','old.txt','late.md']){
      const file=join(dir,name)
      writeFileSync(file,'')
      const date = new Date(2024,0, name==='old.txt'?0:name==='late.md'?32:name==='a.txt'?1:31,12)
      utimesSync(file,date,date)
    }
    const controls = Object.keys(props).map((type,i)=>({
      id:'ctrl_'+i,libraryId:'krnln',type,typeId:libraryManager.getAllWindowUnits().find(u=>u.isCore&&u.name===type)!.englishName,
      name:type+'1',left:0,top:i*32,width:240,height:type==='表格'?100:30,visible:true,enabled:true,properties:props[type]
    }))
    writeFileSync(join(dir, 'p.epp'), ['# YiCode Project File','Version=1','ProjectName=CoreEvents','OutputType=WindowsApp','Platform=windows',
      'File=EFW|_启动窗口.efw|1','File=EYC|_启动窗口.eyc|0',''].join('\n'))
    writeFileSync(join(dir, '_启动窗口.efw'), JSON.stringify({ name: '_启动窗口', title: 'CoreEvents', width: 500, height: 320, sourceFile: '_启动窗口.eyc', controls }))
    writeFileSync(join(dir, '_启动窗口.eyc'), ['.版本 2', '.程序集 窗口程序集_启动窗口', '', '.子程序 __启动窗口_创建完毕',

      '数据源1.初始尺寸 (3, 2)', '表格1.数据源 ＝ 数据源1','表格1.宽度 ＝ 表格1.宽度',
      '表格1.缩放比 ＝ 表格1.缩放比 ＋ 1','端口1.事件字符 ＝ “Q”','数据源1.只读 ＝ 真','数据源1.允许添加 ＝ 数据源1.允许删除','数据源1.只读 ＝ 假', '驱动器框1.驱动器 ＝ 驱动器框1.驱动器','驱动器框1.类型 ＝ 驱动器框1.类型',
      '目录框1.目录 ＝ 文件框1.目录','文件框1.隐藏 ＝ 真','文件框1.隐藏 ＝ 假','文件框1.通配符 ＝ “*.txt”',
      '文件框1.通配符 ＝ “*.md;*.txt”','文件框1.被选择文件 ＝ “a.txt;b.md”','文件框1.被选择文件 ＝ 文件框1.被选择文件',
      '颜色选择器1.允许透明 ＝ 颜色选择器1.允许透明',
      ...['数据源1_当前记录改变','数据源1_添加记录','数据源1_删除记录','表格1_内容被改变','表格1_光标位置改变',
        '表格1_选择行列数改变','表格1_行高被改变','表格1_列宽被改变','表格1_尺寸被扩展','端口1_数据到达','端口1_收到信号']
        .flatMap((name,i)=>['','.子程序 _'+name,...Array.from({length:[0,0,0,4,0,0,1,1,0,1,1][i]},(_,j)=>'.参数 值'+j+', 整数型'),'进度条1.位置 ＝ '+(11+i)]),
    ].join('\n'))
    const result = await compileProject({ projectDir: dir, mode: 'compile' })
    expect(errors).toEqual([])
    expect(result.success).toBe(true)
    const main = readFileSync(join(dir, 'temp/main.cpp'), 'utf8')
    for(const code of ['123456','123457','123458','123459','123460','attachSheet','nav.attach','device->signal','device->data']) expect(main.includes(code),code).toBe(true)
    execFileSync('powershell.exe', ['-NoProfile','-ExecutionPolicy','RemoteSigned','-File',join(__dirname,'helpers/core-data-components.ps1'),result.outputFile!],
      {windowsHide:true,timeout:30000})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 120000)

it.skipIf(process.platform !== 'win32' || !existsSync(join(root,'compiler/zig/zig.exe')))('表格扩容、记录权限、串口信号与高级文件属性', () => {
  const dir=mkdtempSync(join(tmpdir(),'yc-data-runtime-'))
  try {
    const exe=join(dir,'runtime.exe')
    execFileSync(join(root,'compiler/zig/zig.exe'),['c++','-std=c++17','-target','x86_64-windows-gnu','-Ilib/krnln/include',
      'tests/unit/helpers/core-data-runtime.cpp','-luser32','-lcomctl32','-lgdi32','-lole32','-loleaut32','-lws2_32','-lcomdlg32','-lwinspool','-lshlwapi','-luuid','-o',exe],{cwd:root,windowsHide:true})
    execFileSync(exe,[],{cwd:dir,windowsHide:true,timeout:10000})
  } finally {
    rmSync(dir,{recursive:true,force:true})
  }
},120000)
