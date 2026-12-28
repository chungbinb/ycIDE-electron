import { app, dialog, ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { spawn } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import * as fs from 'original-fs'
import script from './applyUpdate.ps1?raw'
import { changes, channelOf, decodeRelease, metadata, newer, parseFiles, stageFile } from './updateProtocol'

const root = dirname(process.execPath)
const supported = app.isPackaged && process.platform === 'win32' && process.arch === 'x64' &&
  basename(process.execPath).toLowerCase() === 'ycide.exe'
const powershell = join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
const installers = new WeakMap<BrowserWindow, () => Promise<void>>()

export async function prepareUpdateOnExit(win: BrowserWindow) {
  await installers.get(win)?.()
}

function startInstaller(dir: string, restart: boolean) {
  return new Promise<void>((resolve,reject) => {
    // Windows PowerShell 5 直接 detached 可能提前退出。独立 cmd 只接收系统路径、
    // 固定参数、随机目录名及 PID，不拼入安装路径或清单内容。
    const system = join(process.env.SystemRoot || 'C:\\Windows','System32')
    const child = spawn(join(system,'cmd.exe'),['/d','/c',powershell,
      '-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned',
      '-File',join(basename(dir),'apply.ps1'),String(process.pid),...(restart ? [] : ['-NoRestart'])],
    {cwd:root,windowsHide:true,detached:true,stdio:'ignore'})
    child.unref()
    const poll = setInterval(() => {
      if (!fs.existsSync(join(dir,'ready'))) return
      finish()
      try {
        fs.writeFileSync(join(dir,'confirmed'),'1')
        resolve()
      } catch (error) { reject(error) }
    },100)
    const timer = setTimeout(() => {
      finish()
      reject(Error('更新程序未响应'))
    },15000)
    function finish() {
      clearInterval(poll)
      clearTimeout(timer)
    }
    child.once('error',err => { finish(); reject(err) })
    child.once('exit',code => { finish(); reject(Error('更新程序提前退出 ' + code)) })
  })
}

export function attachUpdater(win: BrowserWindow) {
  let busy = false
  let ready: string | undefined
  let restart = false
  let closed = false
  function status(text: string, ratio = -1) {
    if (closed) return
    win.webContents.send('update:status',text)
    win.setProgressBar(ratio)
  }
  async function prompt(message: string, detail: string, action?: string) {
    if (closed) return false
    const result = await dialog.showMessageBox(win, {
      title:'ycIDE 更新', type:'info', message, detail,
      buttons: action ? [action, '稍后'] : ['确定'], cancelId: action ? 1 : 0
    })
    return !closed && result.response === 0
  }
  async function check(manual: boolean) {
    if (busy || closed) return
    busy = true
    let staging: string | undefined
    let report = manual
    try {
      if (!supported) {
        if (manual) await prompt('当前环境不支持自动更新','请使用 Windows x64 版 ycIDE.exe。')
        return
      }
      if (ready) {
        restart = await prompt('更新已就绪','稍后可正常退出，退出后自动安装。','立即重启')
        if (restart) win.close()
        return
      }
      const current = app.getVersion()
      const channel = channelOf(current)
      if (manual) status('正在检查更新…',2)
      const info = decodeRelease(await metadata(channel + '/latest.json',128 * 1024),channel)
      if (!newer(info.version,current)) {
        if (manual) await prompt('当前已是最新版本','ycIDE ' + current)
        return
      }
      status('')
      if (!await prompt('发现新版本 ' + info.version,'当前版本 ' + current + '\n\n' + info.notes.slice(0,1800),'对比本地文件')) return
      report = true
      status('正在校验本地文件…',2)
      const files = parseFiles(await metadata(info.manifest,32 * 1024 * 1024),info)
      const pending = await changes(fs,root,files)
      if (!pending.some(f => f.path === 'resources/app.asar')) throw Error('新版本缺少应用程序变更')
      const total = pending.reduce((sum,f) => sum + f.compressedSize,0)
      status('')
      if (!await prompt('需要更新 ' + pending.length + ' 个文件',
        '下载量 ' + (total / 1048576).toFixed(2) + ' MiB。下载期间可以继续使用编辑器。','下载更新')) return
      await fs.promises.access(powershell)
      staging = await fs.promises.mkdtemp(join(root,'.ycide-update-'))
      let received = 0, percent = -1
      for (const [i,f] of pending.entries()) {
        if (closed) return
        await stageFile(fs,f,join(staging,i + '.new'),n => {
          received += n
          const next = Math.floor(100 * received / total)
          if (next !== percent) status('下载更新 ' + (percent = next) + '%',received / total)
        })
      }
      await fs.promises.writeFile(join(staging,'plan.json'),JSON.stringify(pending.map(({path,sha256}) => ({path,sha256}))))
      await fs.promises.writeFile(join(staging,'apply.ps1'),'\uFEFF' + script)
      if (closed) return
      ready = staging
      staging = undefined
      status('更新就绪，退出后安装')
      restart = await prompt('更新已下载并校验通过','现在重启，或在下次正常退出后自动安装。','立即重启')
      if (restart) win.close()
    } catch (error) {
      console.warn('更新检查失败',error)
      if (report && !closed) await prompt('更新未完成',String(error) + '\n请检查网络和安装目录写入权限后重试。')
    } finally {
      if (staging) await fs.promises.rm(staging,{recursive:true,force:true}).catch(console.warn)
      if (!ready) status('')
      busy = false
    }
  }
  const manual = (e: IpcMainEvent) => {
    if (e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame) void check(true)
  }
  ipcMain.on('update:check',manual)
  const timer = supported ? setTimeout(() => void check(false),8000) : undefined
  // 保存提示通过后握手。子进程确认就绪才关闭编辑器，并等待主进程退出后写入。
  installers.set(win,async () => {
    if (ready) await startInstaller(ready,restart)
  })
  win.once('closed',() => {
    closed = true
    clearTimeout(timer)
    ipcMain.off('update:check',manual)
    installers.delete(win)
  })
}
