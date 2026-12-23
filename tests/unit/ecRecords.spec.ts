import { describe, expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { parseDateLiteral } from '../../src/main/transpiler/parser'
import { sourceModule } from '../../src/main/sourceModule'
import { inspectModule } from '../../src/main/modules'

const folder='易语言模块和源码'
const ec=existsSync(folder)&&readdirSync(folder,{recursive:true,encoding:'utf8'}).find(name=>name.endsWith('精易模块[v10.3.5].ec'))

function run(arch:'x86'|'x64',body:string,records='',modulePath='',compileOnly=false,dll=''){
  const projectDir=mkdtempSync(join(tmpdir(),'yc-record-'))
  try {
    const project=['OutputType=Console','Platform='+arch,'File=EYC|启动.eyc|1']
    if(dll){
      writeFileSync(join(projectDir,'本机.ell'),dll)
      project.push('File=ELL|本机.ell|1')
    }
    if(records){
      writeFileSync(join(projectDir,'结构.edt'),'.版本 2\n'+records)
      project.push('File=EDT|结构.edt|1')
    }
    if(modulePath){
      const name=basename(modulePath)
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(modulePath,join(projectDir,'modules',name))
      project.push('Module=modules/'+name)
    }
    writeFileSync(join(projectDir,'例程.epp'),project.join('\n')+'\n')
    writeFileSync(join(projectDir,'启动.eyc'),'.版本 2\n.程序集 主程序\n.子程序 _启动子程序\n'+body+'\n')
    const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
    expect(result.error).toBeUndefined()
    const pe=readFileSync(result.outputFile)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    if(compileOnly)return ''
    const child=spawnSync(result.outputFile,[],{encoding:'utf8',cwd:projectDir,windowsHide:true,timeout:8000})
    expect(child.error).toBeUndefined()
    expect(child.status,child.stderr).toBe(0)
    return child.stdout
  } finally {
    rmSync(projectDir,{recursive:true,force:true})
  }
}

it('日期字面量只放宽到三位年份，保留下限和日期有效性检查',()=>{
  expect(parseDateLiteral('[100年1月1日]')).toBe(-657434)
  expect(parseDateLiteral('[099年1月1日]')).toBeUndefined()
  expect(parseDateLiteral('[100年2月29日]')).toBeUndefined()
})

describe.skipIf(process.platform!=='win32')('原生结构数组和成品模块',()=>{
  for(const arch of ['x86','x64'] as const){
    it.skipIf(!ec)(arch+' 同一成品模块链接系统与进程音量和文件对话框',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      // Verify linkage without displaying interactive UI or changing any volume.
      run(arch,`.局部变量 控制, 类_系统音量
.局部变量 对话框, 类_通用对话框
.局部变量 结果, 字节集, , "0"
.局部变量 选中, 整数型
.局部变量 文件, 文本型
.局部变量 字体信息, 字体
控制.设置音量 (0, )
控制.静音 (假)
音量_设置当前程序音量 (0)
音量_设置当前程序静音 (假)
文件 = 对话框.打开文件 (真, , “例子.txt”, , , , , , , )
字体信息 = 对话框.选择字体 (“宋体”, 12, , , , , )
文件 = 目录_浏览 (“选择文件夹”, 假, , 真, 真, )
OpenWindowsDlg (真, 假, 假, , , , , 结果, , 1, 选中)`,'',join(folder,ec),true)
      const out=run(arch,`.局部变量 控制, 类_系统音量
标准输出 (, 控制.获取音量 (), “|”, 控制.是否静音 (), “|”, 音量_取当前程序音量 (), “|”, 音量_当前程序是否静音 ())`,'',join(folder,ec))
      // -1 is documented for machines without an audio endpoint.
      expect(out).toMatch(/^(-1|[0-9]{1,2}|100)\|[真假]\|(-1|[0-9]{1,2}|100)\|[真假]$/)
    },20000)

    it.skipIf(!ec)(arch+' 查询关联程序和拒绝无效路径无需打开界面',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 列表, 字节集, , "0"
.局部变量 关联程序, 字节集
.局部变量 文件, WIN32_FIND_DATAW
.局部变量 结果, 字节集
.局部变量 备注, 字节集
结果 = 系统_取桌面快捷方式W ({}, 文件, , , , , , 备注)
标准输出 (, 取字节集长度 (结果), “|”, 文件.dwFileAttributes, “|”, 取字节集长度 (备注), “|”)
关联程序 = 文件_取关联W ({46,0,116,0,120,0,116,0,0,0}, )
标准输出 (, 取字节集长度 (关联程序), “|”, 取字节集长度 (文件_取关联W ({}, )), “|”, 目录_打开虚拟文件夹 (-1), “|”, 文件_定位多个W ({}, 列表))`,'',join(folder,ec))
      // .txt can be unassigned. A returned path must use whole UTF-16 units.
      const fields=out.split('|')
      expect(fields.slice(0,3)).toEqual(['0','0','0'])
      expect(Number(fields[3])%2).toBe(0)
      expect(fields.slice(4)).toEqual(['0','假','假'])
    },20000)

    it.skipIf(!ec)(arch+' 本机显卡记录数量与数组长度一致',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 显卡, 精易_显卡信息, , "0"
.局部变量 数量, 整数型
.局部变量 i, 整数型
数量 = 系统_取显卡信息列表 (显卡)
标准输出 (, 数量, “|”, 取数组成员数 (显卡))
.计次循环首 (数量, i)
标准输出 (, “|”, 到文本 (显卡[i].内存大小))
.计次循环尾 ()`,'',join(folder,ec))
      const [count,length,...bytes]=out.split('|')
      expect(length).toBe(count)
      expect(bytes).toHaveLength(Number(count))
      for(const size of bytes)expect(size).toMatch(/^\d+$/)
    },20000)

    it.skipIf(!ec)(arch+' 磁盘名称及更新编号列表支持计数和精确筛选',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 磁盘, 类_磁盘信息
.局部变量 名称, 文本型, , "0"
.局部变量 编号, 文本型, , "0"
.局部变量 数量, 整数型
.局部变量 查找, 文本型
数量 = 磁盘.枚举硬盘 (名称)
标准输出 (, 数量, “|”, 取数组成员数 (名称), “|”, 磁盘.枚举硬盘 ())
数量 = 系统_遍历修复补丁ID (编号, )
标准输出 (, “|”, 数量, “|”, 取数组成员数 (编号))
.如果真 (数量 > 0)
查找 = 编号[1]
标准输出 (, “|”, 系统_遍历修复补丁ID (编号, 查找), “|”, 编号[1] = 查找)
.如果真结束
标准输出 (, “|”, 系统_遍历修复补丁ID (编号, “invalid-id”), “|”, 取数组成员数 (编号))`,'',join(folder,ec))
      const [count,length,optional,updates,total,...rest]=out.split('|')
      expect(length).toBe(count)
      expect(optional).toBe(count)
      expect(total).toBe(updates)
      if(Number(updates)>0){
        expect(Number(rest.shift())).toBeGreaterThan(0)
        expect(rest.shift()).toBe('真')
      }
      expect(rest).toEqual(['0','0'])
    },25000)

    it.skipIf(!ec)(arch+' 查询本地服务元数据时能处理未知服务和空名称',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 服务, 类_系统服务
标准输出 (, 取文本长度 (服务.取服务描述 (“yc_unsupported_missing”)), “|”, 取文本长度 (服务.取显示名称 (“”)))`,'',join(folder,ec))
      expect(out).toBe('0|0')
    },20000)

    it.skipIf(!ec)(arch+' 本机电话簿只查询条目数量、索引和名称是否匹配',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 本地, ADSL拨号类
.局部变量 名称, 文本型, , "0"
.局部变量 数量, 整数型
.局部变量 首项, 文本型
数量 = 本地.取连接数量 ()
首项 = 本地.取连接名称 (1, 名称)
标准输出 (, 数量, “|”, 取数组成员数 (名称), “|”, 本地.连接是否存在 (“yc-test-nonexistent-672e9e24”), “|”, 本地.取连接名称 (0, 名称) = “”, “|”, 本地.取连接名称 (11, ) = “”, “|”, 首项 = 本地.取连接名称 (1, ))`,'',join(folder,ec))
      const [count,length,...checks]=out.split('|')
      expect(count).toMatch(/^\d+$/)
      expect(length).toBe(count)
      expect(checks).toEqual(['假','真','真','真'])
    },20000)

    it.skipIf(!ec)(arch+' 原生查询服务列表和指定条目，避免输出服务配置',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const result=run(arch,`.局部变量 查询, 类_系统服务
.局部变量 表, 精易_系统服务列表, , "0"
.局部变量 扩展, 精易_系统服务列表Ex, , "0"
.局部变量 条目, 精易_系统服务列表Ex
.局部变量 数量, 整数型
数量 = 查询.枚举服务 (3, 表)
标准输出 (, 数量 > 0 且 数量 = 取数组成员数 (表))
数量 = 查询.枚举服务Ex (3, 扩展)
标准输出 (, “|”, 数量 > 0 且 数量 = 取数组成员数 (扩展))
查询.取指定服务信息 (“Spooler”, 3, 条目)
标准输出 (, “|”, 条目.显示名称 = 查询.取显示名称 (“Spooler”), “|”, 条目.描述 = 查询.取服务描述 (“Spooler”), “|”, 条目.服务名称 = “” 或 条目.启动类型 != “”)
数量 = 查询.枚举服务Ex (-1, 扩展)
标准输出 (, “|”, 数量, “|”, 取数组成员数 (扩展))`,'',join(folder,ec))
      expect(result).toBe('真|真|真|真|真|0|0')
    },20000)

    it.skipIf(!ec)(arch+' 只读查询本地磁盘型号并拒绝非法索引',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const result=run(arch,`.局部变量 设备, 精易_磁盘信息
.局部变量 成功, 逻辑型
成功 = 系统_取磁盘信息 (, 设备)
标准输出 (, 成功 = 假 或 设备.型号 != “” 或 设备.固件版本 != “”, “|”, 系统_取磁盘信息 (-1, 设备))`,'',join(folder,ec))
      expect(result).toBe('真|假')
    },20000)

    it.skipIf(!ec)(arch+' 读取本机适配器时核对字段与可选输出，不记录网络配置',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const result=run(arch,`.局部变量 基本, 精易_网卡信息, , "0"
.局部变量 扩展, 精易_网卡信息_彗星, , "0"
.局部变量 配置, 精易_网络适配器配置, , "0"
.局部变量 个数, 整数型
.局部变量 一致, 逻辑型
个数 = 系统_取网卡信息 (基本)
标准输出 (, 个数 = 取数组成员数 (基本))
个数 = 系统_取网卡信息_彗星版 (扩展)
一致 = 个数 = 取数组成员数 (扩展)
.如果真 (个数 > 0 且 取数组成员数 (基本) > 0)
一致 = 一致 且 扩展[1].网卡描述 = 基本[1].名称 且 扩展[1].MAC地址 = 基本[1].Mac
.如果真结束
个数 = 系统_取网络适配器配置 (配置)
标准输出 (, “|”, 一致, “|”, 个数 = 取数组成员数 (配置), “|”, 个数 = 系统_取网络适配器配置 ())`,'',join(folder,ec))
      expect(result).toBe('真|真|真|真')
    },20000)

    it.skipIf(!ec)(arch+' 本机网卡地址仅接受当前配置的 IPv4，输出中不包含地址',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const result=run(arch,`.局部变量 基本, 精易_网卡信息, , "0"
.局部变量 个数, 整数型
.局部变量 序号, 整数型
.局部变量 检查数, 整数型
.局部变量 地址, 文本型
.局部变量 匹配, 整数型
地址 = 系统_取MAC地址 ()
标准输出 (, 地址 = “” 或 取文本长度 (地址) = 17, “|”, 地址 = 系统_取MAC地址 (“”), “|”, 系统_取MAC地址 (“invalid”) = “”)
个数 = 系统_取网卡信息 (基本)
.计次循环首 (个数, 序号)
.如果真 (基本[序号].Ip != “0.0.0.0” 且 基本[序号].Ip != “” 且 取文本长度 (基本[序号].Mac) = 17)
检查数 = 检查数 + 1
.如果真 (系统_取MAC地址 (基本[序号].Ip) = 子文本替换 (基本[序号].Mac, “-”, “:”, , , 真))
匹配 = 匹配 + 1
.如果真结束
.如果真结束
.计次循环尾 ()
标准输出 (, “|”, 检查数 = 匹配)`,'',join(folder,ec))
      expect(result).toBe('真|真|真|真')
    },20000)

    it.skipIf(!ec)(arch+' 只验证本进程版本、工作集与长整数引用的原子加法',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const result=run(arch,`.局部变量 本程序, 整数型
.局部变量 主要, 整数型
.局部变量 次要, 整数型
.局部变量 版本, 短整数型
.局部变量 数值, 长整数型
.局部变量 旧值, 长整数型
.局部变量 和, 长整数型
.局部变量 数组, 长整数型, , "2"
本程序 = 取本程序编号 ()
主要 = -1
次要 = -1
标准输出 (, 进程_ID是否有效 (本程序), “|”, 进程_ID是否有效 (0), “|”, 进程_取系统版本 (本程序, 主要, 次要, 版本))
标准输出 (, “|”, 主要 > 0, “|”, 次要 >= 0, “|”, 版本 != 0, “|”, 进程_取系统版本 (), “|”, 进程_取系统版本 (-1))
标准输出 (, “|”, 进程_内存使用 (本程序, 0) > 4096, “|”, 进程_内存使用 (本程序) > 4, “|”, 进程_内存使用 (本程序, 2) > 0, “|”, 进程_取内存占用 (本程序) > 0, “|”, 进程_取内存占用 (0) = 0)
数值 = 到长整数 (2147483647)
旧值 = 数值
和 = InterlockedAddNoFence64 (数值, 到长整数 (5))
标准输出 (, “|”, 数值 = 和, “|”, 旧值 = 2147483647, “|”, 和 > 2147483647)
和 = InterlockedAddNoFence64 (数值, 到长整数 (-8))
标准输出 (, “|”, 数值 = 和, “|”, 和 = 2147483644)
和 = InterlockedAddNoFence64 (数组[2], 到长整数 (-77))
标准输出 (, “|”, 和 = -77, “|”, 数组[2] = -77, “|”, 数组[1] = 0)`,'',join(folder,ec),false,`.版本 2
.DLL命令 取本程序编号, 整数型, kernel32.dll, GetCurrentProcessId
`)
      expect(result).toBe('真|假|真|真|真|真|真|假|真|真|真|真|真|真|真|真|真|真|真|真|真')
    },20000)

    it(arch+' 三位年份与补零的日期一致',()=>{
      expect(run(arch,`.局部变量 日, 日期时间型
日 = [100年01月01日]
标准输出 (, 取年份 (日), “|”, 日 = [0100年1月1日], “|”, 取年份 ([999年12月31日]))`)).toBe('100|真|999')
    },20000)

    it.skipIf(!ec)(arch+' 在未连接状态下从成品模块返回公元 100 年',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      expect(run(arch,`.局部变量 对象, 类_FTP
.局部变量 时间, 日期时间型
时间 = 对象.文件取时间 (“”, )
标准输出 (, 取年份 (时间), “|”, 取月份 (时间), “|”, 取日 (时间))
标准输出 (, “|”, 对象.目录取属性 (“/fixture”, ), “|”, 对象.目录是否存在 (“/fixture”, ), “|”, 对象.目录上传 (“missing-folder”, “/fixture”, ), “|”, 对象.目录取时间 (“/fixture”, ) = 对象.目录取时间 (“/fixture”, 真))`,'',join(folder,ec))).toBe('100|1|1|0|假|假|真')
    },20000)

    it(arch+' 复制并删除嵌套行、追加自身以及非对齐读取',()=>{
      const out=run(arch,`.局部变量 容器, 表, , "2"
.局部变量 集合, 条目, , "0"
.局部变量 行, 条目
.局部变量 数据, 字节集
行.名称 = “A”
行.值 = 1
加入成员 (容器[1].内容, 行)
行.名称 = “B”
行.值 = 2
加入成员 (容器[1].内容, 行)
加入成员 (容器[2].内容, 容器[1].内容[2])
删除成员 (容器[1].内容, 1, )
集合 = 容器[1].内容
加入成员 (集合, 集合)
标准输出 (, 容器[2].内容[1].名称, “|”, 集合[2].值, “|”, 取数组成员数 (集合))
数据 = 到字节集 (“中文”) + {0, 255}
标准输出 (, “|”, 到文本 (数据), “|”, 取字节集长度 (数据), “|”, 取文本长度 (到文本 ({0, 65})))
数据 = {255, 4, 0, 0, 0, 255, 255}
标准输出 (, “|”, 取字节集数据 (数据, #整数型, 2), “|”, 取字节集数据 (数据, #短整数型, 6))`,
      `.数据类型 条目
.成员 名称, 文本型
.成员 值, 整数型
.数据类型 表
.成员 内容, 条目, , "0"`)
      expect(out).toBe('B|2|2|中文|8|0|4|-1')
    },20000)

    it.skipIf(!ec)(arch+' 仅引用精易成品模块完成扩容、删除、配置项导出和时区回写',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 表, HashMap_StrInt
.局部变量 i, 整数型
.局部变量 配置, 类_内存配置项
.局部变量 项, 配置项数据, , "0"
.局部变量 系统, 类_系统信息
.计次循环首 (80, i)
表.加入 (到文本 (i), i + 100, )
.计次循环尾 ()
标准输出 (, 表.取值 (“1”, ), “|”, 表.取值 (“75”, ), “|”)
表.删除 (“1”)
标准输出 (, 表.取值 (“1”, ), “|”, 表.取值 (“80”, ))
配置.写配置项 (“甲”, “A”, “x”)
配置.写配置项 (“甲”, “B”, “y”)
配置.删除配置项 (“甲”, “A”)
标准输出 (, “|”, 配置.读配置项 (“甲”, “B”, ), “|”, 配置.取所有配置项 (“甲”, 项), “|”, 项[1].配置项名称)
标准输出 (, “|”, 系统_取时区 (), “|”, 系统.取时区 ())`,'',join(folder,ec))
      const result=out.split('|')
      expect(result.slice(0,7)).toEqual(['101','175','0','180','y','1','B'])
      expect(result[7].length).toBeGreaterThan(0)
      expect(result[8]).toBe(result[7])
    },20000)
  }
})

const textDriver='Microsoft Text Driver (*.txt; *.csv)'
const hasTextDriver=process.platform==='win32'&&spawnSync('reg.exe',
  ['query','HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\'+textDriver,'/reg:32','/v','Driver'],{windowsHide:true}).status===0

describe.skipIf(!ec||process.platform!=='win32')('精易成品模块的 ODBC 数据读取',()=>{
  it('只检查原始方法依赖，拒绝把原始句柄和安全连接编号混用',()=>{
    if(!ec)throw Error('缺少精易成品模块')
    const module=inspectModule(basename(ec),readFileSync(join(folder,ec)))
    if(!module.source)throw Error('模块缺少声明')
    const index=sourceModule(module.source,'_ycModule1_',module.bodies)
    function resolveMethods(...names:string[]){
      index.select('类_ODBC数据库')
      for(const name of names)index.useMethod(name)
      const files=new Map<string,string>()
      index.emit(files,new Map())
      return [...files.values()].join('\n')
    }
    for(const legacy of ['枚举SQL服务器','枚举SQL数据库']){
      expect(resolveMethods(legacy)).not.toContain('__ycDb')
      expect(()=>resolveMethods(legacy,'读文本')).toThrow('不能混用')
    }
    expect(resolveMethods('读文本')).toContain('__ycDbText')
  })
  for(const arch of ['x86','x64'] as const){
    it(arch+' 设取连接超时，未连接和失效句柄返回类型正确的空值',()=>{
      if(!ec)throw Error('缺少精易成品模块')
      const out=run(arch,`.局部变量 库, 类_ODBC数据库
.局部变量 集, 整数型
.局部变量 错误, 文本型
.局部变量 描述, 文本型
标准输出 (, 库.设超时时间 (7), “|”, 库.取超时时间 (), “|”, 库.查询 (“select 1”, ), “|”, 库.取记录数 (“[demo.csv]”, ))
集 = -1
标准输出 (, “|”, 库.读字段文本 (集, “Label”), “|”, 取字节集长度 (库.读字段字节集 (集, “Payload”)), “|”, 库.读字段整数 (集, “ID”), “|”, 到文本 (库.读字段单精度 (集, “Rate”)), “|”, 到文本 (库.读字段双精度 (集, “Total”)))
标准输出 (, “|”, 库.读文本 (集, 0), “|”, 取字节集长度 (库.读字节集 (集, 1)), “|”, 库.读整数 (集, 2), “|”, 到文本 (库.读单精度 (集, 3)), “|”, 到文本 (库.读双精度 (集, 4)), “|”, 库.释放记录集 (集))`,'',join(folder,ec))
      expect(out).toBe('真|7|0|0||0|0|0|0||0|0|0|0|假')
    },20000)
  }

  it.skipIf(!hasTextDriver)('x86 本地只读 Text ODBC 按字段名和序号读取两行',()=>{
    if(!ec)throw Error('缺少精易成品模块')
    const db=mkdtempSync(join(tmpdir(),'yc-odbc-'))
    try{
      writeFileSync(join(db,'demo.csv'),'ID,Label,Rate,Total,Payload\r\n14,hello,1.25,8.875,41004243\r\n25,second,2.5,9.375,44004546\r\n')
      writeFileSync(join(db,'schema.ini'),[
        '[demo.csv]','ColNameHeader=True','Format=CSVDelimited','DecimalSymbol=.','MaxScanRows=0',
        'Col1=ID Long','Col2=Label Text Width 48','Col3=Rate Single','Col4=Total Double','Col5=Payload Text Width 48',''
      ].join('\r\n'))
      const output=run('x86',`.局部变量 库, 类_ODBC数据库
.局部变量 集, 整数型
.局部变量 错误, 文本型
.局部变量 描述, 文本型
标准输出 (, 库.设超时时间 (5), “|”, 库.取超时时间 (), “|”)
.如果真 (库.连接 (“Driver={${textDriver}};DBQ=${db};ReadOnly=1;Extensions=csv;”) = 假)
标准输出 (, “连接失败”, 库.取最后错误 (错误, 描述), 错误, 描述)
返回 ()
.如果真结束
标准输出 (, 库.取记录数 (“[demo.csv]”, ), “|”)
集 = 库.查询 (“select * from [demo.csv] order by ID”, )
标准输出 (, 库.取字段数 (集), “|”, 库.取字段名 (集, 1), “|”, 库.到下一条 (集), “|”)
标准输出 (, 库.读字段整数 (集, “ID”), “|”, 库.读字段文本 (集, “Label”), “|”, 到文本 (库.读字段单精度 (集, “Rate”)), “|”, 到文本 (库.读字段双精度 (集, “Total”)), “|”, 库.读字段字节集 (集, “Payload”) = 到字节集 (“41004243”), “|”)
标准输出 (, 库.到下一条 (集), “|”, 库.读整数 (集, 0), “|”, 库.读文本 (集, 1), “|”, 到文本 (库.读单精度 (集, 2)), “|”, 到文本 (库.读双精度 (集, 3)), “|”, 库.读字节集 (集, 4) = 到字节集 (“44004546”), “|”, 库.到下一条 (集), “|”, 库.释放记录集 (集), “|”, 库.到下一条 (集), “|”, 库.关闭 ())`,'',join(folder,ec))
      expect(output).toBe('真|5|2|5|Label|真|14|hello|1.25|8.875|真|真|25|second|2.5|9.375|真|假|真|假|真')
    }finally{
      rmSync(db,{recursive:true,force:true})
    }
  },20000)
})
