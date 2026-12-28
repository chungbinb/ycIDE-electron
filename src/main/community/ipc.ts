import { app, safeStorage, shell, type BrowserWindow, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { CommunityAction } from '../../shared/communityAccount'
import { CommunityAccount } from './account'
import { CommunityApi } from './api'
import { createSessionStore } from './sessionStore'
import { readQuota, type CommunityAccess } from './gateway'

const authorized = new WeakMap<WebContents, (event: IpcMainInvokeEvent) => CommunityAccount>()

export function communityAccess(event: IpcMainInvokeEvent): CommunityAccess | undefined {
  return authorized.get(event.sender)?.(event).aiAccess()
}

export function attachCommunityAccount(window: BrowserWindow, rendererFile: string, devUrl?: string): void {
  const contents = window.webContents
  const renderer = new URL(devUrl || pathToFileURL(rendererFile).href)
  function trusted(url: string): boolean {
    try {
      const source = new URL(url)
      return source.protocol === renderer.protocol && source.host === renderer.host &&
        source.pathname === renderer.pathname
    } catch { return false }
  }

  const account = new CommunityAccount({
    api: new CommunityApi(),
    storage: createSessionStore(join(app.getPath('userData'), 'community-session.bin'), safeStorage),
    open: url => shell.openExternal(url),
    changed: state => {
      if (!contents.isDestroyed() && trusted(contents.getURL())) contents.send('account:changed', state)
    },
    focus: () => {
      if (window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
  })

  const checkedAccount = (event: IpcMainInvokeEvent): CommunityAccount => {
    if (!event.senderFrame || event.senderFrame !== contents.mainFrame || !trusted(event.senderFrame.url)) {
      throw new Error('仅限 ycIDE 主窗口操作社区账号')
    }
    return account
  }
  authorized.set(contents, checkedAccount)
  contents.ipc.handle('account:run', (event, action: CommunityAction) => checkedAccount(event).run(action))
  contents.ipc.handle('account:quota', event => readQuota(communityAccess(event)))
  const timer = setInterval(() => account.refreshIfDue(), 5 * 60_000)
  window.on('focus', () => account.refreshIfDue())
  window.once('closed', () => {
    clearInterval(timer)
    authorized.delete(contents)
    account.dispose()
  })
  void account.restore()
}
