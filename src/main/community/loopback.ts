import { createServer, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'

export type LoginReply = { code: string } | { denied: true }
export type LoginResult = 'success' | 'denied' | 'failure'

export interface LoginListener {
  port: number
  close: () => void
}

const messages: Record<LoginResult, [string, string]> = {
  success: ['登录成功', '已连接到 ycIDE 桌面版。你可以关闭此页面，返回编辑器。'],
  denied: ['已取消登录', '你可以关闭此页面。社区账号仍在浏览器中保持登录。'],
  failure: ['未完成登录', '请返回 ycIDE 查看提示，并重新发起登录。']
}

function finish(res: ServerResponse, result: LoginResult): void {
  const nonce = randomBytes(16).toString('base64')
  const [title, message] = messages[result]
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`
  })
  // 清除地址栏中的一次性授权码。整个页面只包含本地常量。
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>ycIDE · ${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <script nonce="${nonce}">history.replaceState(null,'','/ycide/complete')</script>
    <style nonce="${nonce}">
      :root{color-scheme:light dark}body{margin:0;padding:16px;min-height:100vh;box-sizing:border-box;display:grid;place-items:center;
        font:15px/1.7 'Segoe UI','Microsoft YaHei UI',sans-serif;color:light-dark(#1c283b,#ebf0f6);background:light-dark(#f2f5f9,#161a20)}
      main{background:light-dark(white,#21262e);padding:32px;border-radius:16px;border:1px solid light-dark(#dce3eb,#384453);max-width:390px}
      b{color:light-dark(#115db2,#91c5ff);font-size:19px}h1{font-size:23px;margin:16px 0 4px}p{margin:0;opacity:.8}
    </style><main><b>ycIDE</b><h1>${title}</h1><p>${message}</p></main></html>`)
}

/** 每次登录单独绑定随机 IPv4 回环端口。无效请求不能消费当前登录。 */
export function listenForCommunityLogin(
  state: string,
  accept: (reply: LoginReply) => Promise<LoginResult>,
  onError: () => void
): Promise<LoginListener> {
  return new Promise((resolve, reject) => {
    let port = 0
    let claimed = false
    const server = createServer({ maxHeaderSize: 8192 }, async (req, res) => {
      res.setHeader('Connection', 'close')
      const raw = req.url ?? ''
      const params = new URLSearchParams(raw.slice(raw.indexOf('?') + 1))
      const code = params.get('code') ?? ''
      const denied = params.get('error') === 'access_denied'
      if (claimed || req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + port ||
          !raw.startsWith('/ycide/callback?') || params.size !== 2 ||
          params.get('state') !== state || (!denied && !/^[A-Za-z0-9_-]{43}$/.test(code))) {
        res.writeHead(400).end()
        return
      }
      claimed = true
      server.close()
      try {
        finish(res, await accept(denied ? { denied: true } : { code }))
      } catch {
        finish(res, 'failure')
        onError()
      }
    })
    server.maxConnections = 12
    server.headersTimeout = 5000
    server.requestTimeout = 5000
    server.setTimeout(20_000, socket => socket.destroy())
    const close = (): void => {
      claimed = true
      server.close()
      server.closeAllConnections()
    }
    server.on('error', err => {
      close()
      if (port) onError()
      else reject(err)
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address && typeof address !== 'string') {
        port = address.port
        resolve({ port, close })
      } else {
        close()
        reject(new Error('无法创建本地登录回调'))
      }
    })
  })
}
