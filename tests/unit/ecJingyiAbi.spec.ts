import { expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const dll = `.版本 2
.DLL命令 读取组件版本, 整数型, example.ocx, GetVersion
`

const shellDll = `.版本 2
.DLL命令 测试执行, 逻辑型, shell32.dll, ShellExecuteExW
.参数 信息, 测试执行信息
.DLL命令 转宽字节, 整数型, kernel32.dll, MultiByteToWideChar
.参数 代码页, 整数型
.参数 标志, 整数型
.参数 源文本, 字节集
.参数 源长度, 整数型
.参数 目标, 字节集, 参考
.参数 目标长度, 整数型
`
const shellRecord = `.版本 2
.数据类型 测试执行信息
.成员 _StructMem_0, 整数型
.成员 _StructMem_1, 整数型
.成员 _StructMem_2, 整数型
.成员 _StructMem_3, 字节集
.成员 _StructMem_4, 字节集
.成员 _StructMem_5, 字节集
.成员 _StructMem_6, 字节集
.成员 _StructMem_7, 整数型
.成员 _StructMem_8, 整数型
.成员 _StructMem_9, 整数型
.成员 _StructMem_10, 字节集
.成员 _StructMem_11, 整数型
.成员 _StructMem_12, 整数型
.成员 _StructMem_13, 整数型
.成员 _StructMem_14, 整数型
`

const test = it.skipIf(process.platform !== 'win32')
function run(arch: 'x86' | 'x64', body: string | ((dir: string) => string), extra?: { dll?: string; record?: string; script?: (dir: string) => void; reject?: string }) {
  const projectDir = mkdtempSync(join(tmpdir(), 'ec-jingyi-abi-'))
  try {
    extra?.script?.(projectDir)
    writeFileSync(join(projectDir, '接口.ell'), extra?.dll ?? dll)
    if (extra?.record) writeFileSync(join(projectDir, '结构.edt'), extra.record)
    writeFileSync(join(projectDir, '主.eyc'), '.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n' + (typeof body === 'function' ? body(projectDir) : body))
    writeFileSync(join(projectDir, '主.epp'), 'OutputType=Console\nFile=EYC|主.eyc|1\nFile=ELL|接口.ell|1\n' + (extra?.record ? 'File=EDT|结构.edt|1\n' : ''))
    const result = buildNativeProject({ projectDir, mode: 'compile', arch })
    if (extra?.reject) {
      expect(result.error).toContain(extra.reject)
      return ''
    }
    expect(result.error).toBeUndefined()
    const image = readFileSync(result.outputFile!)
    expect(image.readUInt16LE(image.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
    const child = spawnSync(result.outputFile!, [], { cwd: projectDir, timeout: 15000, windowsHide: true, encoding: 'utf8' })
    expect(child.error).toBeUndefined()
    expect(child.status, child.stderr).toBe(0)
    return child.stdout
  } finally {
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 3 })
  }
}

for (const arch of ['x86', 'x64'] as const) {
  test(arch + ' 到整数支持字节集前四字节与非 .dll 导出库声明', () => {
    expect(run(arch, `标准输出 (, 到整数 ({78, 0, 0, 0}), “|”, 到整数 ({}), “|”, 到整数 ({255, 255, 255, 255}))`)).toBe('78|0|-1')
  }, 60000)
  test(arch + ' 字节集参考参数传递缓冲区首地址', () => {
    expect(run(arch, `.局部变量 数据, 字节集
.局部变量 长度, 整数型
数据 = 取空白字节集 (4)
长度 = 转宽字节 (65001, 0, {65, 66}, 2, 数据, 2)
标准输出 (, 长度, “|”, 数据 = {65, 0, 66, 0})`, { dll: shellDll, record: shellRecord })).toBe('2|真')
  }, 60000)
  test(arch + ' 拒绝 GlobalSize 的结构体参数', () => {
    run(arch, '.局部变量 信息, 示例记录\n标准输出 (, 查询大小 (信息))', {
      dll: '.版本 2\n.DLL命令 查询大小, 整数型, kernel32.dll, GlobalSize\n.参数 信息, 示例记录',
      record: '.版本 2\n.数据类型 示例记录\n.成员 长度, 整数型',
      reject: 'GlobalSize 需要全局内存句柄',
    })
  }, 60000)
  test(arch + ' ShellExecuteExW 拒绝同字段数的其他结构及错误布局', () => {
    for (const record of [
      shellRecord.replaceAll('_StructMem_', '字段'),
      shellRecord.replace('_StructMem_8, 整数型', '_StructMem_8, 短整数型'),
    ]) {
      run(arch, '.局部变量 信息, 测试执行信息\n标准输出 (, 测试执行 (信息))', {
        dll: shellDll, record, reject: 'ShellExecuteEx 结构成员不匹配',
      })
    }
  }, 60000)
  test(arch + ' ShellExecuteExW 拒绝奇数长度和内嵌空字符的宽字节路径', () => {
    expect(run(arch, `.局部变量 信息, 测试执行信息
信息._StructMem_1 = 1024
信息._StructMem_4 = {65}
标准输出 (, 测试执行 (信息), “|”)
信息._StructMem_4 = {65, 0, 0, 0, 66, 0}
标准输出 (, 测试执行 (信息))`, { dll: shellDll, record: shellRecord })).toBe('假|假')
  }, 60000)
  test(arch + ' ShellExecuteExW 混淆结构按字节集传入 Unicode 路径', () => {
    const actual = run(arch, dir => {
      const prefix = dir
      return `.局部变量 信息, 测试执行信息
.局部变量 宽路径, 字节集
.局部变量 序号, 整数型
.局部变量 成功, 逻辑型
信息._StructMem_0 = 60
信息._StructMem_1 = 1024
信息._StructMem_2 = 0
信息._StructMem_7 = 0
信息._StructMem_8 = 0
信息._StructMem_9 = 0
信息._StructMem_11 = 0
信息._StructMem_12 = 0
信息._StructMem_13 = 0
信息._StructMem_14 = 0
宽路径 = 取空白字节集 (1024)
转宽字节 (65001, 0, 到字节集 (“${prefix}/run.bat”), 取字节集长度 (到字节集 (“${prefix}/run.bat”)), 宽路径, 512)
信息._StructMem_3 = {}
信息._StructMem_5 = {}
信息._StructMem_6 = {}
信息._StructMem_10 = {}
信息._StructMem_4 = 宽路径
成功 = 测试执行 (信息)
.计次循环首 (60, 序号)
    .如果真 (文件是否存在 (“${prefix}/marker.txt”))
        跳出循环 ()
    .如果真结束
    延时 (50)
.计次循环尾 ()
标准输出 (, 成功, “|”, 文件是否存在 (“${prefix}/marker.txt”))`
    }, {
      dll: shellDll,
      record: shellRecord,
      script: dir => writeFileSync(join(dir, 'run.bat'), '@echo off\r\necho ok > "%~dp0marker.txt"\r\n'),
    })
    expect(actual).toBe('真|真')
  }, 60000)
}
