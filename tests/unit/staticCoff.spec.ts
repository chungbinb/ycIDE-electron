import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { expect, it } from 'vitest'
import { prepareI386, staticPath } from '../../src/main/compilers/native/staticCoff'
import { readDllCommands, type DllCommand } from '../../src/main/compilers/native/dll'

it('静态库依赖与修饰符号分别保留，路径不能越过工程目录',()=>{
  const commands=new Map<string,DllCommand>()
  readDllCommands('命令.ell','.DLL命令 求和, 整数型, lib/a.lib, lib/b.lib, @_sum',commands)
  expect(commands.get('求和')).toMatchObject({staticFiles:['lib/a.lib','lib/b.lib'],entry:'@_sum'})
  expect(staticPath('lib\\sub\\a.obj')).toBe(true)
  for(const path of ['lib/../a.lib','C:\\a.lib','lib/x.obj.exe','lib/a.dll'])expect(staticPath(path)).toBe(false)
})

it('仅在 x86 COFF 的 .drectve 节副本中移除旧 CRT 请求',()=>{
  const command='-defaultlib:LIBCMT -defaultlib:OLDNAMES '
  const data=Buffer.alloc(60+command.length*2)
  data.writeUInt16LE(0x14c)
  data.writeUInt16LE(1,2)
  data.write('.drectve',20)
  data.writeUInt32LE(command.length,36)
  data.writeUInt32LE(60,40)
  data.write(command.repeat(2),60)
  expect(prepareI386(data).toString('ascii',60)).toBe(' '.repeat(command.length)+command)
  expect(data.toString('ascii',60)).toBe(command.repeat(2))
  data.write('-other',60)
  expect(()=>prepareI386(data)).toThrow('未支持的链接指令')
  data.writeUInt16LE(0x8664)
  expect(()=>prepareI386(data)).toThrow('x86')
})

// A self-contained .text section with one external symbol, no toolchain needed.
function arithmeticObject(hex:string){
  const code=Buffer.from(hex,'hex')
  const sym=60+code.length
  const data=Buffer.alloc(sym+22)
  data.writeUInt16LE(0x14c)
  data.writeUInt16LE(1,2)
  data.writeUInt32LE(sym,8)
  data.writeUInt32LE(1,12)
  data.write('.text',20)
  data.writeUInt32LE(code.length,36)
  data.writeUInt32LE(60,40)
  data.writeUInt32LE(0x60000020,56)
  code.copy(data,60)
  data.write('_delta',sym)
  data.writeUInt16LE(1,sym+12)
  data[sym+16]=2
  data.writeUInt32LE(4,sym+18)
  return data
}

it('普通编译从 x86 目标文件生成 x64 算术及格式化调用，拒绝未知指令和栈约定',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'yc-coff-'))
  try{
    mkdirSync(join(projectDir,'lib'))
    const obj=join(projectDir,'lib','arith.obj')
    writeFileSync(join(projectDir,'算术.epp'),'ProjectName=算术\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\nFile=ELL|命令.ell|1\n')
    writeFileSync(join(projectDir,'命令.ell'),`.版本 2
.DLL命令 求差, 整数型, lib/arith.obj, @_delta
.参数 左, 整数型
.参数 右, 整数型
.DLL命令 排版, 整数型, user32.lib, @_wsprintfA
.参数 缓冲, 文本型
.参数 模板, 文本型
.参数 名称, 文本型
.参数 数值, 整数型`)
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 主
.子程序 _启动子程序, 整数型
.局部变量 输出值, 文本型
排版 (输出值, “%s=%d”, “结果”, 求差 (3, 8))
.如果真 (输出值 = “结果=-5”)
    返回 (37)
.如果真结束
返回 (0)`)
    function compile(hex:string){
      writeFileSync(obj,arithmeticObject(hex))
      return buildNativeProject({projectDir,mode:'compile',arch:'x64'})
    }
    const sub='8b4424048b4c24082bc1'
    const built=compile(sub+'c3')
    expect(built.error).toBeUndefined()
    const pe=readFileSync(built.outputFile)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(0x8664)
    if(process.platform==='win32'&&process.arch==='x64'){
      const result=spawnSync(built.outputFile,[],{encoding:'utf8',timeout:5000})
      const codePage=result.status===37?undefined:spawnSync('powershell',['-NoProfile','-Command','[Text.Encoding]::Default.CodePage'],{encoding:'utf8',timeout:5000}).stdout?.trim()
      expect(result.status,`codePage=${codePage} stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`).toBe(37)
    }
    expect(compile('eb00'+sub+'c3').error).toContain('未支持的指令')
    expect(compile(sub+'c20800').error).toContain('返回约定不匹配')
    expect(compile('8b44240cc3').error).toContain('栈参数越界')
  }finally{
    rmSync(projectDir,{recursive:true,force:true,maxRetries:5})
  }
},30000)
