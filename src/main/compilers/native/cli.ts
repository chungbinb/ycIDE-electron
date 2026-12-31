import { buildSourceModule } from './moduleOutput'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, resolve, join } from 'node:path'
import { buildNativeProject } from './build'
import { inspectModule, moduleBytes } from '../../modules'
import { readSdkPackage } from '../../nativeSdk'

const help = [
  'ycc0  Windows x86/x64 原生引导编译器',
  '  ycc0 package-module 工程.epp [--arch x86|x64] [--json]   分别打包工程配置的模块格式',
  '  ycc0 check-module 文件.ec|文件.e|文件.ycm|文件.yec [--json]   检查模块接口',
  '  ycc0 pack-module 源码.eyc 模块.ycm|模块.yec   导出公开子程序',
  '  ycc0 check-library 文件.yclib|库目录     检查第三方支持库',
  '  check、build 和 run 可重复追加 --library 文件.yclib|库目录',
  '  ycc0 check 工程.epp [--json]   检查源码和目标限制，不写入产物',
  '  ycc0 build 工程.epp [--json] [--static]   生成 Windows 程序，check、build 和 run 可追加 --arch x86 或 --arch x64',
  '  ycc0 run 工程.epp              构建并运行，透传程序输出和退出码',
  '  ycc0 test                      在临时目录编译并运行内置样例',
].join('\n')

function selfTest(): number {
  const projectDir = mkdtempSync(join(tmpdir(), 'ycc0-'))
  try {
    writeFileSync(join(projectDir, '自检.epp'), 'OutputType=Console\nPlatform=windows\nFile=EYC|启动.eyc|1\nFile=EYC|运算.eyc|0\n')
    const files = new Map([
      ['启动.eyc', '.版本 2\n.程序集 启动\n.子程序 _启动子程序\n.局部变量 数, 整数型, , "2"\n数 [1] = 19\n数 [2] = 23\n调试输出 (求和 (数 [1], 数 [2]))\n调试输出 (取文本中间 (“中文😀”, 2, 2))'],
      ['运算.eyc', '.版本 2\n.程序集 运算\n.子程序 求和, 整数型, 公开\n.参数 甲, 整数型\n.参数 乙, 整数型\n返回 (甲 + 乙)'],
    ])
    const result = buildNativeProject({ projectDir, mode: 'run' }, files)
    if (!result.success) throw new Error(result.error)
    const child = spawnSync(result.outputFile, [], { cwd: projectDir, encoding: 'utf8', timeout: 5000, windowsHide: true })
    if (child.error) throw child.error
    if (child.status !== 0 || child.stdout.replace(/\r\n/g, '\n') !== '* 42\n* 文😀\n') throw new Error('跨文件传参或文本自检失败')
    console.log('ycc0 自检通过，跨文件求和得到 42，数组和 Unicode 文本正常，退出码 0')
    return 0
  } finally {
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

function main(argv: string[]): number {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    console.log(help)
    return 0
  }
  if (argv.length === 1 && argv[0] === 'test') return selfTest()
  if (argv[0] === 'check-module' && (argv.length === 2 || (argv.length === 3 && argv[2] === '--json'))) {
    const { info } = inspectModule(basename(argv[1]), moduleBytes(resolve(argv[1])))
    console.log(argv[2] ? JSON.stringify(info) : info.name + ' 公开条目 ' + info.symbols.length + '，可参与原生编译 ' + info.symbols.filter(s=>s.callable).length)
    return 0
  }
  if (argv[0] === 'pack-module' && argv.length === 3 && /\.eyc$/i.test(argv[1]) && /\.(ycm|yec)$/i.test(argv[2])) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(moduleBytes(resolve(argv[1])))
    const {image:output}=buildSourceModule(new Map([[basename(argv[1]),text]]),/\.yec$/i.test(argv[2])?'yec':'ycm')
    const { info } = inspectModule(basename(argv[2]), output)
    writeFileSync(resolve(argv[2]), output, { flag: 'wx' })
    console.log('已导出 ' + info.symbols.length + ' 个公开子程序到 ' + argv[2])
    return 0
  }
  if (argv.length === 2 && argv[0] === 'check-library') {
    const { id, adapter, sourceText, targets } = readSdkPackage(resolve(argv[1]))
    console.log(id + ' 通过 ABI v1 检查，' + (sourceText ? '源码' : Object.keys(targets).join('/')) + '，命令 ' + adapter.methods.length + ' 条，控件 ' + adapter.units!.length + ' 个')
    return 0
  }
  let arch: string | undefined
  const at = argv.indexOf('--arch')
  if (at >= 0) {
    arch = argv[at+1]
    if (arch !== 'x86' && arch !== 'x64') { console.error(help); return 2 }
    argv.splice(at, 2)
  }
  const staticAt=argv.indexOf('--static')
  if(staticAt>=0)argv.splice(staticAt,1)
  const sdkLibraries = []
  while (argv.includes('--library')) {
    const i = argv.indexOf('--library')
    const directory = argv[i + 1]
    if (!directory || directory.startsWith('--')) { console.error(help); return 2 }
    sdkLibraries.push({ directory: resolve(directory) })
    argv.splice(i, 2)
  }
  const json = argv.includes('--json')
  const [command, input] = argv.filter(arg => arg !== '--json')
  if (!['check', 'build', 'run','package-module'].includes(command) || (command==='package-module' && staticAt>=0) || !input || !/\.epp$/i.test(input) ||
      argv.length !== (json ? 3 : 2) || ((json || staticAt>=0) && command === 'run')) {
    console.error(help)
    return 2
  }
  const path = resolve(input)
  const projectDir = dirname(path)
  const result = buildNativeProject({
    target:command==='package-module'?{outputType:'Module',staticLink:false,packageModule:true}:staticAt>=0?{outputType:'Project',staticLink:true}:undefined,
    projectDir, arch, modulesEnabled: true, sdkLibraries, projectFile: basename(path), checkOnly: command === 'check', mode: command === 'run' ? 'run' : 'compile',
  })
  if (json) {
    const sha256 = result.success && result.outputFile
      ? createHash('sha256').update(readFileSync(result.outputFile)).digest('hex') : undefined
    console.log(JSON.stringify({ ...result, diagnostics: result.diagnostics ?? [], sha256 }))
  } else if (!result.success) console.error(result.error)
  else if (command === 'check') console.log('检查通过')
  else if (command === 'package-module') console.log(result.outputFiles?.join('\n'))
  else if (command === 'build') console.log(result.outputFile)
  if (!result.success) return 1
  if (command !== 'run') return 0
  const child = spawnSync(result.outputFile, [], { cwd: projectDir, stdio: 'inherit' })
  if (child.error) throw child.error
  return child.status ?? 1
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
