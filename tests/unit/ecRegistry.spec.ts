import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')
const key=String.raw`SOFTWARE\Microsoft\Windows NT\CurrentVersion`

it.skipIf(process.platform!=='win32'||!existsSync(file))('精易 EC 双架构只读 Windows 版本键，验证注册表读、枚举、显示和句柄路径',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-registry-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    for(const arch of ['x86','x64'] as const){
      const handle=arch==='x64'?'长整数型':'整数型'
      writeFileSync(join(projectDir,'接口.ell'),`.版本 2
.DLL命令 打开系统版本只读, 整数型, advapi32.dll, RegOpenKeyExA
.参数 根, ${handle}
.参数 子项, 文本型
.参数 保留, 整数型
.参数 访问, 整数型
.参数 结果, ${handle}, 传址
.DLL命令 关闭系统版本, 整数型, advapi32.dll, RegCloseKey
.参数 键, ${handle}
`)
      writeFileSync(join(projectDir,'主.eyc'),String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 句柄, ${handle}
.局部变量 根键, ${handle}
.局部变量 读表, 注册表操作Ex
.局部变量 常规, 注册表操作
.局部变量 路径, 文本型
.局部变量 版本信息, 注册表_键
.局部变量 键列, 注册表_键, , "0"
.局部变量 序号, 整数型
.局部变量 数量, 整数型
.局部变量 版本名, 文本型
路径 = “${key}”
标准输出 (, 读表.读取键值Ex (#HKEY_LOCAL_MACHINE, 路径, “CurrentBuildNumber”, 版本信息), “|”)
版本名 = 到文本 (版本信息.键值)
标准输出 (, 版本信息.类型, “|”, 版本信息.键名称, “|”, 版本名, “|”)
标准输出 (, 常规.取字符串值_CMD (“HKEY_LOCAL_MACHINE\” + 路径, 1, “CurrentBuildNumber”), “|”)
标准输出 (, 常规.取字符串值_CMD (“HKEY_LOCAL_MACHINE\” + 路径, 4, “CurrentBuildNumber”), “|”)
数量 = 读表.枚举键信息Ex (#HKEY_LOCAL_MACHINE, 路径, 键列)
标准输出 (, 数量 > 0, “|”, 数量 = 取数组成员数 (键列), “|”, 读表.方法_取最后错误代码Ex (), “|”)
.计次循环首 (数量, 序号)
.如果真 (键列[序号].键名称 = “CurrentBuildNumber”)
标准输出 (, 键列[序号].类型, “|”, 到文本 (键列[序号].键值), “|”)
.如果真结束
.计次循环尾 ()
标准输出 (, 读表.读取键值Ex (#HKEY_LOCAL_MACHINE, 路径, “不存在的测试版本项”, 版本信息), “|”, 读表.方法_取最后错误代码Ex (), “|”)
标准输出 (, 取字节集长度 (GetKeyPathFromHKEY (0)), “|”)
根键 = #HKEY_LOCAL_MACHINE
标准输出 (, 打开系统版本只读 (根键, “${key}”, 0, 257, 句柄), “|”)
标准输出 (, 编码_Unicode到Ansi (GetKeyPathFromHKEY (到整数 (句柄))), “|”)
标准输出 (, 关闭系统版本 (句柄))
`)
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      const fields=run.stdout.split('|')
      const version=fields[3]
      expect(version).toMatch(/^\d+$/)
      expect(fields.slice(0,15)).toEqual(['0','1',key,version,version,'','真','真','0','1',version,'2','2','0','0'])
      expect(fields[15].toLowerCase()).toBe(('\\REGISTRY\\MACHINE\\'+key).toLowerCase())
      expect(fields[16]).toBe('0')
    }
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
