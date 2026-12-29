import { spawnSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CompilerService, NATIVE_COMPILER_ID } from '../../src/main/compilers/compilerService'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { writePeImage } from '../../src/main/compilers/native/pe'
import { encodeX64 } from '../../src/main/compilers/native/x64'
import { BUILTIN_PLUGIN_CANDIDATES } from '../../src/shared/plugin/builtinPlugins'
import type { PluginManifest } from '../../src/shared/plugin/manifest'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-native-'))
  for (const file of ['最小控制台.epp', '启动.eyc', '计算.eyc']) {
    copyFileSync(new URL(`../fixtures/native-compiler/${file}`, import.meta.url), join(projectDir, file))
  }
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function execute(file: string) {
  const result = spawnSync(file, [], { timeout: 5000 })
  expect(result.error).toBeUndefined()
  return result.status
}

// CI 与中文开发机的系统 ANSI 代码页不同；失败时把退出码、输出和 ACP 一起打出来。
function runDiagnostics(file: string, expected: number) {
  const result = spawnSync(file, [], { encoding: 'utf8', timeout: 5000 })
  if (result.status === expected) return { status: result.status }
  const codePage = process.platform === 'win32'
    ? spawnSync('powershell', ['-NoProfile', '-Command', '[Text.Encoding]::Default.CodePage'], { encoding: 'utf8', timeout: 5000 }).stdout?.trim()
    : 'n/a'
  return { status: result.status, error: result.error?.message, stdout: result.stdout, stderr: result.stderr, codePage }
}

