import { app, dialog, ipcMain, nativeImage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { join, dirname } from 'node:path'
import { realpathSync } from 'node:fs'
import { SkinPackages, type SkinSources } from './skinPackages'
import type { SkinBundle, SkinReply } from '../shared/skin'

export function registerSkins(
  owner: () => BrowserWindow | undefined,
  fromWorkbench: (e: IpcMainInvokeEvent) => boolean,
  sources: SkinSources
) {
  const directory = join(app.getPath('userData'), 'skins')
  const packages = new SkinPackages(
    directory,
    app.getVersion(),
    // nativeImage 不解码 GIF。skinArchive 已检查帧结构与预算，应用前由 Chromium 解码动图。
    (source) => source.startsWith('data:image/gif;base64,') || !nativeImage.createFromDataURL(source).isEmpty(),
    sources
  )
  function handle<A extends unknown[], T>(key: string, fn: (...args: A) => T | Promise<T>) {
    ipcMain.handle('skins:' + key, async (event, ...args): Promise<SkinReply<T>> => {
      if (!fromWorkbench(event)) return { ok: false, error: '请在主工作台管理皮肤。' }
      try {
        return { ok: true, data: await fn(...(args as A)) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : '皮肤操作失败。' }
      }
    })
  }
  ipcMain.handle('skins:safeMode', (event) => fromWorkbench(event) && process.argv.includes('--safe-skin'))
  handle('list', () => packages.list())
  handle('read', (id: string, version?: string) => packages.read(id, version))
  async function pick() {
    const result = await dialog.showOpenDialog(owner()!, {
      title: '导入皮肤包',
      filters: [{ name: 'ycIDE 皮肤', extensions: ['ycskin'] }],
      properties: ['openFile'],
    })
    return result.canceled ? undefined : result.filePaths[0]
  }
  handle('pick', async () => {
    const path = await pick()
    return path ? packages.prepare(path) : null
  })
  handle('openDesign', async () => {
    const path = await pick()
    return path ? packages.openDesign(path) : null
  })
  handle('saveDesign', (bundle: SkinBundle, replaceId?: string) => packages.saveDesign(bundle, replaceId))
  handle(
    'install',
    (token: string, action: 'install' | 'update' | 'copy', name?: string, keepVersion?: string) =>
      packages.install(token, action, name, keepVersion)
  )
  handle('saveCopy', (id: string, name: string, layout?: unknown) => packages.saveCopy(id, name, layout))
  handle('remove', (id: string) => packages.remove(id))
  handle('repair', (id: string) => packages.repair(id))
  async function destination(name: string) {
    const result = await dialog.showSaveDialog(owner()!, {
      title: '导出皮肤包',
      defaultPath: name + '.ycskin',
      filters: [{ name: 'ycIDE 皮肤', extensions: ['ycskin'] }],
    })
    if (result.canceled || !result.filePath) return false
    packages.list()
    if (realpathSync(dirname(result.filePath)).toLowerCase() === realpathSync(directory).toLowerCase())
      throw new Error('请导出到安装目录以外的位置，用导入功能更新已有皮肤。')
    return result.filePath
  }
  handle('exportDesign', async (bundle: SkinBundle) => {
    const clean = packages.design(bundle)
    const path = await destination(clean.definition.manifest.name)
    return path && packages.exportDesign(clean, path)
  })
  handle('export', async (id: string, layout?: unknown) => {
    const path = await destination(packages.read(id).definition.manifest.name)
    return path && packages.export(id, path, layout)
  })
}
