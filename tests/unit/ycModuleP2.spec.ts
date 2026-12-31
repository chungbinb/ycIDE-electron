import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import AdmZip from 'adm-zip'
import {it,expect} from 'vitest'
import {buildNativeProject} from '../../src/main/compilers/native/build'
import {inspectModule} from '../../src/main/modules'
import {linkModules} from '../../src/main/moduleLinker'
import {buildModuleBundle} from '../../src/main/compilers/native/moduleOutput'
import {openIndex} from '../../src/main/ycIndex'
import {compileYec} from '../../src/main/yec'

const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const metadata={name:'计算',version:'1.1.0',author:'测试',description:'接口验证'}
const pack=(source:string,arch='x64')=>buildModuleBundle(new Map([['计算.eyc',source]]),new Map(),new Set(['计算.eyc']),'yec',metadata,arch,[])
const sample='.版本 2\n.程序集 计算\n.子程序 求和, 整数型, 公开\n.参数 数, 整数型\n返回 (数 + 2)'
it('独立索引浏览，旧版读取，内容损坏与伪造的接口均拒绝',()=>{
  const image=pack(sample).image
  const view=inspectModule('计算.yec',image,true)
  expect(view.bundle).toBeUndefined()
  expect(view.info).toEqual(inspectModule('计算.yec',image).info)
  expect(view.info.architectures).toEqual(['x86','x64'])
  const previous=openIndex(image,{path:'',name:'',dependencies:[],symbols:[]})!.image
  expect(inspectModule('计算.yec',previous).info.symbols[0].name).toBe('求和')
  const old=compileYec('.模块版本 1',[sample.slice(sample.indexOf('.子程序'))])
  expect(inspectModule('旧.yec',old).info.symbols[0].name).toBe('求和')
  const changed=Buffer.from(image)
  const pos=changed.indexOf(Buffer.from('求和'))
  expect(pos).toBeGreaterThan(40)
  Buffer.from('相减').copy(changed,pos)
  expect(()=>inspectModule('计算.yec',changed,true)).toThrow(/损坏/)
  createHash('sha256').update(changed.subarray(37)).digest().copy(changed,5)
  expect(()=>inspectModule('计算.yec',changed)).toThrow(/不一致/)
})
it('只通过 x86 检查时不标记为通用模块，拒绝 x64 引用',()=>{
  const root=mkdtempSync(join(tmpdir(),'yc-limit-'))
  try{
    const image=pack('.版本 3\n.程序集 示例\n.子程序 测试, 整数型, 公开\n.如果编译 (#目标架构 ＝ #架构_x64)\n缺少实现 ()\n.如果编译结束\n返回 (42)','x86').image
    expect(inspectModule('单目标.yec',image,true).info.architectures).toEqual(['x86'])
    mkdirSync(join(root,'modules'))
    writeFileSync(join(root,'modules/单目标.yec'),image)
    expect(()=>linkModules(root,['modules/单目标.yec'],new Map(),undefined,undefined,'x64')).toThrow(/仅支持 x86/)
  }finally{rmSync(root,{recursive:true,force:true})}
})
for(const language of [2,3])it.skipIf(process.platform!=='win32')('V'+language+' 分发包可复现，解压后双架构独立运行',()=>{
  const root=mkdtempSync(join(tmpdir(),'yc-distribute-'))
  try{
    writeFileSync(join(root,'计算.epp'),'OutputType=Module\nPlatform=windows\nModuleOptions={"format":"both"}\nFile=EYC|代码.eyc|1')
    const source=sample.replace('.版本 2','.版本 '+language).replace('返回 (数 + 2)',
      ".局部变量 私有中间值, 整数型\n' 模块内注释\n私有中间值 ＝ (数 + 2) * 3\n返回 (辅助 (私有中间值))\n.子程序 辅助, 整数型\n.参数 值, 整数型\n返回 (值 - 3)")+
      (language===3?'\n.子程序 宽度, 整数型, 公开\n返回 (取指针大小 ())':'')
    writeFileSync(join(root,'代码.eyc'),source)
    const seen=new Map<string,string>()
    for(const arch of ['x86','x64']){
      const result=buildNativeProject({projectDir:root,arch,mode:'compile',target:{outputType:'Module',staticLink:false,packageModule:true}})
      expect(result.success,result.error).toBe(true)
      expect(result.outputFiles).toHaveLength(2)
      for(const path of result.outputFiles!){
        const ext=path.endsWith('.yec.zip')?'yec':'ycm'
        const bytes=readFileSync(path)
        if(seen.has(ext))expect(hash(bytes)).toBe(seen.get(ext))
        seen.set(ext,hash(bytes))
        const zip=new AdmZip(bytes)
        const file='计算.'+ext
        expect(zip.getEntries().map(e=>e.entryName)).toEqual([file,'接口.json','说明.txt','SHA256SUMS'])
        const module=zip.readFile(file)!
        expect(zip.readAsText('SHA256SUMS')).toContain(hash(module))
        expect(JSON.parse(zip.readAsText('接口.json')).sha256).toBe(hash(module))
        if(ext==='yec')for(const hidden of ['模块内注释','私有中间值','辅助','.子程序'])expect(module.includes(Buffer.from(hidden))).toBe(false)
        const dir=join(root,ext,arch)
        mkdirSync(join(dir,'modules'),{recursive:true})
        writeFileSync(join(dir,'modules',file),module)
        writeFileSync(join(dir,'测试.epp'),'OutputType=Console\nPlatform=windows\nModule=modules/'+file+'\nFile=EYC|启动.eyc|1')
        writeFileSync(join(dir,'启动.eyc'),'.版本 2\n.程序集 测试\n.子程序 _启动子程序, 整数型\n标准输出 (, 求和 (13)'+(language===3?', 宽度 ()':'')+')\n返回 (0)')
        const host=buildNativeProject({projectDir:dir,arch,mode:'compile'})
        expect(host.success,host.error).toBe(true)
        const proc=spawnSync(host.outputFile,[],{cwd:dirname(host.outputFile),windowsHide:true,timeout:5000,encoding:'utf8'})
        expect(proc.status,proc.stderr).toBe(0)
        expect(proc.stdout).toBe('42'+(language===3?(arch==='x86'?'4':'8'):''))
      }
    }
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:4})}
})
