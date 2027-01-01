import { afterEach, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { readListViewProperties } from '../../src/main/eproject/listViewProperties'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { readNativeWindow } from '../../src/main/compilers/native/windowModel'
import { listViewColumns, listViewType } from '../../src/shared/listView'

const columns = [
  {title:'编号',width:80,align:0,image:-1,right:false},
  {title:'名称',width:135,align:1,image:-1,right:false},
  {title:'数量',width:75,align:2,image:-1,right:false},
]
const controls = [0,1,2,3,4,5].map(i=>({
  id:'ctrl'+i, name:'清单'+i, libraryId:'iext', type:i===2?'ListView':'超级列表框', typeId:i>=2?undefined:'ListView',
  left:12+i%2*335,top:12+Math.floor(i/2)*128,width:319,height:115,
  properties:{
    文本颜色:255,背景颜色:0xf6fff5,文本背景色:0xffff,是否有检查框:i!==5,显示表格线:i!==5,整行选择:i!==5,
    表列可拖动:true,单一选择:i===5,始终显示选择项:true,无表头:i===5,
    ...(i!==4?{类型:i===5?3:i}:{}),
    ...(i===2?{字体:JSON.stringify({name:'Consolas',size:18,bold:true,underline:true})}:{}),
    ...(i===3||i===4?{列:columns}:{}),
    ...(i===5?{报表列:JSON.stringify(columns.slice(0,2))}:{}),
  },
}))
const form = {name:'_启动窗口',title:'清单',width:690,height:465,sourceFile:'_启动窗口.eyc',controls}

it('导入 iext v1 的视图、颜色、开关和多字节列名，截断记录不产生半列',()=>{
  const column = Buffer.alloc(18)
  column.writeInt32LE(-1,1)
  column.writeInt32LE(2,5)
  column.writeInt32LE(75,9)
  Buffer.from('cafdc1bf','hex').copy(column,13) // GBK 数量
  const data = Buffer.alloc(116+4+column.length)
  data.writeInt32LE(1,0)
  data.writeInt32LE(255,8)
  data.writeInt32LE(3,20)
  data.writeInt32LE(1,48)
  data.writeInt32LE(1,80)
  data.writeUInt32LE(4,100) // 非空字体块
  data.writeUInt32LE(column.length,116)
  column.copy(data,120)
  expect(readListViewProperties(data)).toMatchObject({类型:3,文本颜色:255,显示表格线:true,是否有检查框:true,列:[columns[2]]})
  data.writeInt32LE(0,20)
  expect(listViewType(readListViewProperties(data))).toBe(0)
  expect(readListViewProperties(data.subarray(0,-1))).not.toHaveProperty('列')
  data.writeUInt32LE(0xffffffff,100)
  expect(readListViewProperties(data)).not.toHaveProperty('列')
  expect(readListViewProperties(Buffer.alloc(20))).toEqual({})
})

it('保留显式大图标类型，兼容旧报表列和缺失类型，并限定 iext 身份',()=>{
  expect(listViewType({类型:0,列:columns})).toBe(0)
  expect(listViewType({列:columns})).toBe(3)
  expect(listViewType({报表列:JSON.stringify(columns)})).toBe(3)
  expect(listViewColumns({列:columns,报表列:'invalid'})).toEqual(columns)
  expect(listViewColumns({报表列:[{title:'隐藏',width:0}]})).toEqual([{title:'隐藏',width:0,image:-1,right:false,align:0}])
  const result = readNativeWindow('test.efw', JSON.stringify(form))
  expect(result.controls.map(c=>c.adapter!.style&3)).toEqual([0,2,3,1,1,1])
  expect(result.controls[2].adapter?.type).toBe('超级列表框')
  expect(result.controls[5].librarySettings?.列).toEqual(columns.slice(0,2))
  expect(()=>readNativeWindow('test.efw', JSON.stringify({controls:[{...controls[2],libraryId:'other'}]}))).toThrow(/暂不支持/)
  expect(()=>readNativeWindow('test.efw', JSON.stringify({controls:[{...controls[3],properties:{列:[{}]}}]}))).toThrow(/列定义无效/)
  expect(()=>readNativeWindow('test.efw', JSON.stringify({controls:[{...controls[3],properties:{报表列:'invalid'}}]}))).toThrow(/清单3.*列定义无效/)
  expect(listViewColumns({报表列:'[]',列:columns})).toEqual([])
})

const canRun = process.platform==='win32' && process.arch==='x64'
let dir: string | undefined
afterEach(async () => {
  if (dir) await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150})
  dir=undefined
})

