import { expect, it } from 'vitest'
import { createCipheriv, createHash, createHmac } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))

function run(arch:'x86'|'x64',body:string,data:Buffer=Buffer.from('abcdefg'),reject=false){
  const projectDir=mkdtempSync(join(tmpdir(),'ec-interop-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(original,join(projectDir,'modules',file))
    writeFileSync(join(projectDir,'中文.dat'),data)
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n'+body)
    const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
    if(reject){
      expect(result.error).toContain('工程内进度回调')
      return ''
    }
    expect(result.error).toBeUndefined()
    const pe=readFileSync(result.outputFile!)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    const child=spawnSync(result.outputFile!,[],{cwd:projectDir,timeout:12000,windowsHide:true,encoding:'utf8'})
    expect(child.status,child.stderr).toBe(0)
    return child.stdout
  }finally{
    rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
  }
}
const progress=`标准输出 (, 校验_取md5_进度 (“中文.dat”, &进度), “|”, 校验_取md5_进度 (“中文.dat”, ), “|”, 校验_取md5_进度 (“没有.dat”, ))
.子程序 进度
.参数 比例, 整数型
标准输出 (, 比例, “|”)`
for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 正确传递整数参数与托管文本回调返回值',()=>{
    expect(run(arch,`标准输出 (, 程序_执行整数子程序 (&求和, 1, 2, 3), “|”, 程序_执行文本子程序 (&拼接, “中文”, “结果”, 9))
.子程序 求和, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
返回 (甲 + 乙 + 丙)
.子程序 拼接, 文本型
.参数 甲, 文本型
.参数 乙, 文本型
.参数 丙, 整数型
返回 (甲 + 乙 + 到文本 (丙))`)).toBe('6|中文结果9')
  })

  test(arch+' .ec 计时器触发与销毁',()=>{
    expect(run(arch,`.局部变量 编号, 整数型
编号 = 时钟_创建 (, , 50, &周期事件)
标准输出 (, 编号 > 0, “|”)
延时 (140)
处理事件 ()
标准输出 (, 时钟_销毁 (, 编号), “|”, 时钟_销毁 (, 编号))
.子程序 周期事件
.参数 窗口, 整数型
.参数 消息, 整数型
.参数 时钟号, 整数型
.参数 时间, 整数型
标准输出 (, 消息, “|”, 时钟号 > 0, “|”)`)).toMatch(/^真\|(?:275\|真\|)+真\|假$/)
  })

  test(arch+' .ec 逻辑型读取、网络状态与无效显示参数',()=>{
    expect(run(arch,`.局部变量 数据, 字节集
.局部变量 位置, 整数型
数据 = {0,0,0,0,0,0,0,128}
位置 = 1
标准输出 (, 取字节集数据 (数据, #逻辑型, 位置), “|”, 位置, “|”, 取字节集数据 (数据, #逻辑型, 位置), “|”, 位置, “|”)
标准输出 (, 系统_IP路由是否启用 (), “|”, 系统_WINS代理是否启用 (), “|”, 系统_置桌面背景 (“无效*路径.bmp”, 0), “|”, 系统_置屏幕分辨率 (, 1, 1, , , -1))`)).toMatch(/^假\|5\|真\|-1\|[真假]\|[真假]\|假\|-2$/)
  })

  test(arch+' .ec 校验、Windows 提供程序互操作与硬件指令条件检测',()=>{
    const text=run(arch,`标准输出 (, 校验_取sha256 ({97,98,99}), “|”, 校验_取sha512 ({}), “|”, 校验_取hmac_md5 ({97,98,99}, “key”))
标准输出 (, “|”, 汇编_取随机数_硬件版 (15,15), “|”, 汇编_取随机数种子_硬件版 ())`)
    const fields=text.split('|')
    expect(fields.slice(0,3)).toEqual([createHash('sha256').update('abc').digest('hex'),
      createHash('sha512').digest('hex'),createHmac('md5','key').update('abc').digest('hex')])
    expect(['0','15']).toContain(fields[3])
    expect(fields[4]).toMatch(/^-?\d+$/)
    const aes=run(arch,`.局部变量 密文, 字节集
.局部变量 数据, 字节集
数据 = {65,0,66,67}
密文 = 对称加密 (数据, {1,2}, “AES-CBC”, , )
标准输出 (, bin2hex (密文), “|”, 对称解密 (密文, {1,2}, “AES-CBC”, , ) = 数据, “|”, bin2hex (AES_DES_算法 (“AES-ECB”, 数据, {3,4}, 真)))`)
    const data=Buffer.from([65,0,66,67])
    const c=createCipheriv('aes-128-cbc',Buffer.concat([Buffer.from([1,2]),Buffer.alloc(14)]),Buffer.alloc(16))
    const e=createCipheriv('aes-128-ecb',Buffer.concat([Buffer.from([3,4]),Buffer.alloc(14)]),null).setAutoPadding(false)
    expect(aes).toBe([Buffer.concat([c.update(data),c.final()]).toString('hex').toUpperCase(),'真',
      Buffer.concat([e.update(Buffer.concat([data,Buffer.alloc(12)])),e.final()]).toString('hex').toUpperCase()].join('|'))
  },45000)

  test(arch+' .ec 分块校验、未传回调和错误签名',()=>{
    const data=Buffer.alloc(16*1024*1024,95)
    const digest=createHash('md5').update(data).digest('hex').toUpperCase()
    expect(run(arch,progress,data)).toBe('50|100|'+digest+'|'+digest+'|')
    run(arch,progress.replace('比例, 整数型','比例, 文本型'),undefined,true)
  },45000)

  test(arch+' .ec 仅在临时目录操作中文文件与快捷方式',()=>{
    expect(run(arch,String.raw`.局部变量 路径, 字节集
.局部变量 目标, 字节集
.局部变量 备注, 字节集
路径 = 编码_Ansi到Unicode (目录_取当前目录 () + “\临时.lnk”, )
目标 = 编码_Ansi到Unicode (目录_取当前目录 () + “\中文.dat”, )
标准输出 (, 系统_创建桌面快捷方式W (路径, 目标, , , , , , 编码_Ansi到Unicode (“验证”, )), “|”)
标准输出 (, 编码_Unicode到Ansi (系统_取桌面快捷方式W (路径, , , , , , , 备注)) = 编码_Unicode到Ansi (目标), “|”, 编码_Unicode到Ansi (备注))`)).toBe('真|真|验证')
    expect(run(arch,String.raw`.局部变量 路径, 文本型
.局部变量 新名, 文本型
.局部变量 文件名, 文本型
路径 = 目录_取当前目录 () + “\存储测试”
新名 = 路径 + “\复制.dat”
文件名 = 目录_取当前目录 () + “\中文.dat”
标准输出 (, 目录_创建 (路径), “|”, 文件_文件操作W (2, 编码_Ansi到Unicode (文件名, ), 编码_Ansi到Unicode (新名, ), 7), “|”, 文件_取大小 (新名), “|”, 目录_删除目录 (路径), “|”, 目录_是否存在 (路径), “|”, 系统_通过逻辑盘符获取物理设备号 (“无效”))`)).toBe('真|真|7|真|假|-1')
  },45000)
}
