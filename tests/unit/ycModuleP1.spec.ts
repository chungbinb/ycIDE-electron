import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { it, expect } from 'vitest'
import { inspectModule } from '../../src/main/modules'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { setCompilerHost, runExecutable, continueDebugExecutable, stopExecutable } from '../../src/main/compiler'

function project(root:string,name:string,kind:string,files:Record<string,string|Buffer>,ref=''){
  const dir=join(root,name)
  mkdirSync(join(dir,'modules'),{recursive:true})
  const manifest=['Version=1','ProjectName='+name,'OutputType='+kind,'Platform=windows','Compiler=ycide.native','ModuleOptions={"format":"both"}']
  for(const [file,content] of Object.entries(files)){
    const type=file.split('.').pop()!.toUpperCase()
    manifest.push('File='+(type==='ECC'?'EYC':type==='BIN'?'RES':type)+'|'+file+'|1')
    writeFileSync(join(dir,file),content)
  }
  if(ref){
    const file=ref.split(/[\\/]/).pop()!
    copyFileSync(ref,join(dir,'modules',file))
    manifest.push('Module=modules/'+file)
  }
  writeFileSync(join(dir,name+'.epp'),manifest.join('\n'))
  return dir
}
for(const language of [2,3])for(const arch of ['x86','x64'])for(const ext of ['ycm','yec']){
  it.skipIf(process.platform!=='win32')('V'+language+' '+arch+' '+ext+' 嵌套依赖、运行和断点',async()=>{
    const root=mkdtempSync(join(process.env.YC_MODULE_DEMO || tmpdir(),'yc-p1-'+language+'-'+arch+'-'+ext+'-'))
    try {
      const h='.版本 '+language+'\n'
      function build(projectDir:string,mode:'compile'|'run'='compile'){
        const r=buildNativeProject({projectDir,arch,mode})
        expect(r.success,r.error).toBe(true)
        return r.outputFile.replace(/\.yec$/,'.'+ext)
      }
      const base=project(root,'基础','Module',{'主.eyc':h+'.程序集 基础\n.子程序 基数, 整数型, 公开\n返回 (20)'})
      const outer=project(root,'计算','Module',{
        '主.eyc':h+'.程序集 运算\n.子程序 计算结果, 整数型, 公开\n.局部变量 对, 数值对\n.局部变量 对象甲, 累加器\n对.左 ＝ 基数 ()\n对.右 ＝ 内部 ()\n累计 ＝ 对象甲.加 (对.左, 对.右)\n返回 (累计)\n.子程序 内部, 整数型\n返回 (#增量 + 取字节集长度 (#样本))',
        '辅助.eyc':h+'.程序集 辅助\n.子程序 另一个结果, 整数型, 公开\n返回 (内部 ())\n.子程序 内部, 整数型\n返回 (7)',
        '变量.egv':h+'.全局变量 累计, 整数型, 公开',
        '常量.ecs':h+'.常量 增量, 19, 公开',
        '类型.edt':h+'.数据类型 数值对, 公开\n.成员 左, 整数型\n.成员 右, 整数型',
        '类.ecc':h+'.程序集 累加器\n.程序集变量 当前, 整数型\n.子程序 _初始化\n当前 ＝ 0\n.子程序 加, 整数型, 公开\n.参数 甲, 整数型\n.参数 乙, 整数型\n当前 ＝ 甲 + 乙\n返回 (当前)',
        '接口.ell':h+'.DLL命令 进程号, 整数型, kernel32.dll, GetCurrentProcessId, 公开',
        '资源_样本.bin':Buffer.from([1,0,255]),
        '模块测试.eyc':h+'.程序集 测试\n.子程序 _启动子程序, 整数型\n.局部变量 答案, 整数型\n答案 ＝ 计算结果 ()\n返回 (答案)\n.子程序 测试专用, , 公开'
      },arch==='x64'?build(base).replace(/\.(yec|ycm)$/,ext==='yec'?'.ycm':'.yec'):build(base))
      const moduleFile=build(outer)
      const bytes=readFileSync(moduleFile)
      const {info}=inspectModule(moduleFile,bytes)
      expect(info.symbols.map(s=>s.name).sort()).toEqual(['计算结果','另一个结果','累计','增量','数值对','累加器','加','进程号','样本'].sort())
      expect(bytes.includes(Buffer.from('测试专用'))).toBe(false)
      if(ext==='yec')expect(bytes.includes(Buffer.from('内部'))).toBe(false)
      const host=project(root,'调用','Console',{'主.eyc':h+'.程序集 调用\n.子程序 _启动子程序, 整数型\n.局部变量 甲, 数值对\n.局部变量 实例, 累加器\n甲.左 ＝ 计算结果 ()\n标准输出 (, 甲.左, “|”, 累计, “|”, 实例.加 (#增量, 取字节集长度 (#样本)), “|”, 进程号 () > 0, “|”, 另一个结果 ())\n返回 (0)'},moduleFile)
      const exe=build(host)
      const proc=spawnSync(exe,[],{cwd:dirname(exe),windowsHide:true,encoding:'utf8',timeout:5000})
      expect(proc.status,proc.stderr).toBe(0)
      expect(proc.stdout).toBe('42|42|22|真|7')
      expect(spawnSync(build(outer,'run'),[],{windowsHide:true,timeout:5000}).status).toBe(42)
      setRuntimeEnv({appPath:resolve('.'),isPackaged:false,userDataPath:root,appVersion:'test'})
      const debug=buildNativeProject({projectDir:outer,arch,mode:'run',debug:true,breakpoints:{'模块测试.eyc':[6],'主.eyc':[8]}})
      expect(debug.success,debug.error).toBe(true)
      let log=''
      let exit!:(code:number|null)=>void
      const done=new Promise<number|null>(ok=>{exit=ok})
      setCompilerHost({emitOutput:m=>{log+=m.text+'\n';if(m.text==='__YCDBG_BREAK_END__')continueDebugExecutable('continue')},
        notifyProcessExit:exit,requestFocusIdeWindow:()=>{},openPathExternally:async()=>''})
      expect(runExecutable(debug.outputFile,outer,true)).toBe(true)
      const timer=setTimeout(()=>{stopExecutable();exit(null)},8000)
      const rc=await done
      clearTimeout(timer)
      expect(rc,log).toBe(42)
      expect(log).toContain('__YCDBG_BREAK_BEGIN__|主.eyc|8')
      expect(log).toContain('__YCDBG_BREAK_BEGIN__|模块测试.eyc|6')
      expect(log).toContain('__YCDBG_VAR__|答案|整数型|42')
    } finally {if(!process.env.YC_MODULE_DEMO)rmSync(root,{recursive:true,force:true,maxRetries:5})}
  },20000)
}
