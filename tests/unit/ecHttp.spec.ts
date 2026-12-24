import { expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as tcpServer, type AddressInfo } from 'node:net'
import { createSocket } from 'node:dgram'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 外网地址查询使用回环中继，校验分段和错误响应',async()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-address-'))
    let requests=0
    const server=tcpServer(socket=>{
      requests++
      if(requests===3)socket.end('invalid\n')
      else if(requests===4)socket.end('203.0.113.256')
      else{
        socket.write('203.0.')
        setTimeout(()=>socket.end('113.7\r\n'),5)
      }
    })
    try{
      await new Promise<void>((yes,no)=>server.once('error',no).listen(0,'127.0.0.1',yes))
      const port=String((server.address() as AddressInfo).port)
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 拨号, ADSL拨号类
标准输出 (, 系统_取外网IP (), “|”, 拨号.取外网IP (), “|”)
标准输出 (, 系统_取外网IP () = “”, “|”, 拨号.取外网IP () = “”)`)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const image=readFileSync(result.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=await promisify(execFile)(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:18000,
        env:{...process.env,YCIDE_EC_IP_RELAY_PORT:port},encoding:'utf8'})
      expect(child.stdout).toBe('203.0.113.7|203.0.113.7|真|真')
      expect(requests).toBe(4)
    }finally{
      server.close()
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },45000)
  test(arch+' .ec 在本地回环验证请求、响应、重定向及下载',async()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-http-'))
    const ntp=createSocket('udp4')
    ntp.on('message',(query,sender)=>{
      if(query.length!==48||query[0]!==0x23)return
      const reply=Buffer.alloc(48)
      reply[0]=0x24
      reply[1]=1
      query.copy(reply,24,40,48)
      reply.writeUInt32BE(2208988800+1700000000,40)
      ntp.send(reply,sender.port,sender.address)
    })
    const seen:string[]=[]
    const server=createServer((req,res)=>{
      const chunks:Buffer[]=[]
      req.on('data',chunk=>chunks.push(chunk))
      req.on('end',()=>{
        seen.push([req.method,req.url,req.headers.range??req.headers['x-test'],Buffer.concat(chunks).toString('hex')].join('|'))
        if(req.url==='/resume'){
          if(req.headers.range==='bytes=3-'){
            res.writeHead(206,{'Content-Range':'bytes 3-5/6'})
            res.end('def')
          }else{
            res.writeHead(416)
            res.end()
          }
        }else if(req.url==='/wrong'){
          res.writeHead(206,{'Content-Range':'bytes 1-3/6'})
          res.end('bad')
        }else if(req.url==='/redirect'){
          res.writeHead(302,{Location:'/answer'})
          res.end()
        }else if(req.url==='/binary'){
          res.end(Buffer.from([65,0,42,255]))
        }else if(req.url==='/missing'){
          res.writeHead(404)
          res.end()
        }else{
          res.setHeader('X-Reply','received')
          res.setHeader('Set-Cookie',['sample=abc; Path=/','second=two; Path=/'])
          res.end('answer')
        }
      })
    })
    try{
      await new Promise<void>((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
      await new Promise<void>((resolve,reject)=>ntp.once('error',reject).bind(0,'127.0.0.1',resolve))
      const clock='127.0.0.1:'+ntp.address().port
      writeFileSync(join(projectDir,'续传.bin'),'abc')
      const address=server.address()
      if(!address||typeof address==='string')throw Error('未找到回环端口')
      const base='http://127.0.0.1:'+address.port
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 头, 文本型
.局部变量 状态, 文本型
.局部变量 返回地址, 文本型
.局部变量 数据, 字节集
.局部变量 会话, 文本型
.局部变量 内容, 文本型
文件_下载 (“”)
网页_断点续传 (“${base}/resume”, “续传.bin”, )
网页_断点续传W (编码_Ansi到Unicode (“${base}/wrong”, ), 编码_Ansi到Unicode (“续传.bin”, ), )
标准输出 (, 时间_取NTP服务器时间戳 (“${clock}”), “|”)
标准输出 (, 网页_取网页源码 (“${base}/redirect”), “|”)
内容 = 网页_访问S (“${base}/post”, 1, “abc”, , 会话, “X-Test: hello”, 头, , , , , , , 4, 返回地址, 状态, 数据)
标准输出 (, 内容, “|”, 会话, “|”, 寻找文本 (头, “X-Reply: received”, , 假) > 0, “|”, 状态, “|”, 取字节集长度 (数据), “|”)
内容 = 网页_访问S (“${base}/redirect”, , , , , , , 真, , , , , , 4, 返回地址, 状态)
标准输出 (, 返回地址, “|”, 状态, “|”)
数据 = 网页_访问 (“${base}/binary”, 1, , , , , , , {1,0,2})
标准输出 (, 数据 = {65,0,42,255}, “|”, 文件_下载1 (“${base}/binary”, “临时.bin”, ), “|”, 文件_下载1 (“${base}/missing”, “临时.bin”, 0))`)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=await promisify(execFile)(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:18000,encoding:'utf8'})
      expect(seen).toContain('POST|/post|hello|616263')
      expect(seen).toContain('POST|/binary||010002')
      expect(seen).toContain('GET|/resume|bytes=3-|')
      expect(seen).toContain('GET|/wrong|bytes=6-|')
      expect(readFileSync(join(projectDir,'续传.bin'),'utf8'),JSON.stringify(seen)).toBe('abcdef')
      expect(child.stdout).toBe('1700000000|answer|answer|sample=abc; second=two|真|200 OK|6|/answer|302 Found|真|真|假')
      expect(readFileSync(join(projectDir,'临时.bin'))).toEqual(Buffer.from([65,0,42,255]))
      writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n网页_断点续传 (“”, “”, 1234)')
      const invalid=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(invalid.error).toContain('不支持整数形式的回调地址')
    }finally{
      ntp.close()
      server.closeAllConnections()
      server.close()
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
