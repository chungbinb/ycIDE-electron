import {
  existsSync,
  realpathSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, dirname, relative, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { builtinSkins } from '../shared/builtinSkins'
import {
  compareVersion,
  validSkinId,
  validSkinName,
  checkSkinLayout,
  type SkinBundle,
  type SkinItem,
  type SkinOffer,
} from '../shared/skin'
import { buildSkinArchive, maxArchiveBytes, parseSkinArchive } from './skinArchive'

function checkFile(path: string, reading = true) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
    throw new Error('请使用普通文件，不能使用链接或目录。')
  if (reading && stat.size > maxArchiveBytes) throw new Error('皮肤包不能超过 8 MiB。')
}
function readBytes(path: string) {
  checkFile(path)
  return readFileSync(path)
}
const message = (error: unknown) => (error instanceof Error ? error.message : '读取皮肤失败。')
function removeTemp(path: string) {
  try {
    unlinkSync(path)
  } catch {
    /* 已移入正式位置。 */
  }
}
// 只将本次生成的临时文件移入正式位置，不使用包中的文件名。源文件和目标在同一卷。
function atomicFile(path: string, raw: Buffer, version: string) {
  const temp = mkdtempSync(join(dirname(path), '.ycskin-'))
  const stage = join(temp, 'staged.ycskin')
  try {
    writeFileSync(stage, raw, { flag: 'wx', mode: 0o600 })
    parseSkinArchive(readBytes(stage), version)
    if (existsSync(path)) checkFile(path, false)
    renameSync(stage, path)
  } finally {
    removeTemp(stage)
    try {
      rmdirSync(temp)
    } catch {
      /* 只清理本次新建且为空的临时目录。 */
    }
  }
}
export type SkinSources = () => Array<{ id: string; pluginId: string; root: string; path: string }>
export class SkinPackages {
  private readonly builtins: SkinBundle[]
  private pending?: { token: string; bundle: SkinBundle; expires: number }
  constructor(
    private readonly root: string,
    private readonly version: string,
    private readonly canDecode?: (dataUrl: string) => boolean,
    private readonly sources: SkinSources = () => []
  ) {
    this.builtins = builtinSkins(version)
  }
  private checkRoot() {
    mkdirSync(this.root, { recursive: true })
    const info = lstatSync(this.root)
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error('皮肤目录不是本地普通目录，请检查用户配置。')
  }
  private contributions() {
    const sources = new Map<string, ReturnType<SkinSources>[number]>()
    for (const source of this.sources()) {
      const { id, pluginId } = source
      if (!validSkinId(id) || !id.startsWith(pluginId + '.') || sources.has(id) || this.builtin(id)) continue
      // 安装插件不能接管已有本地包及其备份。
      if (!existsSync(join(this.root, id + '.ycskin')) && !existsSync(join(this.root, id + '.previous')))
        sources.set(id, source)
    }
    return sources
  }
  private plugin(source: ReturnType<SkinSources>[number]): SkinBundle {
    const { id, root, path, pluginId } = source
    const file = join(root, path)
    const rel = relative(realpathSync(root), realpathSync(file))
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('皮肤路径必须在插件目录内。')
    const data = this.openDesign(file)
    if (data.definition.manifest.id !== id) throw new Error('插件声明与皮肤 ID 不一致。')
    return { ...data, pluginId }
  }
  private builtin(id: string) {
    return this.builtins.find((s) => s.definition.manifest.id === id)
  }
  private path(id: string, backup = false) {
    if (!validSkinId(id) || this.builtin(id) || this.contributions().has(id))
      throw new Error('无效 ID 或只读皮肤，请先另存副本。')
    this.checkRoot()
    return join(this.root, id + (backup ? '.previous' : '.ycskin'))
  }
  private disk(id: string, backup = false) {
    const file = this.path(id, backup)
    if (!existsSync(file)) throw new Error('找不到已安装的皮肤，请修复或重新导入。')
    const data = parseSkinArchive(readBytes(file), this.version)
    if (data.definition.manifest.id !== id) throw new Error('文件名与皮肤标识不一致，请重新导入。')
    return data
  }
  read(id: string, version?: string): SkinBundle {
    const source = this.contributions().get(id)
    const bundle = this.builtin(id) ?? (source ? this.plugin(source) : this.disk(id))
    if (source && version !== undefined && version !== bundle.definition.manifest.version)
      throw new Error('插件皮肤已升级，请重新预览。')
    if (version === undefined || bundle.builtin || bundle.definition.manifest.version === version)
      return bundle
    // 安装升级与确认使用是两件事。预览未保留时，重启仍使用上次确认的版本。
    const previous = this.disk(id, true)
    if (previous.definition.manifest.version === version) return previous
    throw new Error('找不到上次确认的皮肤版本，请重新预览。')
  }
  list(): SkinItem[] {
    this.checkRoot()
    const entries: SkinItem[] = this.builtins.map(({ definition }) => ({
      manifest: definition.manifest,
      id: definition.manifest.id,
      builtin: true,
    }))
    for (const source of this.contributions().values()) {
      const { id, pluginId } = source
      try {
        entries.push({ id, pluginId, builtin: false, manifest: this.plugin(source).definition.manifest })
      } catch {
        entries.push({
          id,
          pluginId,
          builtin: false,
          error: '插件皮肤读取失败，请检查包格式、版本和插件目录内的路径。',
        })
      }
    }
    const ids = new Set(
      readdirSync(this.root)
        .filter((x) => /\.(ycskin|previous)$/.test(x))
        .map((f) => f.replace(/\.(ycskin|previous)$/, ''))
        .filter((id) => validSkinId(id) && !this.builtin(id))
    )
    for (const id of [...ids].sort()) {
      try {
        entries.push({
          id,
          builtin: false,
          manifest: this.disk(id).definition.manifest,
          repairable: existsSync(this.path(id, true)),
        })
      } catch (e) {
        entries.push({ id, builtin: false, error: message(e), repairable: existsSync(this.path(id, true)) })
      }
    }
    return entries
  }
  private conflict(bundle: SkinBundle) {
    const m = bundle.definition.manifest
    const entries = this.list()
    const same = entries.find((item) => item.id === m.id)
    const taken = entries.some(
      (item) => item.id !== m.id && item.manifest?.name.toLowerCase() === m.name.toLowerCase()
    )
    const conflict: SkinOffer['conflict'] = same?.pluginId
      ? 'plugin'
      : same?.builtin
        ? 'builtin'
        : same?.manifest && same.manifest.author !== m.author
          ? 'author'
          : taken
            ? 'name'
            : same
              ? 'id'
              : undefined
    const upgrade =
      conflict === 'id' && (!same?.manifest || compareVersion(m.version, same.manifest.version) > 0)
    return { conflict, upgrade }
  }
  prepare(path: string): SkinOffer {
    this.pending = undefined
    const bundle = this.openDesign(path)
    const token = randomUUID()
    this.pending = { token, bundle, expires: Date.now() + 10 * 60_000 }
    return { token, manifest: bundle.definition.manifest, ...this.conflict(bundle) }
  }
  openDesign(path: string) {
    if (!/\.ycskin$/i.test(path)) throw new Error('请选择 .ycskin 皮肤包。')
    const bundle = parseSkinArchive(readBytes(path), this.version)
    if (this.canDecode) {
      for (const [file, data] of Object.entries(bundle.images))
        if (!this.canDecode(data)) throw new Error(file + ' 无法解码，请换用有效的图片。')
    }
    return bundle
  }
  design(input: SkinBundle) {
    const definition = input.definition
    const files = [
      'preview.png',
      definition.welcome?.banner,
      definition.welcome?.background,
      definition.welcome?.mascot,
      definition.welcome?.logo,
      ...Object.values(definition.welcome?.icons ?? {}),
      definition.style?.toolbarSticker,
      ...Object.values(definition.style?.workbenchIcons ?? {}),
      ...Object.values(definition.style?.icons ?? {}),
      ...Object.values(definition.style?.backgrounds ?? {}).flatMap((bg) => [bg.image, bg.animation]),
    ]
    const images: Record<string, string> = {}
    for (const file of files) {
      if (!file) continue
      const data = input.images[file]
      if (typeof data !== 'string' || data.length > 3 * 1024 * 1024) throw Error('请补齐或缩小图片 ' + file)
      images[file] = data
    }
    const raw = buildSkinArchive({ definition, images, builtin: false }, this.version)
    const clean = parseSkinArchive(raw, this.version)
    if (this.canDecode && Object.values(clean.images).some((url) => !this.canDecode!(url)))
      throw Error('图片无法解码')
    return clean
  }
  saveDesign(input: SkinBundle, replaceId?: string) {
    const bundle = this.design(input)
    if (replaceId !== undefined) {
      const { id, name } = bundle.definition.manifest
      if (id !== replaceId || !validSkinId(id) || this.builtin(id)) throw Error('不能覆盖此皮肤。')
      this.checkRoot()
      const current = this.read(id)
      if (
        this.list().some((item) => item.id !== id && item.manifest?.name.toLowerCase() === name.toLowerCase())
      )
        throw Error('皮肤名称已存在。')
      if (!current.pluginId) return this.write(bundle, true)
      // 插件包保持原样，本地同 ID 的设计优先加载。
      atomicFile(join(this.root, id + '.ycskin'), buildSkinArchive(bundle, this.version), this.version)
      return id
    }
    return this.copy(bundle, bundle.definition.manifest.name)
  }
  exportDesign(input: SkinBundle, path: string) {
    if (!/\.ycskin$/i.test(path)) throw Error('导出文件需要 .ycskin 扩展名。')
    atomicFile(path, buildSkinArchive(this.design(input), this.version), this.version)
    return true
  }
  install(token: string, action: 'install' | 'update' | 'copy', name?: string, keepVersion?: string) {
    const p = this.pending
    if (!p || p.token !== token || p.expires < Date.now())
      throw new Error('导入凭证已过期，请重新选择皮肤包。')
    const { conflict, upgrade } = this.conflict(p.bundle)
    let result: string
    if (action === 'copy') result = this.copy(p.bundle, name)
    else {
      if (!((action === 'install' && !conflict) || (action === 'update' && upgrade)))
        throw new Error('安装条件已变化，内置、重名或旧版本请另存副本。')
      result = this.write(p.bundle, action === 'update', keepVersion)
    }
    this.pending = undefined
    return result
  }
  private write(bundle: SkinBundle, replace: boolean, keepVersion?: string) {
    const id = bundle.definition.manifest.id
    const target = this.path(id)
    if (!replace && existsSync(target)) throw new Error('目标已存在，请选择其他名称。')
    const raw = buildSkinArchive(bundle, this.version)
    let previous: Buffer | undefined
    if (replace && existsSync(target)) {
      try {
        const installed = this.disk(id)
        // 连续导入多个版本也不覆盖仍在使用的最后一次确认版本。
        if (!keepVersion || installed.definition.manifest.version === keepVersion)
          previous = buildSkinArchive(installed, this.version)
      } catch {
        /* 已损坏的副本不能覆盖可修复的备份。 */
      }
    }
    const backup = this.path(id, true)
    // 新装保留一份可自修复的包，升级时保留升级前的最后有效版本。
    if (previous || !existsSync(backup)) atomicFile(backup, previous ?? raw, this.version)
    try {
      atomicFile(target, raw, this.version)
    } catch (error) {
      if (!replace && !existsSync(target)) removeTemp(backup)
      throw error
    }
    return id
  }
  private copy(bundle: SkinBundle, name?: string) {
    if (!validSkinName(name)) throw new Error('请输入有效的副本名称，限 40 字。')
    if (this.list().some((s) => s.manifest?.name.toLowerCase() === name.toLowerCase()))
      throw new Error('已有同名皮肤，请换一个名称。')
    const manifest = { ...bundle.definition.manifest, name, id: 'local.' + randomUUID(), version: '1.0.0' }
    return this.write({ ...bundle, definition: { ...bundle.definition, manifest }, builtin: false }, false)
  }
  private withLayout(id: string, layout?: unknown) {
    const bundle = this.read(id)
    if (layout === undefined) return bundle
    checkSkinLayout(layout)
    return { ...bundle, definition: { ...bundle.definition, layout } }
  }
  saveCopy(id: string, name: string, layout?: unknown) {
    return this.copy(this.withLayout(id, layout), name)
  }
  export(id: string, path: string, layout?: unknown) {
    if (!/\.ycskin$/i.test(path)) throw new Error('导出文件需要 .ycskin 扩展名。')
    const bundle = this.withLayout(id, layout)
    atomicFile(path, buildSkinArchive(bundle, this.version), this.version)
    return true
  }
  repair(id: string) {
    const data = this.disk(id, true)
    atomicFile(this.path(id), buildSkinArchive(data, this.version), this.version)
    return true
  }
  remove(id: string) {
    const target = this.path(id),
      backup = this.path(id, true)
    for (const file of [backup, target]) {
      if (!existsSync(file)) continue
      if (!lstatSync(file).isFile()) throw new Error('皮肤文件异常，请检查皮肤目录。')
      unlinkSync(file)
    }
    return true
  }
}
