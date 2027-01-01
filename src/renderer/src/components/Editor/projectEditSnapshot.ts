import type { EditorTab } from './Editor'
import { sourcePathKey } from '../../languages/eyc/projectCallables'

export interface ProjectEditContext {
  dir: string
  manifest?: string
  current: () => EditorTab[]
  load: (file: string) => Promise<EditorTab | null>
}

// 工程重命名和删除组件共用清单、未保存内容与提交前的版本检查。
export async function projectEditSnapshot({dir,manifest,current,load}: ProjectEditContext) {
  const project = window.api.project
  if (!dir) throw Error('请先打开工程')
  const name = manifest && sourcePathKey(manifest.replace(/[\\/][^\\/]+$/,''))===sourcePathKey(dir)
    ? manifest.split(/[\\/]/).pop() : undefined
  const manifests = name ? [name] : (await window.api.file.readDir(dir) as string[]).filter(s=>/\.epp$/i.test(s))
  if (manifests.length!==1) throw Error('请选择唯一的工程文件')
  const snapshot = () => project.renameFiles(dir, manifests[0])
  const disk = await snapshot()
  const opened = new Map(current().filter(t=>t.filePath).map(t=>[sourcePathKey(t.filePath!),t]))
  const files = []
  for (const f of disk.files) {
    const tab = opened.get(sourcePathKey(f.path))
    const saved = await load(f.path)
    if (!saved) throw Error('无法读取 '+f.name)
    if (tab && tab.savedValue!==saved.savedValue)
      throw Error(f.name+' 已在磁盘上改变，请先处理外部修改')
    files.push({name:f.name,writable:f.writable,tab:tab || saved})
  }
  return { files, async validate() {
    if (JSON.stringify(await snapshot())!==JSON.stringify(disk)) throw Error('工程文件或写入权限已变化，请重新预览')
    const live = new Map(current().filter(t=>t.filePath).map(t=>[sourcePathKey(t.filePath!),t]))
    for (const f of disk.files) {
      const id = sourcePathKey(f.path)
      if (live.get(id)!==opened.get(id)) throw Error(f.name+' 编辑状态已变化，请重新预览')
    }
  }}
}