describe('自研原生编译器', () => {
  it.skipIf(!canRun)('导入工程追加结构数组成员保留原有长度和各列内容',()=>{
    const project=join(projectDir,'最小控制台.epp')
    const original=readFileSync(project,'utf8')+'\nFile=EDT|记录.edt|1\n'
    writeFileSync(join(projectDir,'记录.edt'),`.版本 2
.数据类型 项目记录
.成员 标题, 文本型
.成员 值, 整数型
.成员 列, 整数型, , "1"`)
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 表, 项目记录, , "2"
表[2].标题 = “初始”
表[2].值 = 28
表[2].列[1] = 60
加入成员 (表, 表[2])
表[2].列[1] = 1
.如果真 (取数组成员数 (表) = 3 且 表[3].标题 = “初始” 且 表[3].值 = 28 且 表[3].列[1] = 60)
    返回 (23)
.如果真结束
返回 (0)`)
    for(const arch of ['x86','x64']){
      writeFileSync(project,original)
      expect(buildNativeProject({projectDir,arch,checkOnly:true}).error).toContain('需要动态数组')
      writeFileSync(project,original+'LegacyReferenceTemps=1\n')
      const result=buildNativeProject({projectDir,arch,mode:'compile'})
      expect(result.error).toBeUndefined()
      expect(execute(result.outputFile),arch).toBe(23)
    }
  },30000)

  it.skipIf(!canRun)('双架构 DLL 结构数组从指定行传址，按字节与短整数宽度写回',()=>{
    const project=join(projectDir,'最小控制台.epp')
    writeFileSync(project,readFileSync(project,'utf8')+'\nFile=ELL|接口.ell|1\nFile=EDT|记录.edt|1\n')
    writeFileSync(join(projectDir,'记录.edt'),`.版本 2
.数据类型 行数据
.成员 序号, 整数型
.成员 色值, 字节型, , "3"
.成员 坐标, 短整数型, , "2"
.成员 标记, 整数型`)
    writeFileSync(join(projectDir,'接口.ell'),`.DLL命令 复制行, , kernel32.dll, RtlMoveMemory
.参数 到, 行数据, 参考
.参数 从, 行数据, 参考
.参数 大小, 整数型`)
    const code=`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 来源, 行数据, , "2"
.局部变量 副本, 行数据, , "4"
来源[1].序号 = 12
来源[1].色值[2] = 255
来源[2].色值[1] = 78
来源[2].色值[2] = 79
来源[2].色值[3] = 80
来源[2].坐标[2] = -300
来源[2].标记 = 712
副本[1].坐标[1] = -1
副本[4].色值[3] = 42
复制行 (副本[2], 来源[1], 32)
.如果真 (副本[2].序号 = 12 且 副本[2].色值[2] = 255 且 到文本 (副本[3].色值) = “NOP” 且 副本[3].坐标[2] = -300 且 副本[3].标记 = 712 且 副本[1].坐标[1] = -1 且 副本[4].色值[3] = 42)
    返回 (37)
.如果真结束
返回 (0)`
    const source=join(projectDir,'启动.eyc')
    for (const arch of ['x86','x64']) {
      writeFileSync(source,code)
      const built=buildNativeProject({projectDir,mode:'compile',arch})
      expect(built.error).toBeUndefined()
      expect(execute(built.outputFile),arch).toBe(37)
      const computed = code.replace('.程序集 启动', `.程序集 启动
.程序集变量 求值次数, 整数型
.子程序 目标行, 整数型
求值次数 = 求值次数 + 1
返回 (2)`).replace('复制行 (副本[2]', '复制行 (副本[目标行 ()]').replace('返回 (37)', '返回 (36 + 求值次数)')
      writeFileSync(source,computed)
      const indexed=buildNativeProject({projectDir,mode:'compile',arch})
      expect(indexed.error).toBeUndefined()
      expect(execute(indexed.outputFile),arch).toBe(37)
      writeFileSync(source,computed.replace('返回 (2)', '返回 (0)'))
      const invalid=buildNativeProject({projectDir,mode:'compile',arch})
      expect(invalid.error).toBeUndefined()
      expect(execute(invalid.outputFile),arch).toBe(1)
      writeFileSync(source,code.replace('复制行 (副本[2]', '复制行 (副本[5]'))
      expect(buildNativeProject({projectDir,arch,checkOnly:true}).error).toContain('有效的常量下标')
    }
  },30000)

  it.skipIf(!canRun)('双架构 DLL 动态字节与短整数数组按实际宽度读写',()=>{
    const project=join(projectDir,'最小控制台.epp')
    writeFileSync(project,readFileSync(project,'utf8')+'\nFile=ELL|接口.ell|1\n')
    writeFileSync(join(projectDir,'接口.ell'),['字节型','短整数型'].map((type,i)=>`.DLL命令 复制窄数组${i}, , kernel32.dll, RtlMoveMemory
.参数 目标, ${type}, 数组
.参数 来源, ${type}, 数组
.参数 字节数, 整数型`).join('\n'))
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 数据, 字节型, , "0"
.局部变量 副本, 字节型, , "0"
.局部变量 坐标, 短整数型, , "0"
.局部变量 结果, 短整数型, , "0"
重定义数组 (数据, 假, 3)
重定义数组 (副本, 假, 4)
重定义数组 (坐标, 假, 2)
重定义数组 (结果, 假, 2)
数据[2] = 255
数据[3] = 123
副本[4] = 42
坐标[1] = -250
坐标[2] = 30000
复制窄数组0 (副本, 数据, 3)
复制窄数组1 (结果, 坐标, 4)
.如果真 (副本[2] = 255 且 副本[3] = 123 且 副本[4] = 42 且 结果[1] = -250 且 结果[2] = 30000)
    返回 (18)
.如果真结束
返回 (0)`)
    for (const arch of ['x86','x64']) {
      const built=buildNativeProject({projectDir,mode:'compile',arch})
      expect(built.error).toBeUndefined()
      expect(execute(built.outputFile),arch).toBe(18)
    }
  },30000)

  it.skipIf(!canRun)('DLL 数组实参在计算后续参数时改变长度会在调用前报错',()=>{
    const project=join(projectDir,'最小控制台.epp')
    writeFileSync(project,readFileSync(project,'utf8')+'\nFile=ELL|接口.ell|1\n')
    writeFileSync(join(projectDir,'接口.ell'),`.DLL命令 复制数据, , kernel32.dll, RtlMoveMemory
.参数 目标, 字节型, 数组
.参数 来源, 字节型, 数组
.参数 大小, 整数型`)
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.程序集变量 目标, 字节型, , "0"
.子程序 改长度, 整数型
重定义数组 (目标, 假, 3)
返回 (1)
.子程序 _启动子程序, 整数型
.局部变量 来源, 字节型, , "1"
重定义数组 (目标, 假, 2)
复制数据 (目标, 来源, 改长度 ())
返回 (99)`)
    for (const arch of ['x86','x64']) {
      const built=buildNativeProject({projectDir,mode:'compile',arch})
      expect(built.error).toBeUndefined()
      expect(execute(built.outputFile),arch).toBe(1)
    }
  },30000)

  it.skipIf(!canRun)('大定长字节数组保留声明长度、首尾数据及 DLL 返回值',()=>{
    const project=join(projectDir,'最小控制台.epp')
    writeFileSync(project,readFileSync(project,'utf8')+'\nFile=ELL|接口.ell|1\n')
    writeFileSync(join(projectDir,'接口.ell'),`.DLL命令 复制缓冲, , kernel32.dll, RtlMoveMemory
.参数 目标, 字节型, 数组
.参数 来源, 字节型, 数组
.参数 大小, 整数型
.DLL命令 相同长度, 整数型, ntdll.dll, RtlCompareMemory
.参数 甲, 字节型, 数组
.参数 乙, 字节型, 数组
.参数 大小, 整数型`)
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 数据, 字节型, , "65536"
.局部变量 副本, 字节型, , "65536"
数据[1] = 71
数据[65536] = 255
复制缓冲 (副本, 数据, 65536)
.如果真 (取数组成员数 (副本) = 65536 且 副本[1] = 71 且 副本[65536] = 255 且 相同长度 (数据, 副本, 65536) = 65536)
    返回 (12)
.如果真结束
返回 (0)`)
    for (const arch of ['x86','x64']) {
      const built=buildNativeProject({projectDir,mode:'compile',arch})
      expect(built.error).toBeUndefined()
      expect(execute(built.outputFile),arch).toBe(12)
    }
  },30000)

  it.skipIf(!canRun)('双架构 DLL 按连续单精度和双精度数组读写',()=>{
    const project=join(projectDir,'最小控制台.epp')
    writeFileSync(project,readFileSync(project,'utf8')+'\nFile=ELL|接口.ell|1\n')
    writeFileSync(join(projectDir,'接口.ell'),['小数型','双精度小数型'].map((type,i)=>`.DLL命令 复制数据${i}, , kernel32.dll, RtlMoveMemory
.参数 目标, ${type}, 数组
.参数 来源, ${type}, 数组
.参数 长度, 整数型`).join('\n'))
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 原, 小数型, , "3"
.局部变量 副本, 小数型, , "3"
.局部变量 原长, 双精度小数型, , "2"
.局部变量 副本长, 双精度小数型, , "2"
原[2] = 3.25
原[3] = -1.5
副本[1] = 2.5
原长[2] = 12345678.125
复制数据0 (副本, 原, 12)
复制数据1 (副本长, 原长, 16)
.如果真 (副本[1] = 0 且 副本[2] = 3.25 且 副本[3] = -1.5 且 副本长[2] = 12345678.125)
    返回 (17)
.如果真结束
返回 (0)`)
    for(const arch of ['x86','x64'] as const){
      const exe=buildNativeProject({projectDir,mode:'compile',arch})
      expect(exe.error).toBeUndefined()
      expect(execute(exe.outputFile),arch).toBe(17)
    }
  },30000)

  it.skipIf(!canRun)('双架构内存文件按文件首定位，连续读写文本数组和整数',()=>{
    writeFileSync(join(projectDir,'启动.eyc'),`.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 文件号, 整数型
.局部变量 名称, 文本型, , "3"
.局部变量 结果, 文本型, , "3"
.局部变量 数值, 整数型
名称[1] = “皮肤”
名称[2] = “”
名称[3] = “测试”
文件号 = 打开内存文件 ()
写出数据 (文件号, 名称, 17)
移动读写位置 (文件号, #文件首, 0)
读入数据 (文件号, 结果, 数值)
关闭文件 (文件号)
.如果真 (结果[1] = “皮肤” 且 结果[2] = “” 且 结果[3] = “测试” 且 取字节集长度 (到字节集 (真)) = 4)
    返回 (数值)
.如果真结束
返回 (0)`)
    for(const arch of ['x86','x64'] as const){
      const exe=buildNativeProject({projectDir,mode:'compile',arch})
      expect(exe.error).toBeUndefined()
      expect(execute(exe.outputFile),arch).toBe(17)
    }
  },30000)

  it('无窗体模块可按传入的窗口标记取得普通控件和列表控件', () => {
    const compile = (key: string) => lowerSources([['查找.eyc', `
.子程序 _启动子程序
.子程序 查找
.参数 主窗, 窗口
.局部变量 输入, 编辑框
.局部变量 列表, 列表框
输入 = 主窗.取标记组件 (${key})
列表 = 主窗.取标记组件 (20)
`]])
    expect(() => compile('10')).not.toThrow()
    expect(() => compile('“错误”')).toThrow('标记必须是整数型')
  })

  it.skipIf(!canRun)('类自身跨 DLL 传递多个字段并回写文本和整数',()=>{
    const project=join(projectDir,'最小控制台.epp')
    const config=readFileSync(project,'utf8')
    const source=(file:string,s:string)=>writeFileSync(join(projectDir,file),'.版本 2\n'+s)
    const fields=`
.程序集变量 标题, 文本型
.程序集变量 编号, 整数型
.子程序 _初始化
标题 = “测试”
编号 = 7
.子程序 _销毁
`
    for(const arch of ['x86','x64']){
      writeFileSync(project,config.replace('WindowsConsole','DynamicLibrary'))
      source('启动.eyc','.程序集 启动\n.子程序 _启动子程序, 整数型\n返回 (0)')
      source('计算.eyc',`.程序集 数据${fields}
.子程序 增加, , 公开
.参数 尾部, 文本型
标题 = 标题 + 尾部
编号 = 编号 + 2`)
      const dll=buildNativeProject({projectDir,mode:'compile',arch})
      expect(dll.error).toBeUndefined()
      copyFileSync(dll.outputFile,join(dll.outputFile,'..','sample.dll'))
      writeFileSync(project,config+'\nFile=ELL|接口.ell|0\n')
      source('接口.ell',`.DLL命令 修改, , sample, _数据_增加
.参数 对象指针, 整数型
.参数 追加, 文本型`)
      source('计算.eyc',`.程序集 调用类${fields}
.子程序 检查, 整数型, 公开
修改 (类自身 (), “成功”)
.如果真 (标题 = “测试成功”)
返回 (编号)
.如果真结束
返回 (0)`)
      source('启动.eyc',`.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 对象甲, 调用类
返回 (对象甲.检查 ())`)
      const exe=buildNativeProject({projectDir,mode:'compile',arch})
      expect(exe.error).toBeUndefined()
      const run=runDiagnostics(exe.outputFile,9)
      expect(run.status,`${arch} ${JSON.stringify(run)}`).toBe(9)
    }
  },60000)

  it.skipIf(!canRun)('两种架构的 DLL 支持中文导出、按序号导入、首次初始化和整数参考参数', () => {
    const project = join(projectDir, '最小控制台.epp')
    writeFileSync(project, readFileSync(project,'utf8').replace('WindowsConsole','DynamicLibrary'))
    writeFileSync(join(projectDir,'计算.eyc'), '.版本 2\n.程序集 计算\n')
    writeFileSync(join(projectDir,'启动.eyc'), `.版本 2
.程序集 启动
.程序集变量 次数, 整数型
.子程序 _启动子程序, 整数型
次数 = 次数 + 1
_临时子程序 ()
返回 (0)
.子程序 _临时子程序
次数 = 100
.子程序 加法, 整数型, 公开
.参数 甲, 整数型
.参数 乙, 整数型, 参考
.局部变量 数列, 整数型, , "0"
加入成员 (数列, 甲, 次数)
乙 = 乙 + 数列[1] + 数列[2]
返回 (乙)
`)
    const dllProject=readFileSync(project,'utf8')
    writeFileSync(join(projectDir,'接口.ell'),`.版本 2
.DLL命令 调用加法, 整数型, sample.dll, 加法
.参数 甲, 整数型
.参数 乙, 整数型, 传址
.DLL命令 按序号加法, 整数型, sample.dll, #1
.参数 甲, 整数型
.参数 乙, 整数型, 传址`)
    writeFileSync(join(projectDir,'宿主.eyc'),`.版本 2
.程序集 宿主
.子程序 _启动子程序, 整数型
.局部变量 数值, 整数型, , "2"
数值 [1] = 2
数值 [2] = 99
.如果真 (调用加法 (3, 数值 [1]) ≠ 6)
返回 (1)
.如果真结束
.如果真 (按序号加法 (4, 数值 [1]) ≠ 11)
返回 (2)
.如果真结束
.如果真 (数值 [1] ≠ 11 或 数值 [2] ≠ 99)
返回 (3)
.如果真结束
返回 (0)`)
    for (const arch of ['x86','x64']) {
      writeFileSync(project,dllProject)
      const built=buildNativeProject({projectDir,mode:'compile',arch})
      expect(built.error).toBeUndefined()
      expect(built.outputFile).toMatch(/\.dll$/i)
      expect(readFileSync(built.outputFile).includes(Buffer.from([0xbc,0xd3,0xb7,0xa8,0]))).toBe(true)
      copyFileSync(built.outputFile,join(built.outputFile,'..','sample.dll'))
      writeFileSync(project,'Platform=windows\nOutputType=WindowsConsole\nFile=EYC|宿主.eyc|1\nFile=ELL|接口.ell|0\n')
      const host=buildNativeProject({projectDir,mode:'compile',arch})
      expect(host.error).toBeUndefined()
      expect(execute(host.outputFile),arch).toBe(0)
    }
  },60000)

  it('通过编译器服务选择内置插件并生成 Windows x64 控制台 PE', async () => {
    const manifests = BUILTIN_PLUGIN_CANDIDATES
      .map(candidate => candidate.manifest as PluginManifest)
      .filter(manifest => manifest.id === 'ycide.compiler-native')
    const service = new CompilerService({
      getManifests: () => manifests,
      builtinBackends: {
        [NATIVE_COMPILER_ID]: entry => ({
          ...entry,
          build: async request => buildNativeProject(request),
          run: async () => false,
          stop: async () => false,
          isRunning: async () => false,
          continueDebug: async () => false,
        }),
      },
      executeCommand: async () => { throw new Error('实验原生构建不得执行外部插件命令') },
      getDefaultCompilerId: () => 'ycide.zig',
      getLibraryImplementationLanguages: () => [{ library: 'krnln', languages: ['cpp'] }],
    })
    const result = await service.compile({ projectDir, mode: 'compile', debug: false }, 'windows')
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    const image = readFileSync(result.outputFile)
    const pe = image.readUInt32LE(0x3c)
    expect(image.toString('ascii', pe, pe + 4)).toBe('PE\0\0')
    expect(image.readUInt16LE(pe + 4)).toBe(0x8664)
    expect(image.readUInt16LE(pe + 24)).toBe(0x20b)
    expect(image.readUInt16LE(pe + 24 + 68)).toBe(3)
    expect(image.includes('ExitProcess')).toBe(true)
    manifests.length = 0
    await expect(service.compile({ projectDir, mode: 'compile', debug: false }, 'windows'))
      .resolves.toMatchObject({ success: false, error: expect.stringContaining('当前不可用') })
  })

  it.skipIf(!canRun)('运行和编译都遵循指定架构，并且输出目录互相独立', () => {
    for (const arch of ['x86', 'x64']) {
      for (const mode of ['run','compile'] as const) {
        const built = buildNativeProject({ projectDir, mode, arch })
        expect(built.error).toBeUndefined()
        expect(built.outputFile).toContain('windows-'+arch)
        const bytes = readFileSync(built.outputFile)
        const pe = bytes.readUInt32LE(0x3c)
        expect(bytes.readUInt16LE(pe+4)).toBe(arch==='x86'?0x14c:0x8664)
        expect(bytes.readUInt16LE(pe+24)).toBe(arch==='x86'?0x10b:0x20b)
        expect(execute(built.outputFile)).toBe(0)
      }
    }
  }, 60000)

  it.skipIf(!canRun)('x86 目标能调用 Windows DLL 并回写结构和文本数组', () => {
    const file=join(projectDir,'最小控制台.epp')
    writeFileSync(file,readFileSync(file,'utf8').replace('Platform=windows','Platform=windows-x86')+
      '\nFile=ELL|接口.ell|1\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 时刻\n.成员 年月, 短整数型, , "8"')
    writeFileSync(join(projectDir,'接口.ell'),'.DLL命令 读取时间, 无返回值, kernel32.dll, GetSystemTime\n.参数 时间, 时刻, 参考')
    writeFileSync(join(projectDir,'启动.eyc'),[
      '.版本 2','.程序集 启动','.子程序 _启动子程序, 整数型',
      '.局部变量 时间, 时刻','.局部变量 文本组, 文本型, , "0"',
      '读取时间 (时间)','加入成员 (文本组, “甲”)','加入成员 (文本组, “乙”)',
      '调试输出 (时间.年月[1] > 2000, 文本组[2])','返回 (0)'
    ].join('\n'))
    const built=buildNativeProject({projectDir,mode:'run'})
    expect(built.error).toBeUndefined()
    expect(built.outputFile).toContain('windows-x86')
    const child=spawnSync(built.outputFile,[],{encoding:'utf8',windowsHide:true,timeout:5000})
    expect(child.status).toBe(0)
    expect(child.stdout.trim()).toBe('* 真  乙')
  },60000)

  it.skipIf(!canRun)('运行实际工程并验证调用链返回值和正常退出码', () => {
    const built = buildNativeProject({ projectDir, mode: 'run' })
    expect(built.error).toBeUndefined()
    expect(execute(built.outputFile)).toBe(0)

    const program = lowerSources(['启动.eyc', '计算.eyc'].map(file => [file, readFileSync(join(projectDir, file), 'utf8')]))
    const probe = join(projectDir, 'return-probe.exe')
    writeFileSync(probe, writePeImage(encodeX64({ ...program, entry: '取结果' })))
    expect(execute(probe)).toBe(42)
  })

  it.skipIf(!canRun)('调试输出可显示跨程序集返回的整数和逻辑值', () => {
    const files = new Map([['启动.eyc', '.程序集 启动\n.子程序 _启动子程序\n调试输出(取结果(), 真, 假, -2)\n调试输出()']])
    const built = buildNativeProject({ projectDir, mode: 'run' }, files)
    expect(built.error).toBeUndefined()
    const result = spawnSync(built.outputFile, [], { encoding: 'utf8', timeout: 5000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(result.stdout.replace(/\r\n/g, '\n')).toBe('* 42  真  假  -2\n* \n')
  })

  it.skipIf(!canRun)('短路跳过右侧调用，且支持较大的固定栈帧', () => {
    const locals = Array.from({ length: 28 }, (_, index) => `.局部变量 量${index}, 整数型`).join('\n')
    const program = lowerSources([['试验.eyc', `
.子程序 _启动子程序
.子程序 求值, 整数型
${locals}
量27 ＝ 1
.如果 (假 且 递归 () 或 非(假) 或 递归 ())
    返回 (10 - 量27 - 2)
.否则
    返回 (255)
.如果结束
.子程序 递归, 逻辑型
返回 (递归 ())
`]])
    const code = encodeX64({ ...program, entry: '求值' })
    expect(code.frames.some(frame => frame.unwind[2] === 2)).toBe(true)
    const probe = join(projectDir, 'short-circuit-probe.exe')
    writeFileSync(probe, writePeImage(code))
    expect(execute(probe)).toBe(7)
  })

  it.each([
    ['.如果真 (真)\n返回 ()', '缺少匹配的「如果真结束」'],
    ['跳出循环 ()', '只能在循环内使用'],
    ['.局部变量 标志, 逻辑型\n标志 ＝ 1', '需要逻辑型表达式'],
    ['.如果真 (真,)\n.如果真结束', '需要一个条件表达式'],
    ['.如果真 (())\n.如果真结束', '无法解析表达式'],
    ['.子程序 有条件返回, 整数型\n.如果真 (真)\n返回 (1)\n.如果真结束', '没有返回值的执行路径'],
  ])('拒绝不完整的流程或类型错误', (code, diagnostic) => {
    const result = buildNativeProject({ projectDir }, new Map([['启动.eyc', `.子程序 _启动子程序\n${code}`]]))
    expect(result).toMatchObject({ success: false, outputFile: '', error: expect.stringContaining(diagnostic) })
  })

  it('优先使用未保存内容，包括空缓冲区', () => {
    const result = buildNativeProject({ projectDir }, new Map([['启动.eyc', '']]))
    expect(result).toMatchObject({ success: false, outputFile: '', error: expect.stringContaining('缺少 _启动子程序') })
  })

  it('定位不支持的源码，并在编译前拒绝调试及其他架构', () => {
    const sources = new Map([['启动.eyc', '.子程序 _启动子程序\n未知调用 ()']])
    expect(buildNativeProject({ projectDir }, sources).error).toContain('启动.eyc:2：未知子程序')
    expect(buildNativeProject({ projectDir, debug: true }).error).toContain('暂不支持断点')
    expect(buildNativeProject({ projectDir, arch: 'arm64' }).error).toContain('仅支持 Windows x86/x64')
  })
})
