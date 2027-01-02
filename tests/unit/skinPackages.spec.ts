import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { crc32, deflateSync } from 'node:zlib'
import AdmZip from 'adm-zip'
import { validatePluginManifest } from '../../src/shared/plugin/manifest'
import { SkinPackages } from '../../src/main/skinPackages'
import { parseSkinArchive, buildSkinArchive } from '../../src/main/skinArchive'
import { builtinSkins } from '../../src/shared/builtinSkins'
import { classicSkinId, defaultSkinId, validSkinId, validateSkin } from '../../src/shared/skin'
const host = '0.1.10'
const dark = () => builtinSkins(host)[1]
function fixture() {
  const skin = JSON.parse(JSON.stringify(dark())) as ReturnType<typeof dark>
  skin.images = {}
  const info = skin.definition.manifest
  info.id = 'example.studio'
  info.name = '桌面布局'
  return skin
}
function image(width = 1, height = 1) {
  function chunk(name: string, data: Buffer) {
    const buffer = Buffer.alloc(12 + data.length)
    buffer.writeUInt32BE(data.length)
    buffer.write(name, 4)
    data.copy(buffer, 8)
    buffer.writeUInt32BE(crc32(buffer.subarray(4, -4)), buffer.length - 4)
    return buffer
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, 110, 220, 220, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function editZip(modify: (zip: AdmZip) => void) {
  const zip = new AdmZip(buildSkinArchive(fixture(), host))
  modify(zip)
  return zip.toBuffer()
}
function errorFromFile(path: string, bytes: Buffer) {
  return () =>
    parseSkinArchive(
      editZip((z) => z.addFile(path, bytes)),
      host
    )
}
let dir: string
let repo: SkinPackages
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ycide-skin-'))
  repo = new SkinPackages(join(dir, '已安装'), host)
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 2 }))
function pick(version = '1.0.0', id = 'example.studio', name = '桌面布局') {
  const src = fixture()
  Object.assign(src.definition.manifest, { version, id, name })
  const path = join(dir, '导入.ycskin')
  writeFileSync(path, buildSkinArchive(src, host))
  return repo.prepare(path)
}
describe('皮肤包声明与发行格式', () => {
  it('全部内置皮肤仅靠相同格式的数据即可完整往返', () => {
    const list = repo.list()
    expect(list.map((v) => v.id)).toEqual([
      defaultSkinId,
      classicSkinId,
      'ycide.panels',
      'ycide.focus',
      'ycide.ai',
      'ycide.dual',
      'ycide.factory',
      'ycide.orbit',
      'ycide.jade',
      'ycide.nebula',
      'ycide.win98',
      'ycide.meadow',
      'ycide.turbo',
      'ycide.amber',
      'ycide.mobile',
      'ycide.macos',
      'ycide.liquid',
      'ycide.angels',
      'ycide.win2000',
      'ycide.silver',
      'ycide.aero',
      'ycide.metro',
      'ycide.win10',
      'ycide.win11',
      'ycide.studio',
    ])
    for (const item of list) {
      const skin = repo.read(item.id)
      expect(skin.images['preview.png']).toMatch(/^data:image\/png;base64,/)
      if (item.id === 'ycide.angels') {
        expect(skin.definition.manifest.name).toBe('绝区零，妄想天使')
        const copy = repo.design(skin)
        expect(copy.images['images/trio.png']).toBe(skin.images['images/trio.png'])
        expect(copy.images['icons/heart.png']).toBeTruthy()
        expect(copy.images['images/soda.png']).toBeTruthy()
      }
      if (item.id === 'ycide.studio') {
        expect(skin.definition.style?.icons).toBeUndefined()
        expect(Object.keys(skin.images)).toEqual(['preview.png'])
      }
      const fromFile = parseSkinArchive(buildSkinArchive(skin, host), host)
      expect(fromFile.definition).toEqual(skin.definition)
      expect(fromFile.builtin).toBe(false)
    }
  })
  it('允许无配色、不同工具行和未知可选能力', () => {
    const { manifest, layout } = fixture().definition
    const minimal = {
      manifest: { ...manifest, optional: ['future.tools'] },
      layout,
      toolbars: { rows: [['file:save', '|', 'window:list']] },
    }
    expect(validateSkin(minimal, host)).toEqual(minimal)
  })
  it.each([
    ['format', 2],
    ['entry', '../layout.json'],
    ['name', '<img>'],
    ['id', '../abc'],
    ['minHost', '0.1.11'],
    ['maxHost', '0.1.9'],
    ['version', '1.00.1'],
    ['license', ''],
    ['requires', ['unknown.extension']],
    ['author', 'https://bad.invalid'],
  ])('拒绝不兼容字段并注明 manifest.%s', (key, v) => {
    const def = fixture().definition
    Object.assign(def.manifest, { [key as string]: v })
    expect(() => validateSkin(def, host)).toThrow('manifest.json .' + key)
  })
  it('只允许可显示的命令，无参数，无自动执行入口', () => {
    for (const item of [
      'aiTool:terminalSend',
      'documents:applyEdit',
      'file:openRecent',
      'file:exit',
      { command: 'file:save', args: [1] },
    ]) {
      const def = fixture().definition
      expect(() => validateSkin({ ...def, toolbars: { rows: [[item]] } }, host)).toThrow('toolbars.json')
      expect(() =>
        validateSkin({ ...def, menus: { order: ['file'], extra: { file: [item] } } }, host)
      ).toThrow('menus.json')
    }
  })
  it('拒绝脚本、链接、额外 CSS、非法结构、漏掉的单例和缺失资源', () => {
    const base = fixture().definition
    const cases = [
      { onLoad: 'alert(1)' },
      { welcome: { kind: 'portal', heading: '<b>标题</b>' } },
      { style: { css: 'body{display:none}' } },
      { style: { font: 'url(https://foo.invalid)' } },
      { theme: { base: '默认浅色', colors: { '--table-bg': 'url(file:///a)' } } },
      {
        theme: {
          base: '默认浅色',
          gradients: { base: { enabled: true, type: 'radial', secondColors: { '--bg-primary': 'url(/a)' } } },
        },
      },
      { layout: { ...base.layout, tree: { id: 'documents', kind: 'documents' } } },
      { layout: { ...base.layout, projectPath: '私有工程' } },
      { windows: { buttons: 'none' } },
      { welcome: { kind: 'portal', banner: 'images/missing.png' } },
      { style: { icons: { 'file:save': 'https://foo.invalid/icon.png' } } },
    ]
    for (const c of cases) expect(() => validateSkin({ ...base, ...c }, host)).toThrow()
    const copy: Record<string, unknown> = {}
    copy.contained = copy
    expect(() => validateSkin(copy, host)).toThrow('层级')
  })
  it('分区背景只接受包内资源和限定范围的参数', () => {
    const base = fixture().definition
    const image = 'images/sea.png'
    const assets = new Set([image, 'images/test.gif'])
    const bg = { image, fit: 'cover', opacity: 50, blur: 0, saturation: 100 }
    const check = (editor: unknown) =>
      validateSkin({ ...base, style: { backgrounds: { editor } } }, host, assets)
    expect(() => check(bg)).not.toThrow()
    for (const change of [
      { image: 'https://invalid.test/1.png' },
      { image: 'images/test.gif' },
      { animation: image },
      { fit: 'invalid' },
      { opacity: 101 },
      { blur: -1 },
      { saturation: 201 },
      { blur: 1.5 },
    ]) {
      expect(() => check({ ...bg, ...change })).toThrow('backgrounds')
    }
    expect(errorFromFile('images/bad.gif', Buffer.from('GIF89a'))).toThrow('GIF')
    expect(errorFromFile('icons/bad.gif', Buffer.from('GIF89a'))).toThrow('未允许')
  })
  it('内嵌颜色、渐变、流程线和 PNG 保持原值', () => {
    const skin = fixture()
    const png = 'data:image/png;base64,' + image().toString('base64')
    skin.images = { 'icons/save.png': png, 'preview.png': png, 'images/cover.png': png }
    const d = skin.definition
    d.welcome!.banner = 'images/cover.png'
    d.style!.icons = { 'file:save': 'icons/save.png' }
    d.theme!.gradients = {
      base: { type: 'linear-right', enabled: true, secondColors: { '--bg-primary': '#ff00ff' } },
    }
    d.theme!.flowLine = {
      mode: 'single',
      single: { mainColor: '#0055FF' },
      multi: { mainColor: '#024688', depthHueStep: 8, depthSaturationStep: -4, depthLightnessStep: 3 },
    }
    const baked = buildSkinArchive(skin, host)
    expect(parseSkinArchive(baked, host)).toEqual({ ...skin, builtin: false })
  })
})
describe('解包限制', () => {
  it.each([
    'app.exe',
    'view.js',
    'style.css',
    'index.html',
    'images/web.svg',
    'manifest.exe',
    'logs/session.txt',
  ])('拒绝其他文件 %s', (file) => {
    expect(errorFromFile(file, Buffer.from('x'))).toThrow('未允许')
  })
  it('校验原始路径、重复条目、本地头、特殊文件和校验值', () => {
    const plain = buildSkinArchive(fixture(), host)
    function swap(old: string, next: string) {
      expect(old.length).toBe(next.length)
      return Buffer.from(plain.toString('latin1').split(old).join(next), 'latin1')
    }
    for (const path of ['../abc.json', '/a/bcd.json', 'C:/abc.json', '..\\abc.json'])
      expect(() => parseSkinArchive(swap('layout.json', path), host)).toThrow('未允许')
    expect(() => parseSkinArchive(swap('menus.json', 'style.json'), host)).toThrow('重复')
    const changed = Buffer.from(plain)
    changed[30] ^= 1
    expect(() => parseSkinArchive(changed, host)).toThrow('目录')
    const link = Buffer.from(plain)
    link.writeUInt32LE(0xa1ff0000, link.readUInt32LE(link.length - 6) + 38)
    expect(() => parseSkinArchive(link, host)).toThrow('链接')
    const broken = Buffer.from(plain)
    broken[33 + broken.readUInt16LE(26) + broken.readUInt16LE(28)] ^= 8
    expect(() => parseSkinArchive(broken, host)).toThrow()
  })
  it('限制文件数、体积、嵌套深度、解压总量和图片像素数', () => {
    expect(errorFromFile('images/one.png', Buffer.alloc(2 * 1024 * 1024 + 1))).toThrow('体积')
    expect(errorFromFile('icons/small.png', image(257))).toThrow('256')
    expect(errorFromFile('preview.png', image(4096))).toThrow('2048')
    expect(errorFromFile('preview.png', Buffer.from('html'))).toThrow('PNG')
    expect(() =>
      parseSkinArchive(
        editZip((z) => {
          for (let i = 0; i < 100; i++) z.addFile('icons/item' + i + '.png', image())
        }),
        host
      )
    ).toThrow('96')
    expect(() =>
      parseSkinArchive(
        editZip((z) => {
          for (let i = 0; i < 7; i++) z.addFile('images/item' + i + '.png', Buffer.alloc(2 * 1024 * 1024))
        }),
        host
      )
    ).toThrow('体积')
    expect(errorFromFile('editor.json', Buffer.from('['.repeat(50) + '0' + ']'.repeat(50)))).toThrow('层级')
  })
  it('缺少入口、乱码和不完整的压缩包均不可导入', () => {
    expect(() =>
      parseSkinArchive(
        editZip((z) => z.deleteFile('layout.json')),
        host
      )
    ).toThrow('layout.json')
    expect(errorFromFile('editor.json', Buffer.from([0xff, 0xee]))).toThrow('UTF-8')
    expect(() => parseSkinArchive(Buffer.alloc(8), host)).toThrow('目录')
  })
})
describe('本地导入与恢复', () => {
  it('区分同名、同 ID、升级和内置，拒绝重放或旧版本覆盖', () => {
    const first = pick()
    expect(first.conflict).toBeUndefined()
    const id = repo.install(first.token, 'install')
    expect(() => repo.install(first.token, 'install')).toThrow()
    const old = pick('0.9.8')
    expect(old.upgrade).toBe(false)
    expect(() => repo.install(old.token, 'update')).toThrow()
    const sameName = pick('1.0.0', 'example.another')
    expect(sameName.conflict).toBe('name')
    expect(() => repo.install(sameName.token, 'install')).toThrow()
    const copy = repo.install(sameName.token, 'copy', '另存的皮肤')
    expect(copy).not.toEqual(id)
    const builtin = pick('4.0.0', classicSkinId)
    expect(builtin.conflict).toBe('builtin')
    expect(() => repo.install(builtin.token, 'update')).toThrow()
    expect(() => repo.remove(classicSkinId)).toThrow('只读')
    expect(repo.read(id).definition.manifest.version).toBe('1.0.0')
  })
  it('损坏的升级包保留原文件，成功升级后可修复和移除', () => {
    const id = repo.install(pick().token, 'install')
    const path = join(dir, '已安装', id + '.ycskin')
    const previous = readFileSync(path)
    const bad = join(dir, '错误.ycskin')
    writeFileSync(bad, Buffer.alloc(42))
    expect(() => repo.prepare(bad)).toThrow()
    expect(readFileSync(path)).toEqual(previous)
    const next = pick('1.1.3')
    expect(next.upgrade).toBe(true)
    repo.install(next.token, 'update')
    expect(repo.read(id).definition.manifest.version).toBe('1.1.3')
    expect(repo.read(id, '1.0.0').definition.manifest.version).toBe('1.0.0')
    repo.install(pick('1.2.0').token, 'update', undefined, '1.0.0')
    expect(repo.read(id).definition.manifest.version).toBe('1.2.0')
    expect(repo.read(id, '1.0.0').definition.manifest.version).toBe('1.0.0')
    expect(() => repo.read(id, '1.1.3')).toThrow('确认')
    writeFileSync(path, Buffer.alloc(9 * 1024 * 1024))
    expect(repo.list().find((x) => x.id === id)?.repairable).toBe(true)
    repo.repair(id)
    expect(repo.read(id).definition.manifest.version).toBe('1.0.0')
    repo.remove(id)
    expect(readdirSync(join(dir, '已安装'))).toEqual([])
  })
  it('解码器拒绝的 PNG 不会替换原有文件', () => {
    const strict = new SkinPackages(join(dir, '已安装'), host, () => false)
    const id = repo.install(pick().token, 'install')
    const path = join(dir, '预览失败.ycskin')
    writeFileSync(
      path,
      editZip((z) => z.addFile('preview.png', image()))
    )
    expect(() => strict.prepare(path)).toThrow('preview.png')
    expect(strict.read(id).definition.manifest.version).toBe('1.0.0')
  })
  it('另存副本和导出不携带会话数据，不修改内置皮肤', () => {
    const layout = { ...repo.read(classicSkinId).definition.layout, documents: 'tabs' as const }
    const id = repo.saveCopy(classicSkinId, '个人桌面', layout)
    const target = join(dir, '分享.ycskin')
    repo.export(id, target)
    expect(existsSync(target)).toBe(true)
    expect(repo.read(classicSkinId).definition.layout.documents).toBe('mdi')
    expect(parseSkinArchive(readFileSync(target), host).definition.layout.documents).toBe('tabs')
    expect(() => repo.export(id, target, { ...layout, history: ['private project'] })).toThrow('history')
    expect(() =>
      repo.export(id, target, { ...layout, tree: { ...layout.tree, filePath: 'secret' } })
    ).toThrow('filePath')
    expect(() => repo.saveCopy(id, '个人桌面')).toThrow('同名')
    for (const name of ['CON', 'con.test', 'x.txt/../a', 'C:\\tmp', '..', 'x.y.', '默认'])
      expect(validSkinId(name)).toBe(false)
  })
})

