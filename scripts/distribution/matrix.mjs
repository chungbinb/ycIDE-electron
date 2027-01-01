import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { clang, compareOutput, createProject, fixtureData, suite } from '../compiler-fixtures.mjs'
import { fileHash, save } from './archive.mjs'
import { compile, desktop, installSdk } from './desktop.mjs'
import { inspectPE } from './pe.mjs'

export const architectures = ['x86','x64']
export const backends = ['native','zig','llvm']

function inside(folder, file) {
  const rel = relative(folder,file)
  if (rel.startsWith('..') || isAbsolute(rel)) throw Error('生成物不在工程目录内 '+file)
}

function runProgram({ id, arch, backend, project, outputFile, binaryDir, env, sdk, expected }) {
  inside(project,outputFile)
  if (!existsSync(outputFile)) throw Error('未生成 '+outputFile)
  const pe = inspectPE(readFileSync(outputFile))
  if (pe.arch !== arch || pe.dll) throw Error('程序架构或类型不符 '+outputFile+' '+pe.arch)
  if (backend === 'native' && existsSync(join(project,'temp/main.cpp'))) throw Error('自研编译意外走了 C++ 生成路径')
  // 模拟用户把产物复制到另一台机器。没有项目源码、IDE、工具链或上一轮的输出。
  const dir = join(project,'deploy-'+backend)
  mkdirSync(dir)
  const exe = join(dir,basename(outputFile))
  copyFileSync(outputFile,exe)
  const libs = readdirSync(binaryDir).filter(f=>/\.dll$|^yc-core-host\.exe$/i.test(f))
  for (const name of libs) {
    const src = join(binaryDir,name)
    const info = inspectPE(readFileSync(src))
    if (name.endsWith('.dll') && (!info.dll || info.arch !== arch)) throw Error('运行库混装 '+name+' '+info.arch)
    copyFileSync(src,join(dir,name))
  }
  if (id==='sdk' || id==='sdk-object') {
    const dll = 'yc-democalc-v1.dll'
    const src = join(dirname(sdk),arch==='x86'?'x86.dll':'x86_64.dll')
    if (!libs.includes(dll) || fileHash(join(dir,dll)) !== fileHash(src)) throw Error('未部署正确的 SDK '+arch+' '+dll)
  }
  const proc = spawnSync(exe,[],{env,cwd:dir,windowsHide:true,timeout:20000,encoding:'utf8'})
  if (proc.error || proc.status!==0) throw proc.error || Error('退出码 '+proc.status+' '+proc.stderr)
  const output = id==='window' ? readFileSync(join(dir,'matrix-result.txt'),'utf8').replaceAll('\0','') : proc.stdout
  return { ...compareOutput(output,expected), machine:pe.arch, exitCode:proc.status, libs }
}

export async function runMatrix({ folder, work, tools, sdk, inspectZig = async () => {} }) {
  const rows = []
  const report = join(work,'matrix.json')
  for (const mode of ['native','zig']) {
    const home = join(work,mode)
    await desktop(folder,home,async ({ app, page, env }) => {
      if (mode==='zig') {
        const zigPath = resolve(tools,'zig/zig.exe')
        const settings = await page.evaluate(zigPath => window.api.settings.save({ compilerZigPath:zigPath, compilerOptimizeLevel:'O2' }),zigPath)
        if (settings.compilerZigPath!==zigPath) throw Error('外置 Zig 路径未生效')
      }
      const loaded = await installSdk(app,page,sdk)
      if (!loaded?.success) throw Error('示例库加载失败 '+JSON.stringify(loaded))
      for (const id of suite) for (const arch of architectures) {
        const project = join(env.TEMP,id+'-'+arch)
        const {expected} = fixtureData(id)
        createProject(project,id,'ycide.'+mode)
        let generatedDir
        for (const backend of mode==='native' ? ['native'] : ['zig','llvm']) {
          const row = { id,arch,backend,status:'编译失败',expected }
          const start = performance.now()
          try {
            // LLVM 与 B 一致，使用真包生成的 C++ 和包内支持库，单独调用外置 clang/LLD。
            const result = backend==='llvm'
              ? await clang(project,arch,{tools,app:folder,env})
              : await compile(page,project,arch)
            if (!result.success || !result.outputFile) throw Error(result.error || '未生成可执行文件')
            if (backend==='zig' && !existsSync(join(project,'temp/main.cpp'))) throw Error('Zig 未生成 C++')
            if (backend!=='llvm') generatedDir=dirname(result.outputFile)
            row.status='运行失败'
            Object.assign(row,runProgram({ id, arch, backend, project, outputFile:result.outputFile,
              binaryDir:generatedDir || join(project,'output','windows',arch), env, sdk, expected }))
          } catch(e) {
            row.error=e.message
            if (/timeout|超时/i.test(e.message)) row.status='超时'
          }
          row.elapsedMs=Math.round(performance.now()-start)
          rows.push(row)
          save(report,rows)
          console.log(backend,arch,id,row.status,row.elapsedMs+'ms',row.error?.slice(0,290) || row.diff)
        }
      }
      if (mode==='zig') await inspectZig(page,env)
    })
  }
  return rows
}

export function verifyMatrix(rows) {
  const errors = []
  for (const id of suite) for (const arch of architectures) for (const backend of backends) {
    const matches=rows.filter(row=>row.id===id && row.arch===arch && row.backend===backend)
    const row=matches[0]
    if (matches.length!==1 || row.status!=='通过' || row.exitCode!==0 || row.machine!==arch ||
        row.diff?.length!==0 || JSON.stringify(row.actual)!==JSON.stringify(row.expected) ||
        JSON.stringify(row.actual)!==JSON.stringify(fixtureData(id).expected)) {
      errors.push([id,arch,backend,row?.error||row?.status||'缺少结果'].join(' '))
    }
  }
  if (rows.length!==architectures.length*backends.length*suite.length) errors.push('组合总数不符')
  if (errors.length) throw Error(errors.join('\n'))
}
