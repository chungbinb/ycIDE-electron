// 本机演示用假邮箱，只处理内置的两封虚构邮件。不会读取本机邮箱或磁盘附件。
import { createServer } from 'node:net'
import { pathToFileURL } from 'node:url'
const word = s => '=?UTF-8?B?' + Buffer.from(s).toString('base64') + '?='
const messages = [[
  'From: ' + word('运营组') + ' <demo@example.test>',
  'Reply-To: reply@example.test',
  'Date: Mon, 14 Dec 2026 10:30:05 +0800',
  'Subject: ' + word('周报') + '\r\n ' + word('附件'),
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="outer"', '',
  '--outer', 'Content-Type: multipart/alternative; boundary=inner', '',
  '--inner', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
  '=E4=BD=A0=E5=A5=BD=EF=BC=8C=E6=98=93=E8=AF=AD=E8=A8=80',
  '--inner', 'Content-Type: text/html; charset=utf-8', '', '<b>周报</b>', '--inner--',
  '--outer', 'Content-Type: application/octet-stream; name=report.bin',
  "Content-Disposition: attachment; filename*=UTF-8''%E5%91%A8%E6%8A%A5.bin", 'Content-Transfer-Encoding: base64', '',
  'QQBC/w==', '--outer--',
], [
  'From: =?gb2312?B?1tDOxA==?= <team@example.test>',
  'Subject: =?utf-8?Q?Hello_from_ycIDE?=',
  'Content-Type: text/plain; charset=utf-8', '', '.首行', '第二行',
]].map(parts => parts.join('\r\n') + '\r\n')

export function demoMailbox(onCommand = () => {}) {
  return createServer(socket => {
    const removed = new Set()
    const send = text => socket.write(text + '\r\n')
    const multi = body => send('+OK\r\n' + body.replace(/^\./gm, '..') + '.')
    send('+OK 本机演示')
    let input = ''
    socket.setEncoding('utf8').on('data', chunk => {
      input += chunk
      while (input.includes('\r\n')) {
        const line = input.slice(0, input.indexOf('\r\n'))
        input = input.slice(line.length + 2)
        const [cmd, arg, limit] = line.split(' ')
        onCommand(cmd)
        const n = Number(arg)
        const rows = messages.map((text, i) => ({ text, i: i+1 })).filter(row => !removed.has(row.i))
        const current = rows.find(row => row.i === n)
        if (cmd === 'USER' || cmd === 'PASS') send('+OK')
        else if (cmd === 'QUIT') { send('+OK'); socket.end() }
        else if (cmd === 'RSET') { removed.clear(); send('+OK') }
        else if (cmd === 'STAT') send('+OK ' + rows.length + ' ' + rows.reduce((sum, r) => sum + Buffer.byteLength(r.text), 0))
        else if (arg && !current) send('-ERR no such message')
        else if (cmd === 'LIST' || cmd === 'UIDL') {
          const rowText = row => row.i + ' ' + (cmd === 'LIST' ? Buffer.byteLength(row.text) : 'demo-' + row.i)
          if (arg) send('+OK ' + rowText(current))
          else multi(rows.map(row => rowText(row) + '\r\n').join(''))
        } else if (cmd === 'DELE' && current) { removed.add(n); send('+OK') }
        else if (cmd === 'RETR' && current) multi(current.text)
        else if (cmd === 'TOP' && current) {
          const split = current.text.indexOf('\r\n\r\n') + 4
          const body = current.text.slice(split).split('\r\n').slice(0, Number(limit))
          multi(current.text.slice(0, split) + body.map(row => row + '\r\n').join(''))
        } else send('-ERR command')
      }
    })
    socket.on('error', () => socket.destroy())
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  demoMailbox().listen(19110, '127.0.0.1', () => console.log('本机演示邮箱已启动。运行本机收信.epp，完成后按 Ctrl+C 退出。'))
}
