import { app, dialog, ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { spawn } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import { channelOf, decodeRelease, metadata, newer } from './updateProtocol'

const supported = app.isPackaged && process.platform === 'win32' && process.arch === 'x64' &&
  basename(process.execPath).toLowerCase() === 'ycide.exe'

export function attachUpdater(win: BrowserWindow) {
  let busy = false
  const status = (text: string) => {
    if (!win.isDestroyed()) win.webContents.send('update:status', text)
  }
  async function check(manual: boolean) {
    if (busy || win.isDestroyed()) return
    busy = true
    let report = manual
    try {
      if (!supported) {
        if (manual) await dialog.showMessageBox(win,{ message: '自动更新仅适用于 Windows x64 完整包' })
        return
      }
      let expected = ''
      if (!manual) {
        const current = app.getVersion()
        const channel = channelOf(current)
        const info = decodeRelease(await metadata(channel + '/latest.json', 128 * 1024), channel)
        if (win.isDestroyed() || !newer(info.version, current)) return
        expected = info.manifestSha256
      }
      report = true
      const root = dirname(process.execPath)
      const child = spawn(join(root,'Updater.exe'), [String(process.pid), expected, app.getPath('userData')],
        { cwd: root, detached: true, stdio: 'ignore' })
      child.unref()
      status('正在运行更新程序…')
      await new Promise<void>((resolve,reject) => {
        child.once('error',reject)
        child.once('exit',() => resolve())
      })
    } catch (error) {
      console.warn('更新检查失败',error)
      if (report && !win.isDestroyed()) await dialog.showMessageBox(win,{message:'更新检查或启动失败',detail:String(error)})
    } finally {
      status('')
      busy = false
    }
  }
  const manual = (e: IpcMainEvent) => {
    if (e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame) void check(true)
  }
  ipcMain.on('update:check',manual)
  const timer = supported ? setTimeout(() => void check(false),8000) : undefined
  win.once('closed',() => {
    clearTimeout(timer)
    ipcMain.off('update:check',manual)
  })
}
