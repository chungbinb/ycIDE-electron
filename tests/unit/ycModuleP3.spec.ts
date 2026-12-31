import {it,expect} from 'vitest'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {compileYec,readYec} from '../../src/main/yec'
import {buildNativeProject} from '../../src/main/compilers/native/build'
import {inspectModule} from '../../src/main/modules'

const body=`.计次循环首 (4, 序)
数列[序] ＝ 序 * 3
.如果 (序 > 1)
记录.总数 ＝ 记录.总数 + 数列[序]
.否则
记录.总数 ＝ 15
.如果结束
.计次循环尾 ()
返回 (记录.总数)`
it('P3 常用语句无语法回退，保留字面量、空参及成员',()=>{
  const ir=compileYec('',[body+'\n调用 (, “a,b”, {1,2}, -2.5, 4294967296)\n返回 ()'])
  const ops=[]
  for(let i=41+ir.readUInt32LE(37);i<ir.length;i+=5)ops.push(ir[i])
  expect(ops).not.toContain(8) // Statement
  expect(readYec(ir)).toContain('调用 (, “a,b”, {1, 2}, -2.5, 4294967296)')
  expect(readYec(ir)).toContain('记录.总数 ＝ (记录.总数 + 数列[序])')
})
it('按宿主重新绑定旧 IR，拒绝不兼容的内存 ABI',()=>{
  const ir=compileYec('',['返回 (1)'])
  const end=41+ir.readUInt32LE(37)
  const fields=JSON.parse(ir.subarray(41,end).toString())
  const replace=(items:unknown[])=>{
    const metadata=Buffer.from(JSON.stringify(items))
    const result=Buffer.concat([ir.subarray(0,41),metadata,ir.subarray(end)])
    result.writeUInt32LE(metadata.length,37)
    createHash('sha256').update(result.subarray(37)).digest().copy(result,5)
    return result
  }
  expect(readYec(replace(fields.slice(0,2)))).toBe(readYec(ir))
  for(const key of ['block','headerSize','automation']){
    expect(()=>readYec(replace([fields[0],fields[1],{...fields[2],[key]:99}]))).toThrow(/ABI 不兼容/)
  }
})
it('拒绝校验值正确但控制指令损坏的模块',()=>{
  const ir=compileYec('',['.如果真 (真)'])
  ir.writeUInt32LE(0xffffffff,ir.length-4)
  createHash('sha256').update(ir.subarray(37)).digest().copy(ir,5)
  expect(()=>readYec(ir)).toThrow(/损坏/)
})
for(const v of [2,3])for(const arch of ['x86','x64'])for(const ext of ['ycm','yec']){
  it.skipIf(process.platform!=='win32')('P3 V'+v+' '+arch+' '+ext+' 静态编译执行',()=>{
    const root=mkdtempSync(join(process.env.YC_MODULE_DEMO||tmpdir(), 'p3-'+v+'-'+arch+'-'+ext+'-'))
    try{
      const h='.版本 '+v+'\n'
      writeFileSync(join(root,'计算.epp'),'OutputType=Module\nPlatform=windows\nModuleOptions={"format":"'+ext+'"}\nFile=EYC|计算.eyc|1\nFile=EDT|类型.edt|1')
      writeFileSync(join(root,'类型.edt'),h+'.数据类型 结果型, 公开\n.成员 总数, 整数型')
      writeFileSync(join(root,'计算.eyc'),h+`.程序集 运算
.子程序 测试运算, 整数型, 公开
.局部变量 数列, 整数型, , "4"
.局部变量 序, 整数型
.局部变量 记录, 结果型
`+body+(v===3?'\n.子程序 宽度, 整数型, 公开\n返回 (取指针大小 ())':''))
      const result=buildNativeProject({projectDir:root,arch,mode:'compile'})
      expect(result.success,result.error).toBe(true)
      const name='计算.'+ext
      const bytes=readFileSync(result.outputFile.replace(/\.yec$/,'.'+ext))
      if(ext==='yec'){
        expect(inspectModule(name,bytes,true).info.formatVersion).toBe(4)
        expect(bytes.includes(Buffer.from('计次循环首'))).toBe(false)
      }
      const dir=join(root,'调用')
      mkdirSync(join(dir,'modules'),{recursive:true})
      writeFileSync(join(dir,'modules',name),bytes)
      writeFileSync(join(dir,'调用.epp'),'OutputType=Console\nPlatform=windows\nModule=modules/'+name+'\nFile=EYC|启动.eyc|1')
      writeFileSync(join(dir,'启动.eyc'),h+'.程序集 调用\n.子程序 _启动子程序, 整数型\n标准输出 (, 测试运算 ()'+(v===3?', “|”, 宽度 ()':'')+')\n返回 (0)')
      const host=buildNativeProject({projectDir:dir,arch,mode:'compile',target:{outputType:'Project',staticLink:true}})
      expect(host.success,host.error).toBe(true)
      const pe=readFileSync(host.outputFile)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?332:34404)
      const proc=spawnSync(host.outputFile,[],{cwd:dir,windowsHide:true,timeout:5000,encoding:'utf8'})
      expect(proc.status,proc.stderr).toBe(0)
      expect(proc.stdout).toBe('42'+(v===3?(arch==='x86'?'|4':'|8'):''))
      writeFileSync(join(root,'result.txt'),proc.stdout)
    }finally{if(!process.env.YC_MODULE_DEMO)rmSync(root,{recursive:true,force:true,maxRetries:4})}
  },30000)
}