type Check = [string,string|number]

function verifyWindow(arch: 'x86'|'x64', windowForm: object, source: string, checks: Check[]): void {
  const projectDir = dir = mkdtempSync(join(tmpdir(),'ycide-native-list-'))
  copyFileSync('tests/fixtures/native-window/原生窗口.epp',join(projectDir,'清单.epp'))
  writeFileSync(join(projectDir,'_启动窗口.efw'),JSON.stringify(windowForm))
  writeFileSync(join(projectDir,'_启动窗口.eyc'),source)
  for (const staticLink of [false,true]) {
    const result = buildNativeProject({projectDir,arch,mode:'compile',target:{outputType:'WindowsApp',staticLink}})
    expect(result.error).toBeUndefined()
    const exe=result.outputFile, cwd=dirname(exe), data=readFileSync(exe)
    expect(data.readUInt16LE(data.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    const child=spawnSync(exe,[],{cwd,windowsHide:true,timeout:5000,encoding:'utf8'})
    expect(child.error).toBeUndefined()
    expect(child.status,child.stderr).toBe(0)
    expect(readFileSync(join(cwd,'out.txt'),'utf8').replaceAll('\0','').split('|')).toEqual(checks.map(([,value])=>String(value)))
    expect(existsSync(join(cwd,'unexpected.txt'))).toBe(false)
  }
}

const header = ['.版本 2','.支持库 iext','.程序集 窗口程序集_启动窗口']
function output(checks: Check[]): string {
  const metrics = checks.map(([expr])=>'到文本 ('+expr+')').join(' ＋ “|” ＋ ')
  return '写到文件 (“out.txt”, 到字节集 ('+metrics+'))'
}

it.skipIf(!canRun).each(['x86','x64'] as const)('%s 超级列表框普通和静态编译的读写、视图切换、检查框和列数据一致', arch=>{
  const checks: Check[] = [
    ['清单0.类型',0],['清单1.类型',1],['清单2.类型',2],['清单3.类型',3],['清单4.类型',3],['清单5.类型',3],
    ['清单0.字体.字体名称','Microsoft YaHei UI'],['清单2.字体.字体名称','Consolas'],
    ['清单2.字体.加粗','真'],['清单2.字体.下划线','真'],
    ['清单3.取列数 ()',3],['清单4.取列数 ()',3],['清单5.取列数 ()',2],['清单3.取列标题 (1)','名称'],
    ['清单3.取列宽 (2)',75],['清单3.取列对齐方式 (1)',1],['清单3.取列对齐方式 (2)',2],
    ['多选直接赋值',-1],['原选中数',2],['转单选数',1],['清单4.现行选中项',1],['清单4.取列宽 (1)',181],
    ['清单3.取表项数 ()',2],['清单3.取标题 (0, 1)','苹果'],['清单3.取当前状态图片 (0)',1],
    ['清单3.取当前状态图片 (1)',0],['清单3.现行选中项',1],['清单3.文本颜色',255],
    ['清单3.背景颜色',0xf6fff5],['清单3.文本背景色',65535],['清单3.显示表格线','真'],
    ['清单3.是否有检查框','真'],['清单5.显示表格线','假'],['清单5.是否有检查框','假'],
    ['清单3.发送信息 (4151, 0, 0)',53],['清单5.发送信息 (4151, 0, 0)',16], // LVM_GETEXTENDEDLISTVIEWSTYLE
    ['清单3.发送信息 (4140, 0, 61440)',8192], // LVM_GETITEMSTATE / LVIS_STATEIMAGEMASK
    ['清单3.发送信息 (4125, 2, 0)',75], // LVM_GETCOLUMNWIDTH
    ['清单0.取标题 (0, 0)','Alpha'],['清单0.取表项数值 (0)',42],
  ]
  const source = [...header,
    '.子程序 __启动窗口_创建完毕',
    '.局部变量 多选直接赋值, 整数型','.局部变量 原选中数, 整数型','.局部变量 转单选数, 整数型',
    '清单0.排序方式 ＝ 1','清单0.插入表项 (-1, “Beta”)','清单0.插入表项 (-1, “Alpha”, -1, 0, 0, 42)',
    '清单3.插入表项 (-1, “Beta”, -1, 1, 0, 98)','清单3.置标题 (0, 1, “苹果”)','清单3.插入表项 (-1, “Alpha”)',
    '清单3.选择表项 (1)','清单3.类型 ＝ 1','清单3.类型 ＝ 3',
    '清单3.显示表格线 ＝ 假','清单3.显示表格线 ＝ 真','清单3.是否有检查框 ＝ 假','清单3.是否有检查框 ＝ 真',
    '清单3.置状态图片 (0, 1)',
    '清单4.插入表项 (-1, “A”)','清单4.插入表项 (-1, “B”)',
    '清单4.现行选中项 ＝ 1','多选直接赋值 ＝ 清单4.现行选中项',
    '清单4.选择表项 (0)','清单4.选择表项 (1)','原选中数 ＝ 清单4.取已选择表项数 ()',
    '清单4.单一选择 ＝ 真','转单选数 ＝ 清单4.取已选择表项数 ()','清单4.现行选中项 ＝ 1',
    '清单4.发送信息 (4126, 1, 181)', // LVM_SETCOLUMNWIDTH，模拟用户拖动列宽
    '清单4.置状态图片 (0, 1)','清单4.排序方式 ＝ 1','清单4.报表列 ＝ 清单4.报表列',
    output(checks),'销毁 ()',
    '.子程序 _清单3_检查框状态被改变','.参数 索引, 整数型','.参数 状态, 整数型',
    '写到文件 (“unexpected.txt”, 到字节集 (“代码修改不应触发检查事件”))','',
  ].join('\n')
  verifyWindow(arch,form,source,checks)
},25000)

// iext v1 每条记录含主/子项标记、图片、状态、缩进、附加数值和两个以 0 结尾的 GBK 字符串。
function initialRows(): string {
  const record = (sub: boolean,title: Buffer) => {
    const entry = Buffer.alloc(19+title.length)
    entry[0] = Number(sub)
    entry.writeInt32LE(-1,1)
    entry.writeInt32LE(sub?-1:1,5)
    entry.writeInt32LE(sub?0:2,9)
    entry.writeInt32LE(sub?0:127,13)
    title.copy(entry,17)
    return entry
  }
  const rows = Buffer.concat([record(false,Buffer.from('001')),record(true,Buffer.from('c6bbb9fb','hex'))]) // 苹果
  const data = Buffer.alloc(124+rows.length)
  data.writeInt32LE(1)
  data.writeUInt32LE(rows.length,120)
  rows.copy(data,124)
  return data.toString('base64')
}

it.skipIf(!canRun).each(['x86','x64'] as const)('%s 兼容动态插列、初始子项、二进制往返和损坏记录',arch=>{
  const old = {...form,controls:[
    {...controls[0],properties:{}},
    {...controls[1],properties:{类型:0}},
    {...controls[2],properties:{类型:3,列:columns.slice(0,2),是否有检查框:true,现行选中项:0},nativeProperties:initialRows()},
  ]}
  const checks: Check[] = [
    ['清单0.类型',3],['清单0.取列数 ()',2],['清单0.取列标题 (1)','作者'],['清单1.类型',0],
    ['初始选中项',0],['清单2.取列数 ()',2],['清单2.取列宽 (1)',135],['清单2.取列对齐方式 (1)',1],
    ['清单2.取表项数 ()',1],['清单2.取标题 (0, 0)','001'],['清单2.取标题 (0, 1)','苹果'],
    ['清单2.取表项数值 (0)',127],['清单2.取当前状态图片 (0)',1],['清单2.取缩进数目 (0)',2],
  ]
  const source = [...header,
    '.子程序 __启动窗口_创建完毕','.局部变量 初始选中项, 整数型',
    '初始选中项 ＝ 清单2.现行选中项',
    '清单0.插入列 (-1, “书名”, 80)','清单0.插入列 (-1, “作者”, 100)','清单1.插入列 (-1, “标题”, 80)',
    '清单2.表项 ＝ 清单2.表项','清单2.报表列 ＝ 清单2.报表列',
    '清单2.表项 ＝ 清单2.表项 ＋ {1, 2, 3}','清单2.报表列 ＝ {1, 2, 3}',
    output(checks),'销毁 ()','',
  ].join('\n')
  verifyWindow(arch,old,source,checks)
},25000)

function independentImages(): string {
  // Windows ImageList_Write 序列化的 1×1 透明像素。即使内容相同，表头与表项也应使用独立的图片组。
  const pixel = Buffer.from('SUwBAQEABQAEAAEAAQD/////IQD//////////0JNNgAAAAAAAAA2AAAAKAAAAAQAAAACAAAAAQAgAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQk0+AAAAAAAAAD4AAAAoAAAABAAAAAIAAAABAAEAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP///wAAAAAAgAAAAA==','base64')
  const block = Buffer.alloc(12+pixel.length)
  block.writeUInt32LE(pixel.length+8)
  block.write('MITL',4)
  block.writeUInt32LE(pixel.length,8)
  pixel.copy(block,12)
  const head = Buffer.alloc(104)
  head.writeUInt32LE(1)
  return Buffer.concat([head,block,block,Buffer.alloc(12)]).toString('base64')
}

it.skipIf(!canRun).each(['x86','x64'] as const)('%s 原生控件独立图片组、标题编辑确认与拒绝、检查框同步',arch=>{
  const projectDir = dir = mkdtempSync(join(tmpdir(),'ycide-list-edit-'))
  copyFileSync('tests/fixtures/native-window/原生窗口.epp',join(projectDir,'清单.epp'))
  const reports = controls.slice(0,2).map((c,i)=>({...c,nativeProperties:i?independentImages():undefined,
    properties:{类型:3,列:columns,允许编辑:true,是否有检查框:true}}))
  const button = {id:'button',type:'按钮',name:'读取',text:'读取',left:20,top:200,width:72,height:24}
  const source = [...header,
    '.子程序 __启动窗口_创建完毕',
    '清单0.插入表项 (-1, “Alpha”)','清单1.插入表项 (-1, “Beta”)',
    '清单0.现行选中项 ＝ 0','清单1.现行选中项 ＝ 0',
    '.子程序 _清单1_结束编辑, 逻辑型','.参数 索引, 整数型',
    '写到文件 (“rejected.txt”, 到字节集 (清单1.结束编辑文本))','返回 (假)',
    '.子程序 _清单0_检查框状态被改变','.参数 索引, 整数型','.参数 状态, 整数型',
    '写到文件 (“checked.txt”, 到字节集 (到文本 (索引) ＋ “/” ＋ 到文本 (状态)))',
    '.子程序 _读取_被单击',
    '写到文件 (“result.txt”, 到字节集 (清单0.取标题 (0, 0) ＋ “|” ＋ 清单1.取标题 (0, 0) ＋ “|” ＋ 到文本 (清单0.取当前状态图片 (0))))','',
  ].join('\n')
  writeFileSync(join(projectDir,'_启动窗口.efw'),JSON.stringify({...form,controls:[...reports,button]}))
  writeFileSync(join(projectDir,'_启动窗口.eyc'),source)
  const result = buildNativeProject({projectDir,arch,mode:'compile'})
  expect(result.error).toBeUndefined()
  const probe = readFileSync('tests/fixtures/native-list-view/edit.ps1','utf8')
  const test = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(probe,'utf16le').toString('base64')],{
    cwd:projectDir,env:{...process.env,YC_LIST_TEST_EXE:result.outputFile},windowsHide:true,encoding:'utf8',timeout:18000,
  })
  expect(test.error).toBeUndefined()
  expect(test.status,test.stderr).toBe(0)
  const read = (file: string) => readFileSync(join(projectDir,file),'utf8').replaceAll('\0','')
  expect(read('result.txt')).toBe('Z|Beta|1')
  expect(read('checked.txt')).toBe('0/1')
  expect(read('rejected.txt')).toBe('R')
},25000)