it('设计器导出裁剪未引用图片，导入不安装，另存时保护同名项和无效结构', () => {
  const b = fixture()
  const png = 'data:image/png;base64,' + image().toString('base64')
  b.images = { 'preview.png': png, 'icons/save.png': png, 'images/unused.png': png }
  b.definition.style = { icons: { 'file:save': 'icons/save.png' } }
  b.definition.windows = { prefer: 'output' }
  b.definition.menus = { order: ['file'], keys: { file: 'Z' }, prefixKeys: true }
  const out = join(dir, '设计.ycskin')
  repo.exportDesign(b, out)
  const copy = repo.openDesign(out)
  expect(Object.keys(copy.images).sort()).toEqual(['icons/save.png', 'preview.png'])
  expect(copy.definition).toEqual(b.definition)
  expect(repo.list().some((x) => x.manifest?.name === b.definition.manifest.name)).toBe(false)
  expect(repo.read(repo.saveDesign(copy)).definition.layout).toEqual(b.definition.layout)
  expect(() => repo.saveDesign(copy)).toThrow(/同名/)
  b.definition.menus.keys = { file: 'E' }
  expect(() => repo.exportDesign(b, out)).toThrow(/助记符/)
  expect(repo.openDesign(out)).toEqual(copy)
  delete b.images['icons/save.png']
  expect(() => repo.saveDesign(b)).toThrow(/图片/)
})

