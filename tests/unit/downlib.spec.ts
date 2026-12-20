import { createServer as httpServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('downlib', 'FTP连接检查')

it.skipIf(!canBuild)('FTP连接检查通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(['0',"“”",'0'])
}, 150000)

it.skipIf(!canBuild)('回环 FTP 会话能管理目录和文件，不接触真实文件', async () => {
  const commands: string[] = []
  const server = createServer(socket => {
    socket.on('error', () => socket.destroy())
    socket.write('220 local test FTP\r\n')
    let input = ''
    socket.setEncoding('utf8').on('data', chunk => {
      input += chunk
      while (input.includes('\r\n')) {
        const end = input.indexOf('\r\n')
        const line = input.slice(0, end)
        input = input.slice(end + 2)
        commands.push(line)
        const replies: Record<string, string> = {
          USER: '331 Password', PASS: '230 OK', PWD: '257 "/sample"', MKD: '257 "sample"',
          RNFR: '350 OK', QUIT: '221 Bye', TYPE: '200 OK', SYST: '215 UNIX Type: L8',
        }
        socket.write((replies[line.split(' ')[0]] || '250 OK') + '\r\n')
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve)
  })
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('未取得回环端口')
    const output = await lib.run(lib.source.split('调试输出')[0] + `
调试输出 (站点.连接FTP服务器 (“ftp://127.0.0.1/”, “guest”, “test”, ${addr.port}))
调试输出 (站点.执行FTP命令 (“NOOP”))
调试输出 (站点.创建目录 (“sample”))
调试输出 (站点.置现行目录 (“sample”))
调试输出 (站点.取现行目录 ())
调试输出 (站点.文件改名 (“a”, “b”))
调试输出 (站点.移动文件 (“b”, “c”))
调试输出 (站点.删除文件 (“c”))
调试输出 (站点.置现行目录 (“/”))
调试输出 (站点.删除目录 (“sample”))
调试输出 (站点.断开FTP服务器 ())
`)
    expect(output, commands.join(',')).toEqual(['1','250','1','1','“/sample”','1','1','1','1','1','1'])
    expect(commands).toEqual(expect.arrayContaining(['MKD sample','RNFR a','RNTO b','DELE c','RMD sample']))
  } finally {
    server.close()
  }
}, 150000)

it.skipIf(!canBuild)('回环 HTTP 分段下载、断点保存与恢复后逐字节核对', async () => {
  const payload = Buffer.from(Array.from({ length: 65536 }, (_, i) => (i * 17 + (i >> 8)) % 256))
  const starts: number[] = []
  const server = httpServer((req, res) => {
    const match = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '')
    if (!match) { res.writeHead(400).end(); return }
    const begin = Number(match[1]), end = Math.min(Number(match[2]), payload.length - 1)
    starts.push(begin)
    res.writeHead(206, { 'Content-Range': 'bytes ' + begin + '-' + end + '/' + payload.length,
      'Content-Length': end - begin + 1 })
    res.end(payload.subarray(begin, end + 1))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve)
  })
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('未取得回环端口')
    const file = join(lib.temp, '断点.bin')
    const lines = await lib.run(lib.source.split('调试输出')[0] + `
.局部变量 参数, 任务参数
.局部变量 任务, 下载对象
.局部变量 断点, 字节集
网络通讯设置 (4096, 30, 1)
参数.本地文件路径 ＝ “${file}”
参数.文件地址 ＝ “http://127.0.0.1:${addr.port}/test.bin”
参数.下载速度 ＝ 4096
参数.默认线程数 ＝ 2
调试输出 (任务.增加新任务 (参数))
延时 (600)
调试输出 (任务.停止指定任务 (断点))
调试输出 (任务.取任务数据项 (断点, 2))
参数.下载速度 ＝ 0
调试输出 (任务.继续下载任务 (参数, 断点))
延时 (2000)
任务.停止指定任务 (断点)
调试输出 (任务.取已下载长 ())
`)
    expect(lines, starts.join(',')).toEqual(['1', '1', '4096', '1', '65536'])
    expect(readFileSync(file).equals(payload)).toBe(true)
  } finally {
    server.close()
  }
}, 150000)

