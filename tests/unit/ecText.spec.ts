import { it, expect } from 'vitest'
import { mkdtempSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { adaptText } from '../../src/main/ecText'

it('保留成品模块形参和可空标志，区分类方法与普通子程序',()=>{
  const header='.子程序 字节集_寻找, 整数型, 公开\n.参数 甲, 字节集\n.参数 乙, 字节集\n.参数 丙, 整数型, 可空'
  const original=header+'\n置入代码 ({1})'
  expect(adaptText(original)).toContain(header+'\n')
  expect(adaptText(original)).toContain('寻找字节集 (甲, 乙, 选择 (丙 < 1, 1, 丙))')
  expect(adaptText(original,'其他类')).toBe(original)
  expect(adaptText('.子程序 字节集_寻找')).toBe('.子程序 字节集_寻找')
})

const fixture=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')
it.skipIf(process.platform!=='win32'||!existsSync(fixture))('只引用原版精易 .ec 验证文本、编码与数值双架构结果',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-text-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(fixture,join(projectDir,'modules','精易模块.ec'))
    expect(readdirSync(join(projectDir,'modules'))).toEqual(['精易模块.ec'])
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    writeFileSync(join(projectDir,'主.eyc'),String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 实体, 类_HTML实体
.局部变量 文, 类_快速文本
.局部变量 列, 文本型, , "0"
.局部变量 转换结果, 文本型
.局部变量 队, 类_队列
.局部变量 数, 整数型
.局部变量 数据, 字节集
.局部变量 表单, 类_POST数据类_字节集
.局部变量 值, 字节集, , "0"
队.置缓冲区大小 (1)
队.压入字节集 (取空白字节集 (1100))
队.压入整数 (42)
队.压入文本 (“中文”)
队.弹出字节集 (数据)
队.弹出整数 (数)
队.弹出文本 (转换结果)
标准输出 (, 取字节集长度 (数据), “|”, 数, “|”, 转换结果, “|”, 队.取数量 (), “|”)
表单.添加 (“测试”, {1,2}, , )
表单.添加 (“XYZ”, {0,255,0}, , )
表单.获取Key数组 (列)
表单.获取Value数组 (值)
标准输出 (, 数组_合并_快速 (列, “,”), “|”, bin2hex (值[2]), “|”)
标准输出 (, 时间_时间戳转文本1 (“951782400”), “|”, 时间_时间戳转文本1 (“-1”), “|”)
标准输出 (, 到逻辑型_通用版 (0), 到逻辑型_通用版 (-8), 到逻辑型_通用版 (假), 到逻辑型_通用版 (到长整数 (“4294967296”)), 到逻辑型_通用版 (0.5))
标准输出 (, 到逻辑型_通用版 (“ 假 ”), 到逻辑型_通用版 (“abc”), 到逻辑型_通用版 (到字节集 (“假”)), 到逻辑型_通用版 ({32, 0}), 到逻辑型_通用版 ({32, 32}))
标准输出 (, “|”)
转换结果 = “ABC中文”
BASE64编解码_ASM_初始化 ()
标准输出 (, 取文本长度_ASM (转换结果), “|”)
实体.解码_UTF8 (到字节集 (“&amp;&lt;&#20013;&#x1F525;&bad;”))
标准输出 (, bin2hex (实体.取值_UTF8 ()), “|”)
文.添加 (“a 中”)
文.添加 (“Bc”)
文.删全部空格 ()
文.到大写字母 (, )
文.到小写字母 (3, 1)
标准输出 (, 文.取文本 (), “|”, 文.取长度 (), “|”)
标准输出 (, 编码_URL编码_局部 (“A 中+”, 真), “|”, 编码_URL解码 (“%D6%D0+%41”, 假), “|”)
标准输出 (, bin2hex (编码_UTF8解码 ({0,65,0,66,0}, 转换结果)), “|”, bin2hex (编码_UTF8编码 (, {0,0,65,0,0,0,66,0,0,0})), “|”)
标准输出 (, 编码_Unicode到usc2 (编码_usc2到Unicode (“A\uD83D\uDD25+”), 真, 真), “|”)
标准输出 (, bin2hex (hex2bin (“ABcDeF0”)), “|”, BASE64编码_ASM ({1,0,2,0}), “|”, bin2hex (BASE64解码_ASM (“AQACAA==”)), “|”)
标准输出 (, 进制_十到十六 (12345, 真), “|”, 到文本 (进制_十六到十 (“100000001”)), “|”, 长整数_有符号转无符号 (-1), “|”)
列 = 分割文本 (“a13,a2,a1”, “,”, )
数组_排序1 (列, 假)
标准输出 (, 数组_合并_快速 (列, “/”), “|”, 文本_是否UTF8_汇编 ({237,160,128}), 文本_是否UTF8_汇编 ({240,144,128,128}))`)
    const expected=[
      '1100','42','中文','0','测试,XYZ','00FF00','2000-02-29 08:00:00','1970-01-01 07:59:59',
      '假真假真真假真假真假','7', Buffer.from('&<中🔥&bad;\0').toString('hex').toUpperCase(),'A中bC','4','A%20%E4%B8%AD%2B','中 A',
      '00004100000042000000','0041004200',String.raw`A\uD83D\uDD25+`,'ABCDEF','AQACAA==','01000200',
      '00003039','4294967297','18446744073709551615','a1/a2/a13','假真'
    ].join('|')
    for(const arch of ['x86','x64'] as const){
      const r=buildNativeProject({projectDir,mode:'compile',modulesEnabled:true,arch})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status).toBe(0)
      expect(run.stdout).toBe(expected)
    }
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
