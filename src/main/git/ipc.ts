import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import type { GitContext, GitRequest } from '../../shared/git'
import { validateExistingDirectory } from '../security/pathGuard'
import { GitService } from './service'

export function registerGit(getWindow: () => BrowserWindow | undefined,
  trusted: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean, enabled: () => boolean) {
  let sequence = 0
  const service = new GitService({
    // Query live buffers after waiting for Git or for native confirmation. This
    // channel is private to the workbench, not a plugin command or AI tool.
    context: () => new Promise<GitContext>((accept, reject) => {
      const win = getWindow()
      if (!win || win.isDestroyed() || !enabled()) return reject(Error('Git 插件未启用。'))
      const id = ++sequence
      const timer = setTimeout(() => {
        ipcMain.removeListener('git:context', receive)
        reject(Error('工作区未响应，请重试。'))
      }, 5000)
      function receive(event: IpcMainEvent, reply: number, context: GitContext) {
        if (reply !== id || !trusted(event) || event.sender !== win?.webContents) return
        ipcMain.removeListener('git:context', receive)
        clearTimeout(timer)
        if (!enabled()) reject(Error('Git 插件未启用。'))
        else accept(context)
      }
      ipcMain.on('git:context', receive)
      win.webContents.send('git:context', id)
    }),
    async confirm(title, message, detail, accept) {
      const win = getWindow()
      if (!win || win.isDestroyed() || !enabled()) return false
      const result = await dialog.showMessageBox(win, {
        type: 'question', title, message, detail, buttons: ['取消', accept], cancelId: 0, defaultId: 0, noLink: true,
      })
      return result.response === 1
    },
  })
  ipcMain.handle('git:request', async (event, dir: string, request: GitRequest) => {
    if (!trusted(event) || !enabled()) throw Error('Git 插件未启用或窗口无权访问。')
    return service.request(await validateExistingDirectory(dir), request)
  })
}