it.skipIf(!canBuild)('本机被动 FTP 上传和下载保持文件字节不变', async () => {
  const payload = Buffer.from([0, 1, 255, 13, 10, 128, 66])
  const commands: string[] = []
  const chunks: Buffer[] = []
  const listen = async (server: ReturnType<typeof createServer>) => {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    })
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('未取得回环端口')
    return addr.port
  }
  let data: import('node:net').Socket | undefined
  const passive = createServer(socket => {
    data = socket
    socket.on('error', () => socket.destroy())
    socket.on('data', chunk => chunks.push(chunk))
  })
  const port = await listen(passive)
  const control = createServer(socket => {
    socket.on('error', () => socket.destroy())
    const reply = (s: string) => socket.write(s + '\r\n')
    reply('220 FTP ready')
    let input = ''
    socket.setEncoding('utf8').on('data', chunk => {
      input += chunk
      while (input.includes('\r\n')) {
        const end = input.indexOf('\r\n')
        const line = input.slice(0, end)
        input = input.slice(end + 2)
        commands.push(line)
        const verb = line.split(' ')[0]
        if (verb === 'PASV') reply('227 Passive mode (127,0,0,1,' + (port >> 8) + ',' + (port & 255) + ')')
        else if (verb === 'STOR' || verb === 'RETR' || verb === 'LIST') {
          const transfer = (channel: import('node:net').Socket) => {
            reply('150 Opening data connection')
            channel.once('close', () => reply('226 Transfer complete'))
            if (verb === 'RETR') channel.end(payload)
            if (verb === 'LIST') channel.end('-rw-r--r-- 1 owner group 7 Jan 01 2025 test.bin\r\n')
          }
          // 控制连接的命令和数据连接的 accept 可能按任意顺序到达。
          if (data && !data.destroyed) transfer(data)
          else passive.once('connection', transfer)
        } else {
          const answers: Record<string,string> = {
            USER: '331 Password', PASS: '230 OK', SIZE: '213 7', PWD: '257 "/"', SYST: '215 UNIX', QUIT: '221 Bye',
          }
          reply(answers[verb] || '200 OK')
        }
      }
    })
  })
  try {
    const ftp = await listen(control)
    const src = join(lib.temp, '上传.bin'), dest = join(lib.temp, '下载.bin')
    writeFileSync(src, payload)
    const lines = await lib.run(lib.source.split('调试输出')[0] + `
.局部变量 参数, 任务参数
.局部变量 文件, 文本型, , "0"
.局部变量 属性, 整数型, , "0"
.局部变量 大小, 长整数型, , "0"
.局部变量 时间, 日期时间型, , "0"
.局部变量 上行, FTP上传对象
.局部变量 下行, 下载对象
.局部变量 断点, 字节集
参数.类型 ＝ 1
参数.文件地址 ＝ “ftp://127.0.0.1:${ftp}/test.bin”
参数.本地文件路径 ＝ “${src}”
调试输出 (上行.上传文件 (参数))
延时 (1800)
上行.停止上传 ()
调试输出 (上行.取已上传长 ())
参数.本地文件路径 ＝ “${dest}”
调试输出 (下行.增加新任务 (参数))
延时 (1800)
下行.停止指定任务 (断点)
调试输出 (下行.取已下载长 ())
站点.连接FTP服务器 (“127.0.0.1”, “guest”, “test”, ${ftp})
调试输出 (站点.取目录列表 (“*”, 文件, 属性, 大小, 时间))
调试输出 (文件 [1], 大小 [1], 时间 [1] > 0)
站点.断开FTP服务器 ()
`)
    expect(lines, commands.join(',')).toEqual(['1','7','1','7','1','“test.bin”  7  1'])
    expect(Buffer.concat(chunks)).toEqual(payload)
    expect(readFileSync(dest)).toEqual(payload)
  } finally {
    data?.destroy()
    control.close()
    passive.close()
  }
}, 150000)
