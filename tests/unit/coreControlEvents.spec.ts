import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { compileProject, setCompilerHost } from '../../src/main/compiler'
import { libraryManager } from '../../src/main/libraryManager'

const root = resolve(__dirname, '../..')
it.skipIf(process.platform !== 'win32' || !existsSync(join(root, 'compiler/zig/zig.exe')))('核心库原生可视控件逐个创建并接收带参鼠标事件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ycide-core-events-'))
  try {
    setRuntimeEnv({ appPath: root, isPackaged: false, userDataPath: dir, appVersion: 'test' })
    const errors: string[] = []
    setCompilerHost({
      emitOutput: m => { if (m.type === 'error' || m.text.includes('未解析事件绑定')) errors.push(m.text) },
      requestFocusIdeWindow: () => {}, notifyProcessExit: () => {}, openPathExternally: async () => '',
    })
    libraryManager.getList()
    const units = libraryManager.getAllWindowUnits().filter(u => u.isCore && u.className && !u.nonVisual && !u.topLevel)
    expect(units.length).toBeGreaterThanOrEqual(27)
    const controls = units.map((u, i) => {
      const names = u.events.map(e => e.name)
      expect(new Set(names).size, u.name).toBe(names.length)
      expect(names, u.name).toEqual(expect.arrayContaining(['鼠标左键被按下','鼠标左键被放开','被双击','鼠标右键被按下','鼠标右键被放开','鼠标位置被移动','滚轮被滚动']))
      return { id: 'ctrl_' + i, libraryId: 'krnln', type: u.name, typeId: u.englishName, name: u.name + '1',
        left: i % 5 * 90, top: Math.floor(i / 5) * 40, width: 80, height: 28, visible: true, enabled: true, properties: {} }
    })
    writeFileSync(join(dir, 'p.epp'), ['# YiCode Project File','Version=1','ProjectName=CoreEvents','OutputType=WindowsApp','Platform=windows',
      'File=EFW|_启动窗口.efw|1','File=EYC|_启动窗口.eyc|0',''].join('\n'))
    writeFileSync(join(dir, '_启动窗口.efw'), JSON.stringify({ name: '_启动窗口', title: 'CoreEvents', width: 500, height: 320, sourceFile: '_启动窗口.eyc', controls }))
    writeFileSync(join(dir, '_启动窗口.eyc'), ['.版本 2', '.程序集 窗口程序集_启动窗口', '', '.子程序 __启动窗口_创建完毕',
      '.局部变量 p, 进度条', 'p ＝ 进度条1', 'p.位置 ＝ p.位置 ＋ 1', '进度条1.方向 ＝ 1', '进度条1.边框 ＝ 5', '进度条1.显示方式 ＝ 1', '进度条1.鼠标指针 ＝ 14',
      '', '.子程序 __启动窗口_可否被关闭, 逻辑型', '.局部变量 bar, 进度条', 'bar ＝ 进度条1', 'bar.位置 ＝ bar.最小位置 ＋ 88', '返回 (假)',
      '', '.子程序 __启动窗口_窗口可否被关闭, 逻辑型', '返回 (真)',
      '', '.子程序 __启动窗口_空闲, 逻辑型', '.参数 已空闲时间, 整数型', '返回 (假)',
      '', '.子程序 __启动窗口_托盘事件', '.参数 操作类型, 整数型',
      '', '.子程序 __启动窗口_首次激活', '',
      ...controls.flatMap((c, i) => ['', '.子程序 _' + c.name + '_鼠标左键被按下, 逻辑型',
        '.参数 横向位置, 整数型', '.参数 纵向位置, 整数型', '.参数 功能键状态, 整数型',
        '进度条1.位置 ＝ 横向位置 ＋ 纵向位置 ＋ 功能键状态 ＋ ' + i, '返回 (真)', '']),
    ].join('\n'))
    const result = await compileProject({ projectDir: dir, mode: 'compile' })
    expect(errors).toEqual([])
    expect(result.success).toBe(true)
    const main = readFileSync(join(dir, 'temp/main.cpp'), 'utf8')
    for (const code of ['DTN_DATETIMECHANGE','MCN_SELCHANGE','TCN_SELCHANGING','CBN_DROPDOWN','CBN_CLOSEUP','UDN_DELTAPOS','YC_CHECK_CHANGED']) expect(main).toContain(code)
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', join(__dirname,'helpers/core-control-events.ps1'), result.outputFile!,
      String(controls.length), String(1001 + controls.findIndex(c => c.type === '进度条'))], { windowsHide: true, timeout: 30000 })
    const preview = await compileProject({ projectDir: dir, mode: 'run', previewWindow: '_启动窗口' })
    expect(preview.success, errors.join('\n')).toBe(true)
    expect(readFileSync(join(dir, 'temp/main.cpp'), 'utf8')).not.toContain('_进度条1_鼠标左键被按下')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 120000)
