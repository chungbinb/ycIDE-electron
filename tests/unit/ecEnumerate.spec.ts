import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')

it.skipIf(process.platform!=='win32'||!existsSync(file))('精易成品 EC 双架构文件枚举保留宽字节集、深度、队列次序及回调签名',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-enumerate-'))
  const root=join(projectDir,'测试')
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    for(const sub of ['A','B']){
      mkdirSync(join(root,sub,'下层'),{recursive:true})
      writeFileSync(join(root,sub,sub+'.txt'),'')
      writeFileSync(join(root,sub,'下层',sub+'1.txt'),'')
    }
    writeFileSync(join(root,'中文.txt'),'')
    writeFileSync(join(root,'其他.md'),'')
    const program=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 目录, 字节集
.局部变量 文件, 字节集, , "0"
.局部变量 文本, 文本型, , "0"
.局部变量 数量, 整数型
目录 = 编码_Ansi到Unicode (“${root}”, )
加入成员 (文件, { 0, 0 })
数量 = 文件_枚举W (目录, 编码_Ansi到Unicode (“*.txt”, ), 文件, 假, 假)
标准输出 (, 数量, “|”, 取字节集长度 (文件[1]), “|”, 编码_Unicode到Ansi (文件[1]))
数量 = 文件_枚举W (目录, 编码_Ansi到Unicode (“*.txt”, ), 文件, 真, 真)
标准输出 (, “|”, 数量, “|”, 编码_Unicode到Ansi (文件[2]))
标准输出 (, “|”, 文件_枚举W (目录, 编码_Ansi到Unicode (“*”, ), , , ))
标准输出 (, “|”, 文件_枚举W (目录, 编码_Ansi到Unicode (“*.none”, ), 文件, , ), “|”, 取数组成员数 (文件))
标准输出 (, “|”, 文件_枚举 (“${root}”, “*.txt|*.md”, 文本, 假, 真, 真), “|”)
文件_枚举1 (“${root}”, “*.txt”, &收集)
标准输出 (, “|”)
文件_枚举_队列 (“${root}”, “*.txt”, 真, &收集)
标准输出 (, “|”)
文件_枚举EX (“${root}”, “txt”, 假, &详情)
文件_枚举EX (“${root}”, , , )
标准输出 (, “|”)
文件_搜索_深度 (“${root}”, &路径, “*.txt”, 1)
.子程序 收集
.参数 父目录, 文本型
.参数 文件名, 文本型
标准输出 (, 父目录, 文件名, “;”)
.子程序 详情
.参数 文件名, 文本型
.参数 全名, 文本型
标准输出 (, 文件名, “:”, 全名)
.子程序 路径
.参数 全名, 文本型
标准输出 (, 全名)`
    for(const arch of ['x86','x64'] as const){
      writeFileSync(join(projectDir,'主.eyc'),program)
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      const first=join(root,'中文.txt')
      const fields=run.stdout.split('|')
      expect(fields.slice(0,9)).toEqual(['1','14','中文.txt','6',first,'2','0','0','6'])
      const names=['A','B'].map(s=>join(root,s,s+'.txt'))
      const deep=['A','B'].map(s=>join(root,s,'下层',s+'1.txt'))
      const dfs=fields[9].split(';')
      const bfs=fields[10].split(';')
      const a=dfs[1]===names[0]?0:1
      expect(dfs).toEqual([first,names[a],deep[a],names[1-a],deep[1-a],''])
      expect(bfs[0]).toBe(first)
      expect(bfs.slice(1,3).sort()).toEqual(names)
      expect(bfs.slice(3,5).sort()).toEqual(deep)
      expect(fields.slice(11)).toEqual(['中文.txt:'+first,first])
      writeFileSync(join(projectDir,'主.eyc'),program.replace('.参数 父目录, 文本型','.参数 父目录, 整数型'))
      const bad=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(bad.error).toContain('2 个文本型值参数')
    }
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
