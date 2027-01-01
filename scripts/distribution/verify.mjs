import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir, release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { auditArchive, baseline, compareFiles, inventory, save, unpack } from './archive.mjs'
import { buildCandidate, json, root } from './build.mjs'
import { auditBinary, auditRuntime, loadRuntimes, runtimeContract } from './runtime.mjs'
import { auditMetadata, checkRegistration } from './metadata.mjs'
import { runFaults, sdkFaults } from './negative.mjs'
import { desktop } from './desktop.mjs'
import { runLibraries, runZigExamples } from './libraries.mjs'
import { runEui } from './eui.mjs'
import { architectures, runMatrix, verifyMatrix } from './matrix.mjs'
import { assertEvidence, checkViewer, evidencePath, releaseEvidence } from './evidence.mjs'
import { buildSdkPackage } from '../compiler-fixtures.mjs'
import { writeReports } from './reports.mjs'

const options = parseArgs({options:{
  archive:{type:'string'}, manifest:{type:'string'}, work:{type:'string'}, tools:{type:'string'},
  'audit-only':{type:'boolean'}, 'update-evidence':{type:'boolean'}
}}).values
if (process.platform!=='win32' || process.arch!=='x64') throw Error('需要 Windows x64 宿主和 x64 Node.js')
if (options.manifest && !options.archive) throw Error('--manifest 需要同时指定 --archive')
if (options['update-evidence'] && options['audit-only']) throw Error('静态核对不能生成实测证据')
const parent = resolve(options.work || tmpdir())
mkdirSync(parent,{recursive:true})
const work = mkdtempSync(join(parent,'ycIDE-E-'))
const folder = join(work,'app')
const tools = resolve(options.tools || join(root,'compiler'))
const issues = []
const report = {started:new Date().toISOString(), system:release(), host:process.arch, issues}
const issue = (code,path,detail) => {
  issues.push({code,path,detail})
  console.error(code,path,detail)
}
function requireClean(step) {
  if (issues.length) throw Error(step+'发现 '+issues.length+' 项问题，详见 '+join(work,'verification.json'))
}
function version(tool) {
  const path=join(tools,tool)
  if (!existsSync(path)) throw Error('完整测试需要外置工具 '+path)
  return execFileSync(path,[tool.includes('zig')?'version':'--version'],{encoding:'utf8',windowsHide:true}).split(/\r?\n/)[0]
}

async function verify() {
  console.log('验证目录',work)
  const archive = options.archive ? resolve(options.archive) : buildCandidate(work).archive
  console.log('候选包',archive)
  const manifest = options.manifest ? json(resolve(options.manifest)) : baseline(archive,join(dirname(archive),'win-unpacked'))
  save(join(work,'files.json'),manifest)
  unpack(archive,folder,manifest)
  report.archive=auditArchive(folder,manifest,issue)
  const contract=runtimeContract()
  report.runtime=auditRuntime(folder,contract,issue,manifest.files)
  report.metadata=auditMetadata(folder,issue)
  requireClean('发行文件、支持库和 PE 检查')
  report.faults=runFaults(folder,work,contract)
  console.log('完整性检查通过',report.archive.files,'个文件，支持库',report.metadata.libraries.length,'个，故障用例',report.faults.length,'项')
  if (options['audit-only']) {
    console.log('仅核对静态文件，未加载 DLL、启动 IDE 或运行示例')
    return 'audit'
  }

  // 至此才执行本地可信候选包。辅助加载器和示例库由外部测试进程编译。
  report.tools={ zig:version('zig/zig.exe'), llvm:version('llvm/bin/clang.exe') }
  report.loaded=loadRuntimes(folder,work,tools,contract,issue)
  requireClean('运行库加载')
  const sdkDir=join(work,'sdk')
  mkdirSync(sdkDir)
  const sdk=await buildSdkPackage(sdkDir,join(folder,'resources/sdk/native'),tools)
  for (const arch of architectures) {
    auditBinary(sdkDir,{path:arch==='x86'?'x86.dll':'x86_64.dll',arch,dll:true,symbols:['yc_abi_v1','yc_invoke','yc_register']},issue)
  }
  requireClean('SDK 架构与导出')

  // 先在空配置中运行发行包自带功能。每个阶段各自使用新的用户目录和临时目录。
  report.eui=[]
  await desktop(folder,join(work,'bundled'),async ({app,page,env})=>{
    const prior=options['update-evidence'] ? undefined : json(evidencePath)
    report.registered=await checkRegistration(page,folder,report.metadata,issue,prior?.samples)
    requireClean('实际注册表')
    if (prior) report.viewer=await checkViewer(page,prior)
    report.faults.push(...await sdkFaults({app,page},sdk,folder,work))
    report.libraries=await runLibraries(page,env,contract,work,report.metadata)
    for (const arch of architectures) {
      try { report.eui.push(await runEui(page,env,arch)) }
      catch(e) { issue('execution','lib/eui/'+arch,e.message) }
    }
  })
  for (const row of report.libraries) if (row.status!=='通过') issue('execution','lib/'+row.id+'/'+row.arch+'/'+row.mode,row.error)
  report.zigLibrary=[]
  report.matrix=await runMatrix({folder,work,tools,sdk,inspectZig:async (page,env)=>{
    await runZigExamples(page,env,report.zigLibrary,issue)
  }})
  compareFiles(manifest.files,inventory(folder),issue)
  verifyMatrix(report.matrix)
  requireClean('双架构实测及运行后文件复核')
  const evidence=releaseEvidence(folder,report)
  if (options['update-evidence']) {
    save(evidencePath,evidence)
    console.log('已更新本地证据，请重新构建并完整验收含新证据的发行包')
    return 'evidence'
  }
  assertEvidence(evidence)
  writeReports(work,report)
  console.log('完整验收通过，兼容性和文档覆盖率报告',join(work,'report.md'))
  return 'passed'
}

try {
  report.status=await verify()
} catch(e) {
  report.status='failed'
  report.error=e.message
  console.error(e)
  process.exitCode=1
} finally {
  report.finished=new Date().toISOString()
  save(join(work,'verification.json'),report)
}