describe('SK8 插件皮肤与分享', () => {
  const id = 'demo.gallery.night',
    pluginId = 'demo.gallery',
    path = 'night.ycskin'
  const declaration = { id: pluginId, publisher: 'demo', version: '1.0.0', displayName: '界面示例' }
  it('只接收插件自己的标识和包路径，不改变已有主题贡献', () => {
    const check = (skins: unknown[]) =>
      validatePluginManifest({
        ...declaration,
        contributes: { skins, themes: [{ id: '夜间', path: 'theme.json' }] },
      }).ok
    expect(check([{ id, path }])).toBe(true)
    for (const bad of [
      { id, path: '../escape.ycskin' },
      { id, path: 'night.js' },
      { id, path, run: 'doSomething' },
      { id: 'ycide.ai', path },
      { id, path: '/tmp/x.ycskin' },
      { id, path: 'C:/x.ycskin' },
    ])
      expect(check([bad])).toBe(false)
    expect(
      check([
        { id, path },
        { id, path },
      ])
    ).toBe(false)
    expect(
      validatePluginManifest({
        ...declaration,
        contributes: { themes: [{ id: '夜间', path: 'theme.json' }] },
      }).ok
    ).toBe(true)
  })
  it('指南最小包可直接安装、调整、导出和卸载', () => {
    const folder = join(process.cwd(), 'docs/skins')
    const sample = JSON.parse(readFileSync(join(folder, 'plugin.json'), 'utf8'))
    expect(validatePluginManifest(sample).ok).toBe(true)
    const plugin = new SkinPackages(join(dir, 'examples'), host, undefined, () =>
      sample.contributes.skins.map((s: { path: string; id: string }) => ({
        ...s,
        root: folder,
        pluginId: sample.id,
      }))
    )
    expect(plugin.read('example.gallery.minimal').pluginId).toBe(sample.id)
    const offer = repo.prepare(join(folder, 'minimal.ycskin'))
    const id = repo.install(offer.token, 'install')
    expect(Object.keys(repo.read(id).definition).sort()).toEqual(['layout', 'manifest'])
    const file = join(dir, 'saved.ycskin')
    repo.export(id, file, { ...repo.read(id).definition.layout, status: false })
    expect(repo.openDesign(file).definition.layout.status).toBe(false)
    repo.remove(id)
    expect(repo.list().some((x) => x.id === id)).toBe(false)
  })
  it('插件包只读，损坏或版本更新不覆盖本地副本，禁用后消失', () => {
    let enabled = true
    const source = { id, pluginId, root: dir, path }
    const library = new SkinPackages(join(dir, 'skins'), host, undefined, () => (enabled ? [source] : []))
    const file = join(dir, path)
    const bundle = fixture()
    writeFileSync(file, buildSkinArchive(bundle, host))
    expect(library.list().find((x) => x.id === id)?.error).toBeTruthy()
    expect(() => library.read(id)).toThrow('ID')
    bundle.definition.manifest.id = id
    writeFileSync(file, buildSkinArchive(bundle, host))
    expect(library.read(id).pluginId).toBe(pluginId)
    expect(library.read(id).builtin).toBe(false)
    expect(() => library.remove(id)).toThrow()
    const copy = library.saveCopy(id, '另一套')
    expect(library.prepare(file).conflict).toBe('plugin')
    bundle.definition.manifest.version = '2.0.0'
    writeFileSync(file, buildSkinArchive(bundle, host))
    expect(() => library.read(id, '1.0.0')).toThrow('升级')
    expect(library.read(id).definition.manifest.version).toBe('2.0.0')
    enabled = false
    expect(library.list().some((x) => x.id === id)).toBe(false)
    expect(library.read(copy).definition.manifest.name).toBe('另一套')
    enabled = true
    writeFileSync(file, '损坏')
    expect(library.list().find((x) => x.id === id)?.error).toBeTruthy()
    expect(library.read(copy).pluginId).toBeUndefined()
  })
  it('本地已安装的同 ID 优先，其他作者和旧版不能冒充升级', () => {
    const original = pick('2.0.0', id)
    repo.install(original.token, 'install')
    const library = new SkinPackages(join(dir, '已安装'), host, undefined, () => [
      { id, pluginId, root: dir, path },
    ])
    expect(library.read(id).builtin).toBe(false)
    expect(library.list().filter((x) => x.id === id)).toHaveLength(1)
    expect(pick('1.0.0', id).upgrade).toBe(false)
    const other = fixture()
    Object.assign(other.definition.manifest, { id, version: '3.0.0', author: '另一位作者' })
    const file = join(dir, path)
    writeFileSync(file, buildSkinArchive(other, host))
    const offer = repo.prepare(file)
    expect(offer.conflict).toBe('author')
    expect(() => repo.install(offer.token, 'update')).toThrow()
    expect(repo.read(id).definition.manifest.version).toBe('2.0.0')
    const copy = repo.install(offer.token, 'copy', '另一作者的布局')
    expect(repo.read(copy).definition.manifest.author).toBe('另一位作者')
  })
})

