import AdmZip from 'adm-zip'
import { expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { loadPlugins } from '../../src/shared/plugin/builtinPlugins'
import { resolveMenubar, matchKeybinding } from '../../src/shared/plugin/contributions'
import { buildTargetMenus } from '../../src/shared/plugin/workbenchMenus'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { buildSourceModule } from '../../src/main/compilers/native/moduleOutput'
import { validateBuildTarget, windowsOutputs } from '../../src/shared/buildTargets'
import { inspectModule } from '../../src/main/modules'

it('指定类型菜单不占用 Ctrl+1 至 Ctrl+4，保留 F5 和 Ctrl+F7',()=>{
  const {model}=loadPlugins({platform:'windows',host:'electron'})
  const menus=(enabled:boolean)=>resolveMenubar(model,{
    platform:'windows',showMnemonics:true,context:{projectOpen:enabled,compilerAvailable:true},
    dynamicSubmenus:buildTargetMenus(enabled),
  }).find(m=>m.id==='build')!.items
  for (const enabled of [true,false]) {
    const items=menus(enabled)
    expect(items[0]).toMatchObject({command:'build:compile'})
    expect(items[1]).toMatchObject({command:'build:static',label:'静态编译(S)',enabled})
    expect(items[1]).toMatchObject({ shortcut: undefined, accelerator: undefined })
  }
  const groups=menus(true).filter(m=>m.kind==='submenu')
  expect(groups.map(g=>g.label)).toEqual(['编译为指定类型(M)','静态编译为指定类型(T)'])
  const match=(key:string,ctrlKey=true)=>matchKeybinding(model,{key,code:key.length===1?'Digit'+key:key,
    ctrlKey,metaKey:false,altKey:false,shiftKey:false},'windows',{})
  for(const [i,outputType] of ['WindowsApp','Console','DynamicLibrary','Module'].entries()){
    const command={command:'build:as',args:[outputType]}
    expect(match(String(i+1))).toBeNull()
    expect(groups[0].items[i]).toMatchObject({...command,enabled:true})
    for (const group of groups) {
      expect(group.items[i]).not.toHaveProperty('shortcut')
      expect(group.items[i]).not.toHaveProperty('accelerator')
    }
    expect(groups[1].items[i]).toMatchObject({command:'build:staticAs',args:[outputType],enabled:true})
  }
  expect(menus(false).filter(m=>m.kind==='submenu').flatMap(g=>g.items).every(m=>m.kind==='command'&&!m.enabled)).toBe(true)
  expect(match('F7')?.command).toBe('build:compile')
  expect(match('F5',false)?.command).toBe('build:run')
})

it('拒绝无效目标和无法独立引用的源码模块',()=>{
  expect(validateBuildTarget({outputType:'Console',staticLink:false},'linux','x64')).toContain('Windows')
  expect(validateBuildTarget({outputType:'Module',staticLink:true},'windows','arm64')).toContain('x86')
  const pack=(body:string)=>buildSourceModule(new Map([['主.eyc','.版本 2\n.程序集 主\n'+body]]))
  expect(()=>pack('.子程序 私有')).toThrow(/公开/)
  expect(()=>pack('.子程序 入口, , 公开\n内部 ()\n.子程序 内部')).toThrow(/内部/)
})

const config='OutputType=Console\nPlatform=windows\nFile=EYC|主.eyc|1\n'
const content=`.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
标准输出 (, “OK”, Add (3))
返回 (7)
.子程序 Add, 整数型, 公开
.参数 数, 整数型
返回 (数 + 5)`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32')(arch+' 静态编译合并多个源文件、引用模块、资源和压缩库，单独复制可执行',()=>{
    const dir=mkdtempSync(join(tmpdir(),'yc-single-'))
    const projectDir=join(dir,'工程'), isolated=join(dir,'发布')
    try {
      mkdirSync(join(projectDir,'modules'),{recursive:true})
      mkdirSync(isolated)
      const configText=config.replace('Console','WindowsConsole')+'File=EYC|辅助.eyc|0\nFile=RES|资源_示例.bin|0\nModule=modules/demo.ycm\n'
      writeFileSync(join(projectDir,'演示.epp'),configText)
      const sample=Buffer.from([0,1,255,3])
      writeFileSync(join(projectDir,'资源_示例.bin'),sample)
      writeFileSync(join(projectDir,'modules/demo.ycm'),buildSourceModule(new Map([['公开.eyc',content]])).image)
      writeFileSync(join(projectDir,'辅助.eyc'),'.版本 2\n.程序集 辅助\n.子程序 计算值, 整数型, 公开\n返回 (Add (取字节集长度 (#示例)))')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.支持库 ecompress
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 压缩器, ZIP压缩
置压缩解压UTF8字符集 (真)
标准输出 (, 计算值 ())
返回 (压缩器.字节集压缩 (#示例, “out.zip”, “sample.bin”))`)
      const result=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true,target:{outputType:'Project',staticLink:true}})
      expect(result.error).toBeUndefined()
      expect(readdirSync(dirname(result.outputFile))).toEqual(['演示.exe'])
      const file=join(isolated,'演示.exe')
      copyFileSync(result.outputFile,file)
      rmSync(projectDir,{recursive:true,force:true})
      const run=spawnSync(file,[],{encoding:'utf8',cwd:isolated,windowsHide:true,timeout:10000})
      expect(run.status,run.stderr).toBe(1)
      expect(run.stdout).toBe('9')
      expect(new AdmZip(join(isolated,'out.zip')).readFile('sample.bin')).toEqual(sample)
    } finally { rmSync(dir,{recursive:true,force:true,maxRetries:3}) }
  },90000)

  it.skipIf(process.platform!=='win32')(arch+' 窗口工程切换子系统后保留窗口事件并可静态调用核心库',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'yc-form-target-'))
    try {
      for(const file of ['原生窗口.epp','_启动窗口.efw','_启动窗口.eyc']){
        copyFileSync(resolve('tests/fixtures/native-window',file),join(projectDir,file))
      }
      const editor=new Map([['_启动窗口.eyc',`.版本 2
.程序集 窗口程序集_启动窗口
.子程序 __启动窗口_创建完毕
标准输出 (, 到大写 (“ok”))
销毁 ()`]])
      for(const outputType of ['WindowsApp','Console'] as const){
        const result=buildNativeProject({projectDir,arch,mode:'compile',target:{outputType:outputType==='WindowsApp'?'Project':outputType,staticLink:true}},editor)
        expect(result.error).toBeUndefined()
        const bytes=readFileSync(result.outputFile)
        expect(bytes.readUInt16LE(bytes.readUInt32LE(60)+92)).toBe(outputType==='WindowsApp'?2:3)
        expect(readdirSync(dirname(result.outputFile))).toEqual(['原生窗口.exe'])
        const run=spawnSync(result.outputFile,[],{cwd:projectDir,encoding:'utf8',windowsHide:true,timeout:5000})
        expect(run.status,run.stderr).toBe(0)
        expect(run.stdout).toBe('OK')
      }
    } finally { rmSync(projectDir,{recursive:true,force:true,maxRetries:3}) }
  },60000)

  it.skipIf(process.platform!=='win32')(arch+' 普通和静态四种产物可运行、加载或引用，工程类型保持不变',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'yc-target-'))
    try{
      const project=join(projectDir,'demo.epp')
      writeFileSync(project,config)
      writeFileSync(join(projectDir,'主.eyc'),content.replace('数 + 5','数 + 2'))
      const editor=new Map([['主.eyc',content]])
      const consumer=join(projectDir,'引用')
      mkdirSync(join(consumer,'modules'),{recursive:true})
      writeFileSync(join(consumer,'使用.epp'),config+'Module=modules/demo.ycm\n')
      writeFileSync(join(consumer,'主.eyc'),'.版本 2\n.程序集 调用\n.子程序 _启动子程序, 整数型\n返回 (Add (10))')
      // Build the DLL consumer with the same independent compiler.
      const hostDir=join(projectDir,'host')
      mkdirSync(hostDir)
      writeFileSync(join(hostDir,'host.epp'),config+'File=ELL|DLL.ell|0\n')
      writeFileSync(join(hostDir,'DLL.ell'),'.版本 2\n.DLL命令 求和, 整数型, demo.dll, Add\n.参数 数, 整数型')
      writeFileSync(join(hostDir,'主.eyc'),'.版本 2\n.程序集 宿主\n.子程序 _启动子程序, 整数型\n返回 (求和 (6))')
      const builtHost=buildNativeProject({projectDir:hostDir,arch,mode:'compile'})
      expect(builtHost.error).toBeUndefined()
      const host=builtHost.outputFile
      const paths=new Set<string>()
      for(const staticLink of [false,true])for(const {type:outputType} of windowsOutputs){
        const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true,target:{outputType,staticLink}},editor)
        expect(r.error,outputType).toBeUndefined()
        const file=r.outputFile,dir=dirname(file)
        paths.add(file)
        expect(readFileSync(project,'utf8')).toBe(config)
        const image=readFileSync(file)
        if(outputType==='Module'){
          expect(inspectModule(file,image).info.symbols.map(s=>s.name)).toEqual(['Add'])
          copyFileSync(file,join(consumer,'modules/demo.ycm'))
          const use=buildNativeProject({projectDir:consumer,arch,mode:'compile',modulesEnabled:true})
          expect(use.error).toBeUndefined()
          expect(spawnSync(use.outputFile,[],{cwd:consumer,windowsHide:true,timeout:10000}).status).toBe(15)
          continue
        }
        const pe=image.readUInt32LE(60)
        expect(image.readUInt16LE(pe+4)).toBe(arch==='x86'?0x14c:0x8664)
        const dll=outputType==='DynamicLibrary'
        expect(!!(image.readUInt16LE(pe+22)&0x2000)).toBe(dll)
        if(!dll)expect(image.readUInt16LE(pe+92)).toBe(outputType==='WindowsApp'?2:3)
        if(staticLink)expect(readdirSync(dir)).toEqual(['demo.'+(dll?'dll':'exe')])
        if(dll)copyFileSync(host,join(dir,'host.exe'))
        const run=spawnSync(dll?join(dir,'host.exe'):file,[],{cwd:dir,encoding:'utf8',windowsHide:true,timeout:10000})
        expect(run.status,JSON.stringify([outputType,staticLink,run.stderr])).toBe(dll?11:7)
        expect(run.stdout).toBe('OK8')
      }
      expect(paths.size).toBe(8)
      const normal=buildNativeProject({projectDir,arch,mode:'compile'})
      expect(normal.error).toBeUndefined()
      expect(paths.has(normal.outputFile)).toBe(false)
      expect(spawnSync(normal.outputFile,[],{cwd:projectDir,encoding:'utf8',windowsHide:true,timeout:10000}).stdout).toBe('OK5')
      writeFileSync(project,config.replace('Console','DynamicLibrary'))
      const current=buildNativeProject({projectDir,arch,mode:'compile',target:{outputType:'Project',staticLink:true}},editor)
      expect(current.error).toBeUndefined()
      expect(current.outputFile).toBe(join(projectDir,'build','native','windows-'+arch,'static-dll','demo.dll'))
      expect(spawnSync(join(dirname(current.outputFile),'host.exe'),[],{cwd:dirname(current.outputFile),windowsHide:true,timeout:10000}).status).toBe(11)
    }finally{rmSync(projectDir,{recursive:true,force:true,maxRetries:3})}
  },120000)
}
