import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')

it.skipIf(process.platform!=='win32'||!existsSync(file))('精易成品 EC 安全格式化 ANSI 和 Unicode，拒绝地址、缺参、类型不符和过大的字段',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-format-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 整数, 整数型, , "3"
.局部变量 宽, 字节集
.局部变量 内容, 文本型
.局部变量 高, 长整数型
.局部变量 双, 双精度小数型
.局部变量 整, 整数型, , "2"
整数[1] = 42
整数[2] = 255
整数[3] = 65
内容 = “中文”
标准输出 (, 格式化文本A (“%s:%+05d=%#x %.2f%% %c”, 内容, 7, 255, 2.5, 65), “|”)
标准输出 (, 格式化文本A_数组 (“%d:%04X:%c”, 整数), “|”)
宽 = 格式化文本W (编码_Ansi到Unicode (“%s:%*.*d”, ), 编码_Ansi到Unicode (“测试”, ), 5, 2, 6)
标准输出 (, 编码_Unicode到Ansi (宽), “|”, 取字节集长度 (宽), “|”)
宽 = 格式化文本W_数组 (编码_Ansi到Unicode (“%d:%04X:%c”, ), 整数)
标准输出 (, 编码_Unicode到Ansi (宽), “|”, 取字节集长度 (宽), “|”)
标准输出 (, 格式化文本A (“%s”, 123), “|”, 格式化文本A (“%n”, 1), “|”, 格式化文本A_数组 (“%s”, 整数), “|”)
标准输出 (, 格式化文本A (“%%”), “|”, 格式化文本A (“%#08X”, -1), “|”, 网页_URL取本地地址 (“https://ycide-format-fixture.invalid/no-cache.txt”), “|”)
高 = 合并长整数 (1, 1)
双 = 1.25
整[1] = 1
整[2] = 1
标准输出 (, 格式化文本A (“%I64d:%.3f:%.3s:%S”, 高, 双, “格式”, 编码_Ansi到Unicode (“字段”, )), “|”)
标准输出 (, 格式化文本A_数组 (“%I64d”, 整), “|”)
标准输出 (, 格式化文本A (“%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d”, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20), “|”)
标准输出 (, 格式化文本A (“%d%d”, , 2), “|”, 格式化文本A (“%999999999999d”, 1), “|”, 格式化文本A (“%s”, 0), “|”)
标准输出 (, 格式化文本A (“%.*s”, 4, “格式化”), “|”, 格式化文本A (“%p”, 1), “|”, 格式化文本A (“%d%”, 1), “|”, 格式化文本A (“%f”, 1))
`)
    for(const arch of ['x86','x64'] as const){
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      expect(run.stdout.split('|')).toEqual([
        '中文:+0007=0xff 2.50% A','42:00FF:A','测试:   06','18','42:00FF:A','20',
        '','','','%','0XFFFFFFFF','','4294967297:1.250:格:字段','4294967297',
        '1234567891011121314151617181920','','','','格式','','',''
      ])
    }
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