it('设计器按原标识更新，保留图标与备份并拒绝改写内置皮肤', () => {
  const b = fixture()
  b.images['preview.png'] = 'data:image/png;base64,' + image().toString('base64')
  const id = repo.saveDesign(b)
  const edit = repo.read(id)
  edit.definition.style = { workbenchIcons: { 'tree:project': 'icons/project.png' } }
  edit.images['icons/project.png'] = b.images['preview.png']
  expect(repo.saveDesign(edit, id)).toBe(id)
  expect(repo.read(id).images['icons/project.png']).toBeTruthy()
  expect(repo.list().find((item) => item.id === id)?.repairable).toBe(true)
  expect(() => repo.saveDesign(edit, classicSkinId)).toThrow()
  edit.definition.manifest.id = classicSkinId
  expect(() => repo.saveDesign(edit, classicSkinId)).toThrow(/不能覆盖/)
  edit.definition.style.workbenchIcons!['bad:key'] = 'icons/project.png'
  expect(() => repo.saveDesign(edit)).toThrow(/图标/)
})

it('插件修改以同 ID 本地保存，插件资源保持原样', () => {
  const b = fixture()
  const id = 'demo.gallery.day'
  b.definition.manifest.id = id
  const file = join(dir, 'day.ycskin')
  const raw = buildSkinArchive(b, host)
  writeFileSync(file, raw)
  const library = new SkinPackages(join(dir, 'custom'), host, undefined, () => [
    { id, pluginId: 'demo.gallery', root: dir, path: 'day.ycskin' },
  ])
  const edit = library.read(id)
  edit.definition.manifest.name = '本地修改'
  edit.images['preview.png'] = 'data:image/png;base64,' + image().toString('base64')
  expect(library.saveDesign(edit, id)).toBe(id)
  expect(library.read(id).definition.manifest.name).toBe('本地修改')
  expect(library.list().filter((item) => item.id === id)).toHaveLength(1)
  expect(readFileSync(file)).toEqual(raw)
})

it('欢迎页卡片和图片可往返，不接收任意命令、缺图或超限设置', () => {
  const b = fixture()
  const png = 'data:image/png;base64,' + image().toString('base64')
  b.images = { 'preview.png': png, 'icons/start.png': png, 'images/banner.png': png }
  b.definition.welcome = {
    kind: 'glass',
    cards: ['importE', 'file:openProject'],
    icons: { importE: 'icons/start.png' },
    logo: 'images/banner.png',
    mascot: 'images/banner.png',
    background: 'images/banner.png',
    radius: 12,
    opacity: 80,
    sections: [],
    version: false,
  }
  const saved = repo.design(b)
  expect(saved.definition.welcome).toEqual(b.definition.welcome)
  expect(saved.images).toEqual(b.images)
  for (const bad of [
    { cards: ['file:exit'] },
    { cards: ['importE', 'importE'] },
    { radius: 33 },
    { opacity: 101 },
    { recentLimit: -1 },
    { background: 'images/missing.png' },
  ]) {
    expect(() =>
      validateSkin(
        { ...b.definition, welcome: { ...b.definition.welcome, ...bad } },
        host,
        new Set(Object.keys(b.images))
      )
    ).toThrow()
  }
})
