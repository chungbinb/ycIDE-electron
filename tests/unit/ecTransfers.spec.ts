import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer as http } from 'node:http'
import { createServer as tcp, type Server, type Socket } from 'node:net'
import { once } from 'node:events'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
async function listen(server:Server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address=server.address()
  if(!address||typeof address==='string')throw new Error('无法分配本机测试端口')
  return address.port
}

for(const arch of ['x86','x64'] as const){
  test(arch+' .ec XMLHTTP 状态通知和 FTP 下载进度仅在本机回环地址测试',async()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-transfers-'))
    const payload=Buffer.from(Array.from({length:6533},(_,i)=>i%256))
    const web=http((_request,response)=>{
      response.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'})
      response.end('local-ok')
    })
    // A single read-only passive transfer. No user-supplied file or address
    // ever reaches the host filesystem or opens an outgoing connection.
    let data:Socket|undefined
    let dataPort=0
    // PASV and RETR arrive on independent sockets. Node can deliver the
    // control command before it reports the accepted data connection.
    let pending:((socket:Socket)=>void)|undefined
    const passive=tcp(socket=>{
      data=socket
      pending?.(socket)
      pending=undefined
    })
    const control=tcp(socket=>{
      const send=(line:string)=>socket.write(line+'\r\n')
      send('220 loopback')
      let buffer=''
      socket.on('data',chunk=>{
        buffer+=chunk.toString('ascii')
        while(buffer.includes('\n')){
          const i=buffer.indexOf('\n')
          const [command,arg]=buffer.slice(0,i).trim().split(' ')
          buffer=buffer.slice(i+1)
          switch(command){
            case 'USER':send('331 password');break
            case 'PASS':send('230 ok');break
            case 'TYPE':send('200 ok');break
            case 'SIZE':send('213 '+payload.length);break
            case 'PASV':send('227 Entering Passive Mode (127,0,0,1,'+(dataPort>>8)+','+(dataPort%256)+')');break
            case 'RETR':
              if(arg!=='sample.bin'){send('550 missing');break}
              pending=channel=>{
                send('150 Opening BINARY mode data connection for sample.bin ('+payload.length+' bytes).')
                channel.end(payload,()=>send('226 Transfer complete'))
              }
              if(data){pending(data);pending=undefined}
              break
            case 'QUIT':socket.end('221 closing\r\n');break
            default:send('502 unsupported')
          }
        }
      })
    })
    try{
      const webPort=await listen(web)
      dataPort=await listen(passive)
      const ftpPort=await listen(control)
      const body=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 请求, 类_XMLHTTP
.局部变量 客户, 类_FTP
请求.置onreadystatechange (&状态改变)
标准输出 (, 请求.打开 (“GET”, “http://127.0.0.1:${webPort}/index”, 假, , ), “/”)
请求.发送请求 ()
标准输出 (, 请求.取状态码 (), “/”, 请求.取responseText ())
标准输出 (, “|”)
标准输出 (, 客户.连接FTP服务器 (“127.0.0.1”, “anonymous”, “anon@localhost”, ${ftpPort}, 真), “/”)
标准输出 (, 客户.是否已连接 (), “/”)
标准输出 (, 客户.进度下载 (“sample.bin”, “test.bin”, &报告), “/”)
标准输出 (, 客户.断开FTP服务器 (), “/”, 客户.断开FTP服务器 ())
.子程序 报告
.参数 字节数, 长整数型, 参考
.参数 速度, 整数型
.参数 百分比, 整数型
标准输出 (, “[”, 字节数, “,”, 百分比, “]”)
.子程序 状态改变
标准输出 (, “!”)
`
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      const build=(source:string)=>{
        writeFileSync(join(projectDir,'主.eyc'),source)
        return buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      }
      const result=build(body)
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const {stdout}=await promisify(execFile)(result.outputFile!,[],{cwd:projectDir,timeout:10000,windowsHide:true,encoding:'utf8'})
      const [httpResult,ftpResult]=stdout.split('|')
      expect(httpResult).toContain('!')
      expect(httpResult.replaceAll('!','')).toBe('真/200/local-ok')
      expect(ftpResult).toMatch(/^真\/真\/(?:\[\d+,\d+\]){3,}\[6533,100\]真\/真\/假$/)
      expect(readFileSync(join(projectDir,'test.bin'))).toEqual(payload)
      expect(build(body.replace('长整数型, 参考','长整数型')).error).toContain('长整数型参考参数')
      expect(build(body.replace('.子程序 状态改变','.子程序 状态改变\n.参数 多余, 整数型')).error).toContain('回调签名不匹配')
    }finally{
      data?.destroy()
      passive.close()
      control.close()
      web.close()
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },45000)
}
