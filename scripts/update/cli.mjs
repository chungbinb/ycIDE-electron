import { createPrivateKey } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createStore } from './ftps.mjs'
import { publish } from './publish.mjs'

const { UPDATE_FTP_USER, UPDATE_FTP_PASSWORD, UPDATE_SIGN_PRIVATE_KEY } = process.env
if (!UPDATE_SIGN_PRIVATE_KEY) throw Error('未配置 UPDATE_SIGN_PRIVATE_KEY（Ed25519 PKCS#8 PEM）')
const key = createPrivateKey(UPDATE_SIGN_PRIVATE_KEY)
const [root, channel, version, notesPath] = process.argv.slice(2)
const notes = await readFile(notesPath, 'utf8')
const store = createStore(UPDATE_FTP_USER, UPDATE_FTP_PASSWORD)
try {
  await publish({ root, channel, version, notes, key, store })
} finally {
  store.close()
}
