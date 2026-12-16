import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { compileProject, setCompilerHost } from '../../src/main/compiler'
import { libraryManager } from '../../src/main/libraryManager'
import { filterWindowUnits } from '../../src/main/windowUiService'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { getYcmdCommands, scanYcmdRegistry } from '../../src/main/ycmd-registry'
import { validatePluginManifest } from '../../src/shared/plugin/manifest'

const root = resolve(__dirname, '../..')
const dir = mkdtempSync(join(tmpdir(), 'ycide-eyuyan-'))
const errors: string[] = []
const canBuild = process.platform === 'win32' && existsSync(join(root, 'compiler/zig/zig.exe'))
beforeAll(() => {
  setRuntimeEnv({ appPath: root, isPackaged: false, userDataPath: dir, appVersion: 'test' })
  setCompilerHost({
    emitOutput: m => { if (m.type === 'error') errors.push(m.text) },
    requestFocusIdeWindow: () => {}, notifyProcessExit: () => {}, openPathExternally: async () => '',
  })
  libraryManager.scan()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function build(lines: string[]) {
  errors.length = 0
  writeFileSync(join(dir, 'demo.epp'), 'ProjectName=demo\nOutputType=Console\nPlatform=x64\nFile=EYC|program.eyc|0\n')
  writeFileSync(join(dir, 'program.eyc'), ['.版本 2', '.程序集 程序集1', '', '.子程序 _启动子程序', ...lines, ''].join('\r\n'))
  return compileProject({ projectDir: dir, mode: 'build' })
}

describe('易语言支持库转换', () => {
  it('扫描全部清单，保留源码索引以及独立的命令标识', () => {
    const registry = scanYcmdRegistry()
    expect(registry.errors).toEqual([])
    const imported = registry.libraries.filter(lib => lib.manifests.some(item => item.manifest?.interfaceOnly !== undefined))
    expect(imported).toHaveLength(64)
    for (const id of ['ewizard', 'elogopanel']) {
      expect(registry.libraries.some(lib => lib.name === id)).toBe(false)
      expect(libraryManager.getLibInfo(id)).toBeNull()
    }
    const ids = new Set<string>()
    for (const lib of imported) {
      const plugin = JSON.parse(readFileSync(join(lib.folderPath, 'plugin.json'), 'utf8'))
      expect(validatePluginManifest(plugin).ok, lib.name).toBe(true)
      expect(plugin.contributes.libraries).toEqual([{ name: lib.name }])
      const info = libraryManager.getLibInfo(lib.name)!
      expect(info.guid, lib.name).not.toBe('-')
      info.commands.forEach((cmd, index) => {
        expect(cmd.commandIndex).toBe(index)
        expect(cmd.englishName.startsWith(lib.name + '.')).toBe(true)
        ids.add(cmd.englishName)
      })
    }
    expect(ids.size).toBe(4058)
    expect(getYcmdCommands(undefined, 'linux').some(cmd => ids.has(cmd.englishName))).toBe(false)
    expect(libraryManager.getLibInfo('script')?.windowUnits[0].runtimeType).toBe('EuiScript')
    expect(libraryManager.getLibInfo('spec')?.commands.find(cmd => cmd.name === '取变量地址')?.returnType).toBe('长整数型')
  })

  it('按需启用，同名成员按类型区分，隐藏命令不参与补全', () => {
    expect(libraryManager.getAllCommands('windows').some(c => c.interfaceOnly)).toBe(false)
    for (const name of ['console', 'edatastructure', 'iext']) expect(libraryManager.load(name).success).toBe(true)
    const commands = libraryManager.getAllCommands('windows')
    const colors = libraryManager.getLibInfo('console')!.dataTypes.find(t => t.name === '控制台颜色')
    expect(colors?.isEnum).toBe(true)
    expect(colors?.members?.find(m => m.name === '红色')?.value).toBe('0x0000000A')
    expect(commands.filter(c => c.name === '压入').map(c => c.ownerTypeName)).toEqual(expect.arrayContaining(['栈', '队列']))
    expect(commands.some(c => c.isHidden)).toBe(false)
    expect(commands.find(c => c.name === '取光标位置' && c.ownerTypeName === '控制台对象')).toMatchObject({
      isMember: true, interfaceOnly: false, params: [
        { name: '横坐标', description: '光标的横坐标', isVariable: true }, { name: '纵坐标', isVariable: true },
      ],
    })
    const tree = libraryManager.getLibInfo('iext')!.windowUnits.find(u => u.name === '树型框')!
    expect(tree.properties.find(p => p.name === '边框')?.pickOptions).toContain('凹入式')
    expect(tree.events.find(e => e.name === '开始编辑')).toMatchObject({ returnType: '逻辑型', args: [{ name: '项目索引' }] })
    expect(libraryManager.getAllWindowUnits('windows').some(u => u.libraryName === 'iext')).toBe(false)
    expect(libraryManager.getLoadedLibraryFiles('windows').some(l => l.name === 'console')).toBe(true)
    libraryManager.unload('console')
    expect(libraryManager.getAllCommands('windows').some(c => c.libraryFileName === 'console')).toBe(false)
  })

  it('纯组件库仅在启用后的 Windows 原生窗口工具箱显示', () => {
    expect(libraryManager.getLibInfo('ycui')?.commands).toEqual([])
    expect(libraryManager.getAllWindowUnits('windows').some(u => u.libraryName === 'ycui')).toBe(false)
    expect(libraryManager.load('ycui').success).toBe(true)
    const units = libraryManager.getAllWindowUnits('windows').filter(u => u.libraryName === 'ycui')
    expect(filterWindowUnits(units).map(u => u.name)).toEqual(['ycUI按钮'])
    expect(filterWindowUnits(units, 'ycide.eui.selfdraw')).toEqual([])
    expect(libraryManager.getAllWindowUnits('linux').some(u => u.libraryName === 'ycui')).toBe(false)
    expect(units[0].properties.find(p => p.name === '圆角半径')).toMatchObject({ messageIndex: 1, defaultValue: 4 })
    libraryManager.unload('ycui')
  })

  it.skipIf(!canBuild)('实际编译 Windows 窗口并验证 ycUI 属性和单击事件', async () => {
    const projectDir = mkdtempSync(join(dir, 'window-'))
    libraryManager.load('ycui')
    errors.length = 0
    const example = join(root, 'examples/ycui-button')
    copyFileSync(join(example, '自绘按钮.epp'), join(projectDir, '自绘按钮.epp'))
    const form = JSON.parse(readFileSync(join(example, '_启动窗口.efw'), 'utf8'))
    form.properties = { 可视: false }
    writeFileSync(join(projectDir, '_启动窗口.efw'), JSON.stringify(form))
    const before = join(projectDir, 'before.txt')
    const after = join(projectDir, 'after.txt')
    const record = (file: string) =>
      '写到文件 (“' + file + '”, 到字节集 (到文本 (样式按钮.圆角半径) ＋ “,” ＋ 到文本 (样式按钮.主色模式) ＋ “,” ＋ 样式按钮.标题))'
    const program = readFileSync(join(example, '_启动窗口.eyc'), 'utf8')
    // 模拟鼠标单击样式按钮，随后用空格键激活关闭按钮，两个事件依次分发。
    writeFileSync(join(projectDir, '_启动窗口.eyc'), [
      program.replace('销毁 ()', record(after) + '\n销毁 ()'), '', '.子程序 __启动窗口_创建完毕',
      record(before), '样式按钮.发送信息 (513, 1, 65537)', '样式按钮.发送信息 (514, 0, 65537)',
      '关闭按钮.发送信息 (256, 32, 0)', '关闭按钮.发送信息 (257, 32, 0)', '',
    ].join('\n'))
    const result = await compileProject({ projectDir, mode: 'compile' })
    expect(result.success, errors.join('\n')).toBe(true)
    execFileSync(result.outputFile!, [], { cwd: projectDir, windowsHide: true, timeout: 10000 })
    expect(readFileSync(before, 'utf8')).toBe('12,1,切换到灰色直角')
    expect(readFileSync(after, 'utf8')).toBe('0,0,切换到蓝色圆角')
    libraryManager.unload('ycui')
  }, 120000)

  it.skipIf(!canBuild)('未实现的命令在转译时给出明确错误', async () => {
    libraryManager.load('dp1')
    const result = await build(['压缩数据 (到字节集 (“test”))'])
    expect(result.success).toBe(false)
    expect(errors.join('\n')).toContain('尚无运行时实现')
  }, 90000)

  it.skipIf(!canBuild)('x64 真编译调用内码转换，使用支持库常量', async () => {
    libraryManager.load('cncnv')
    const result = await build([
      '调试输出 (内码转换 (“汉语ABC”, #GBK简体到繁体))',
      '调试输出 (内码转换 (“漢語ABC”, #GBK繁体到简体))',
      '调试输出 (内码转换 (“汉字”, #GBK到BIG5))',
      '调试输出 (内码转换 (“漢字”, #BIG5到GBK))',
      '调试输出 (内码转换 (“漢語”, #BIG5到GBK简体))',
      '调试输出 (内码转换 (“日本語”, #GBK到SJIS))',
      '调试输出 (内码转换 (“日本語”, #SJIS到GBK))',
    ])
    expect(result.success, errors.join('\n')).toBe(true)
    const output = execFileSync(result.outputFile!, [], { cwd: dir, windowsHide: true, timeout: 15000, encoding: 'utf8' })
    const values = output.split(/\r?\n/).filter(line => line.startsWith('* ')).map(line => line.match(/[一-龥A-Z]+/)?.[0])
    expect(values).toEqual(['漢語ABC', '汉语ABC', '漢字', '漢字', '汉语', '日本語', '日本語'])
  }, 120000)
})
