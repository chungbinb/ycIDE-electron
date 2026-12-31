import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { it, expect } from 'vitest'
import { inspectModule } from '../../src/main/modules'
import { buildNativeProject } from '../../src/main/compilers/native/build'

for (const language of [2,3]) for (const arch of ['x86','x64']) {
  it.skipIf(process.platform!=='win32')('V'+language+' '+arch+' 模块工程双格式导出、跨架构引用运行',()=>{
    const root=mkdtempSync(join(tmpdir(),'yc-module-'))
    try {
      const options={format:'both',language,author:'测试',description:'计算模块',version:'1.2.3'}
      const manifest='Platform=windows\nFile=EYC|主.eyc|1\n'
      writeFileSync(join(root,'计算.epp'),manifest+'OutputType=Module\nModuleOptions='+JSON.stringify(options))
      const fn=['.版本 '+language,'.程序集 计算','.子程序 求和, 整数型, 公开, 求和说明','.参数 甲, 整数型','.参数 乙, 整数型',
        '.局部变量 私有值, 整数型',"' 不分发的注释",'私有值 ＝ 甲 + 乙','返回 (私有值)']
      if(language===3)fn.push('.子程序 宽度, 整数型, 公开','.局部变量 地址, 指针型',
        '.如果编译 (#目标架构 ＝ #架构_x86)','返回 (取指针大小 ())','.否则编译','返回 (取数据类型大小 (指针型))','.如果编译结束')
      writeFileSync(join(root,'主.eyc'),fn.join('\n'))
      const result=buildNativeProject({projectDir:root,mode:'compile',arch})
      expect(result.success,result.error).toBe(true)
      for(const ext of ['ycm','yec'] as const){
        const override=buildNativeProject({projectDir:root,mode:'compile',arch,target:{outputType:'Module',staticLink:false,moduleFormat:ext}})
        expect(override.outputFile.endsWith('.'+ext),override.error).toBe(true)
        const file=join(dirname(result.outputFile),'计算.'+ext)
        const bytes=readFileSync(file)
        expect(bytes.includes(Buffer.from('.子程序'))).toBe(ext==='ycm')
        if(ext==='yec'){
          expect(bytes.includes(Buffer.from('私有值'))).toBe(false)
          expect(bytes.includes(Buffer.from('不分发的注释'))).toBe(false)
          const bad=Buffer.from(bytes)
          bad[bad.length-1]^=1
          expect(()=>inspectModule(file,bad)).toThrow(/损坏/)
        }
        const {info}=inspectModule(file,bytes)
        expect(info.metadata).toMatchObject({author:'测试',version:'1.2.3'})
        expect(info.symbols[0]).toMatchObject({name:'求和',description:'求和说明'})
        const dir=join(root,ext)
        mkdirSync(join(dir,'modules'),{recursive:true})
        copyFileSync(file,join(dir,'modules','计算.'+ext))
        writeFileSync(join(dir,'引用.epp'),manifest+'OutputType=Console\nModule=modules/计算.'+ext)
        writeFileSync(join(dir,'主.eyc'),'.版本 '+(ext==='yec'?3:2)+'\n.程序集 主\n.子程序 _启动子程序, 整数型\n标准输出 (, 求和 (19,23)'+(language===3?', 宽度 ()':'')+')\n返回 (0)')
        for(const target of ['x86','x64']){
          const use=buildNativeProject({projectDir:dir,mode:'compile',arch:target})
          expect(use.success,use.error).toBe(true)
          const proc=spawnSync(use.outputFile,[],{cwd:dirname(use.outputFile),windowsHide:true,encoding:'utf8',timeout:5000})
          expect(proc.status,proc.stderr).toBe(0)
          expect(proc.stdout).toBe('42'+(language===3?(target==='x86'?'4':'8'):''))
        }
      }
    } finally { rmSync(root,{recursive:true,force:true,maxRetries:4}) }
  })
}
