import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { crc32 } from 'node:zlib'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')
// Original tiny fixtures produced locally with RAR 5.71. Each contains a
// text file, a directory and a five-byte binary file. No executable payload.
const four=Buffer.from('UmFyIRoHAM+QcwAADQAAAAAAAADRdXQgkC4ADAAAAAwAAAACoHXIVeerl10UMAkAIAAAAHNtYWxsLnR4dACw3alNdGlueSBhcmNoaXZlcvB0IJA0AAUAAAAFAAAAAqucDobnq5ddFDAPACAAAABmb2xkZXJcZGVtby5iaW4AsAK+TAABf/7/g0h04JArAAAAAAAAAAAAAgAAAADnq5ddFDAGABAAAABmb2xkZXIAsAK+TMQ9ewBABwA=','base64')
const five=Buffer.from('UmFyIRoHAQAzkrXlCgEFBgAFAQGAgAC9hqyJJQIDC4wABIwAIKB1yFWAAAAJc21hbGwudHh0CgMC3abU4eGS3QF0aW55IGFyY2hpdmVwGEj+LQIDC4UABIUAIKucDoaAAAAR55uu5b2VL+aVsOaNri5iaW4KAwIXbnvd4JLdAQABf/7/Jf67mCACAwsABQAQAAAAAIAAAAbnm67lvZUKAwIXbnvd4JLdAR13VlEDBQQA','base64')
const compressed=Buffer.from('UmFyIRoHAQDz4YLrCwEFBwAGAQGAgIAA/jh1WCUCAwuUAATMCCAsYiGQgAMACWFscGhhLnR4dAoDAju8e93gkt0BxI8RAzP6MCJbbiv9n0kBHZLuKLBwGEj+LQIDC4UABIUAIKucDoaAAAAR55uu5b2VL+aVsOaNri5iaW4KAwIXbnvd4JLdAQABf/7/Jf67mCACAwsABQAQAAAAAIAAAAbnm67lvZUKAwIXbnvd4JLdAR13VlEDBQQA','base64')
const win=process.env.SystemRoot??'C:\\Windows'
const fallback=existsSync(join(win,'..','Program Files','WinRAR','UnRAR.exe'))
const canExtract=process.platform==='win32'&&existsSync(file)&&(fallback||existsSync(join(win,'System32','archiveint.dll')))

// Preserve the header checksum, so rejection must be based on the path.
function withName(name:string){
  const b=Buffer.from(four)
  expect(Buffer.byteLength(name)).toBe(9)
  b.write(name,52,'ascii')
  b.writeUInt16LE(crc32(b.subarray(22,66))&65535,20)
  return b
}
it.skipIf(!canExtract)('原版精易 EC 在 x86 和 x64 校验、计数和安全解压本地 RAR4/5',()=>{
  const broken=Buffer.from(four)
  broken[66]^=1
  const invalid={
    broken, short:five.subarray(0,-8), wrong:Buffer.from('not an archive'),
    traversal:withName('../up.bin'),absolute:withName('D:/up.bin'),device:withName('NUL.a.txt'),
  }
  for(const arch of ['x86','x64'] as const){
    const projectDir=mkdtempSync(join(tmpdir(),'ec-rar-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
      const fixtures={four,five,compressed,...invalid}
      for(const [name,bytes] of Object.entries(fixtures))writeFileSync(join(projectDir,name+'.rar'),bytes)
      mkdirSync(join(projectDir,'existing','folder'),{recursive:true})
      writeFileSync(join(projectDir,'existing','folder','demo.bin'),'keep')
      mkdirSync(join(projectDir,'outside'))
      symlinkSync(join(projectDir,'outside'),join(projectDir,'linked'),'junction')
      const valid=fallback?['four','five','compressed']:['four','five']
      const names=[...valid,...Object.keys(invalid)]
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
${names.map(name=>`标准输出 (, RAR_测试压缩文件 (“${name}.rar”, ), rar_测试文件 (“${name}.rar”, ), rar_取压缩包内的文件数量 (“${name}.rar”, ), RAR_解压文件 (“${name}.rar”, , “${name}-out”), “|”)`).join('\n')}
标准输出 (, RAR_解压文件 (“four.rar”, , “existing”), RAR_解压文件 (“four.rar”, , “linked”), RAR_解压文件 (“four.rar”, , ))`)
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:20000,windowsHide:true})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      expect(run.stdout.split('|')).toEqual([...valid.map(()=>'真真2真'),...Object.keys(invalid).map(()=>'假假0假'),'假假真'])
      const binary=Buffer.from([0,1,127,254,255])
      expect(readFileSync(join(projectDir,'four-out','folder','demo.bin'))).toEqual(binary)
      expect(readFileSync(join(projectDir,'five-out','目录','数据.bin'))).toEqual(binary)
      expect(readFileSync(join(projectDir,'small.txt'),'utf8')).toBe('tiny archive')
      if(fallback)expect(readFileSync(join(projectDir,'compressed-out','alpha.txt'),'utf8')).toBe('ABCDE'.repeat(220))
      for(const name of Object.keys(invalid))expect(existsSync(join(projectDir,name+'-out'))).toBe(false)
      expect(existsSync(join(projectDir,'up.bin'))).toBe(false)
      expect(existsSync(join(projectDir,'outside','small.txt'))).toBe(false)
      expect(existsSync(join(projectDir,'existing','small.txt'))).toBe(false)
      expect(readFileSync(join(projectDir,'existing','folder','demo.bin'),'utf8')).toBe('keep')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  }
},60000)
