import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compile } from './desktop.mjs'
import { inspectPE } from './pe.mjs'

// 不在 PATH 添加外部工具。验证发行包的 EUI 工具、两个 SDK、资源嵌入和独立运行。
export async function runEui(page, env, arch) {
  const dir = join(env.TEMP,'EUI-'+arch)
  mkdirSync(dir)
  const image = join(dir,'image.svg')
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="20" height="20" fill="#2691e3"/></svg>'
  writeFileSync(image,svg)
  writeFileSync(join(dir,'test.epp'),[
    'Version=1','ProjectName=StaticEui','OutputType=WindowsApp','Platform=windows',
    'UiProvider=ycide.eui.selfdraw','UiProviderApiVersion=1','UiProviderPluginVersion=0.1.0',
    'Compiler=ycide.eui-msvc','File=EFW|_启动窗口.efw|1','File=EYC|_启动窗口.eyc|0',
  ].join('\n'))
  writeFileSync(join(dir,'_启动窗口.efw'),JSON.stringify({
    name:'_启动窗口',title:'EUI '+arch,width:320,height:200,sourceFile:'_启动窗口.eyc',
    controls:[{ id:'image',name:'图片1',type:'EUI图片框',libraryId:'eui',typeId:'EuiImage',
      left:10,top:10,width:80,height:80,properties:{ 图片:image } }],
  }))
  writeFileSync(join(dir,'_启动窗口.eyc'),'.版本 2\n.程序集 窗口程序集_启动窗口\n.子程序 __启动窗口_创建完毕\n销毁 ()\n')
  const result = await compile(page,dir,arch,{outputType:'Project',staticLink:true},'_启动窗口.eyc')
  if (!result.success) throw Error(result.error || 'EUI 静态编译失败')
  const run = join(dir,'deploy')
  mkdirSync(run)
  const exe = join(run,'StaticEui.exe')
  copyFileSync(result.outputFile,exe)
  const bytes = readFileSync(exe)
  const pe = inspectPE(bytes)
  if (pe.arch!==arch || pe.dll || !bytes.includes(svg)) throw Error('EUI 架构或资源嵌入有误 '+exe)
  if (pe.imports.some(i=>/^(yc-|vcruntime|msvcp\d|libc\+\+|libunwind|libwinpthread)/i.test(i.dll))) throw Error('EUI 静态包有额外依赖 '+exe)
  const proc = spawnSync(exe,[],{env,cwd:run,windowsHide:true,timeout:20000,encoding:'utf8'})
  if (proc.error || proc.status!==0 || readdirSync(run).length!==1) throw proc.error || Error('EUI 运行失败 '+proc.status+' '+proc.stderr)
  return {arch,embedded:true,exitCode:proc.status,standalone:true}
}
