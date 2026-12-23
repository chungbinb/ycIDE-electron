import { expect, it } from 'vitest'
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
// A locally generated 2x2 JPEG with no metadata.
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzmwsLN9OtWa0gZmhQkmMEk4FFFFebLc+1pfBH0R//2Q==','base64')
const pathBytes=(path:string)=>'{'+[...Buffer.from(path+'\0','utf16le')].join(',')+'}'

// The EC expects PROPERTYKEY as 16-byte GUID + 4-byte PID in little endian.
// Use PKEY_Size (VT_UI8) and PKEY_Rating (VT_UI4), and reject VT_LPWSTR
// both as input and as a PKEY_ItemNameDisplay result.
const program=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 路径, 字节集
.局部变量 键, 字节集
.局部变量 大小键, 字节集
.局部变量 结果, 字节集
.局部变量 写入, 字节集
路径 = ${pathBytes('照片.jpg')}
键 = {146,4,68,100,139,76,209,17,139,112,8,0,54,177,26,3,9,0,0,0}
大小键 = {48,241,37,183,239,71,26,16,165,241,2,96,140,158,235,172,12,0,0,0}
结果 = GetIPropertyStore (路径, 大小键)
标准输出 (, 取字节集长度 (结果), “/”, 取字节集数据 (结果, #短整数型, 1), “/”, 取字节集数据 (结果, #整数型, 9), “|”)
写入 = {19,0,0,0,0,0,0,0,75,0,0,0,0,0,0,0}
标准输出 (, SetIPropertyStore (路径, 键, 写入), “|”)
结果 = GetIPropertyStore (路径, 键)
标准输出 (, 取字节集长度 (结果), “/”, 取字节集数据 (结果, #短整数型, 1), “/”, 取字节集数据 (结果, #整数型, 9), “|”, 结果 = 写入, “|”)
标准输出 (, SetIPropertyStore (路径, 键, {31,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0}), “|”, SetIPropertyStore (路径, 键, {1}), “|”, SetIPropertyStore (路径, {1}, 写入), “|”)
标准输出 (, GetIPropertyStore (路径, 键) = 写入, “|”, GetIPropertyStore (路径, {1}) = {})
标准输出 (, “|”, GetIPropertyStore (${pathBytes('缺失.jpg')}, 大小键) = {}, “|”, GetIPropertyStore (${pathBytes('副本.jpg')}, 大小键) = {})
标准输出 (, “|”, GetIPropertyStore (路径, {48,241,37,183,239,71,26,16,165,241,2,96,140,158,235,172,10,0,0,0}) = {})
`

for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 读写本地文件标量属性，拒绝指针类型、错误长度和链接',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-property-store-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'主.eyc'),program)
      writeFileSync(join(projectDir,'照片.jpg'),jpeg)
      writeFileSync(join(projectDir,'对照.jpg'),jpeg)
      linkSync(join(projectDir,'对照.jpg'),join(projectDir,'副本.jpg'))
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{cwd:projectDir,timeout:12000,windowsHide:true,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout).toBe('16/21/'+jpeg.length+'|真|16/19/75|真|假|假|假|真|真|真|真|真')
      expect(readFileSync(join(projectDir,'照片.jpg'))).not.toEqual(jpeg)
      expect(readFileSync(join(projectDir,'对照.jpg'))).toEqual(jpeg)
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },30000)
}
