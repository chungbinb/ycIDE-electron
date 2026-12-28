import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import type { safeStorage } from 'electron'

export interface CommunitySessionStore {
  read(): string | null
  save(token: string): boolean
  clear(): void
}

/** 独立于可导出的 IDE 设置。系统密钥环不可用时，只保留本次进程的登录。 */
export function createSessionStore(
  file: string,
  storage: Pick<typeof safeStorage, 'encryptString' | 'decryptString' | 'isEncryptionAvailable' | 'getSelectedStorageBackend'>
): CommunitySessionStore {
  const available = (): boolean => storage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || storage.getSelectedStorageBackend() !== 'basic_text')
  return {
    read() {
      if (!existsSync(file)) return null
      if (!available()) throw new Error('无法使用系统密钥环')
      const token = storage.decryptString(readFileSync(file))
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('登录记录无效')
      return token
    },
    save(token) {
      const temp = file + '.tmp'
      try {
        if (!available()) return false
        const data = storage.encryptString(token)
        writeFileSync(temp, data, { mode: 0o600 })
        renameSync(temp, file)
        return true
      } catch {
        try { unlinkSync(temp) } catch { /* 没有待清理的文件 */ }
        return false
      }
    },
    clear() {
      if (existsSync(file)) unlinkSync(file)
    }
  }
}
