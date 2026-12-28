import { Client } from 'basic-ftp'
import { createHash, randomUUID } from 'node:crypto'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { sha } from './publish.mjs'

const host = 'update.ycide.dev'
const dir = path => path.slice(0, path.lastIndexOf('/'))

export function createStore(user, password, prefix = '') {
  if (!user || !password) throw Error('缺少 FTPS 账户或密码')
  const clients = Array.from({ length: 3 }, () => new Client(60000))
  const remote = path => '/' + prefix + path
  async function run(client, action) {
    for (let i = 0; ; i++) {
      try {
        if (client.closed) await client.access({
          host, user, password, secure: true,
          secureOptions: { servername: host, rejectUnauthorized: true, minVersion: 'TLSv1.2' }
        })
        return await action(client)
      } catch (err) {
        client.close()
        if (i === 2 || err.code === 530 || err.code === 550) throw err
        console.warn('重试 FTPS 操作', err.code ?? err.message)
        await delay(1000 * (i + 1))
      }
    }
  }
  async function pool(items, fn) {
    const queue = items.values()
    let failure
    let complete = 0
    await Promise.all(clients.map(async client => {
      try {
        for (const item of queue) {
          if (failure) break
          await run(client, ftp => fn(ftp, item))
          if (++complete % 50 === 0 || complete === items.length) console.log('完成', complete, '/', items.length)
        }
      } catch (err) { failure = err }
    }))
    if (failure) throw failure
  }
  async function listFolder(ftp, folder) {
    let path = '/'
    for (const segment of (prefix + folder).split('/').filter(Boolean)) {
      if (!(await ftp.list(path)).some(f => f.isDirectory && f.name === segment)) return []
      path += segment + '/'
    }
    return ftp.list(path)
  }
  const origin = 'https://' + host + ':65510'
  async function get(path, headers = {}) {
    const target = remote(path) + '?verify=' + randomUUID()
    const request = base => fetch(base + target, {
      headers, redirect: 'error', signal: AbortSignal.timeout(300000)
    })
    return request(origin)
  }
  async function matches(path, digest) {
    const res = await get(path)
    if (res.status === 404) {
      await res.body?.cancel()
      return false
    }
    if (res.status !== 200) throw Error('HTTPS ' + res.status + ' ' + path)
    const hash = createHash('sha256')
    for await (const part of res.body) hash.update(part)
    return hash.digest('hex') === digest
  }
  async function verifyWeb(path, digest) {
    if (!await matches(path, digest)) throw Error('HTTPS 校验失败 ' + path)
  }
  async function put(ftp, path, source, digest, beforeReplace) {
    const staged = path + '.' + randomUUID() + '.part'
    const temp = remote(staged)
    try {
      await ftp.uploadFrom(source, temp)
      await verifyWeb(staged, digest)
      await beforeReplace?.()
      await ftp.rename(temp, remote(path))
    } catch (err) {
      await ftp.remove(temp, true).catch(() => {})
      throw err
    }
    if (path.endsWith('.json')) await verifyWeb(path, digest)
  }
  return {
    close() { clients.forEach(c => c.close()) },
    async readManifest(path) {
      if (!/^manifests\/win-x64\/(internal|beta|stable)\/[\w.-]+\.json$/.test(path)) throw Error('清单路径无效')
      const res = await get(path)
      if (res.status !== 200) throw Error('无法读取历史清单 ' + res.status)
      return Buffer.from(await res.arrayBuffer())
    },
    readLatest(path) {
      return run(clients[0], async ftp => {
        if (!(await listFolder(ftp, dir(path))).some(f => f.name === 'latest.json')) return null
        const chunks = []
        await ftp.downloadTo(new Writable({
          write(chunk, enc, done) { chunks.push(chunk); done() }
        }), remote(path))
        return Buffer.concat(chunks)
      })
    },
    async missing(objects) {
      const groups = Map.groupBy([...objects], ([path]) => dir(path))
      const pending = []
      console.log('检查远程对象目录', groups.size)
      await pool([...groups], async (ftp, [folder, entries]) => {
        const sizes = new Map((await listFolder(ftp, folder)).filter(f => f.isFile).map(f => [f.name, f.size]))
        for (const entry of entries) {
          if (sizes.get(entry[0].slice(folder.length + 1)) !== entry[1].compressedSize) pending.push(entry)
        }
      })
      return pending
    },
    verifyExisting(entries) {
      return pool(entries, (_, [path, obj]) => verifyWeb(path, obj.compressedSha256))
    },
    async upload(entries) {
      for (const folder of new Set(entries.map(([path]) => dir(path))))
        await run(clients[0], ftp => ftp.ensureDir(remote(folder)))
      console.log('上传并校验新增对象', entries.length)
      return pool(entries, (ftp, [path, obj]) => put(ftp, path, obj.local, obj.compressedSha256))
    },
    matches,
    putArchive(path, local, digest, beforeReplace) {
      return run(clients[1], async ftp => {
        await ftp.ensureDir(remote(dir(path)))
        await put(ftp, path, local, digest, beforeReplace)
      })
    },
    pruneDownloads(folder, obsolete) {
      if (!/^downloads\/(internal|beta|stable)$/.test(folder)) throw Error('完整包目录无效')
      return run(clients[2], async ftp => {
        for (const f of await ftp.list(remote(folder))) {
          if (f.isFile && obsolete(f.name)) await ftp.remove(remote(folder + '/' + f.name))
        }
      })
    },
    putMetadata(path, data) {
      return run(clients[0], async ftp => {
        await ftp.ensureDir(remote(dir(path)))
        await put(ftp, path, Readable.from([data]), sha(data))
      })
    }
  }
}
