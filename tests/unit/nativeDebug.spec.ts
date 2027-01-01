import { debugProperties } from '../../src/main/compilers/native/debugProperties'
import type { Library } from '../../src/main/compilers/native/bridge'
import { addSnapshotValue, evaluateWatch, type SnapshotValue } from '../../src/shared/debugExpression'
import { readDebugMember, inspectDebugExecutable, pauseDebugExecutable } from '../../src/main/compiler'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { setCompilerHost, compileProject, runExecutable, continueDebugExecutable, stopExecutable } from '../../src/main/compiler'
import { existsSync } from 'node:fs'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

it.skipIf(process.platform !== 'win32').each(['x86', 'x64', ...(existsSync('compiler/zig/zig.exe') ? ['zig'] : [])])('%s 断点、进入、跳出、逐过程和继续', async arch => {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-debug-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir, '启动.eyc'), `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 数, 整数型
.局部变量 文, 文本型
.局部变量 实, 双精度小数型
文 ＝ “调试|100%” ＋ #换行符 ＋ “第二行”
实 ＝ 1.25
数 ＝ 5
数 ＝ 加一 (数)
数 ＝ 加一 (数)
数 ＝ 数 ＋ 1
返回 (数 － 8)
.子程序 加一, 整数型
.参数 值, 整数型
值 ＝ 值 ＋ 1
返回 (值)`)
    const options = { projectDir, arch, breakpoints: { '启动.eyc': [10, 13] } }
    setRuntimeEnv({ appPath: process.cwd(), isPackaged: false, userDataPath: projectDir, appVersion: 'test' })
    let log = ''
    const commands = ['stepInto', 'stepOut', 'stepOver', 'continue', 'continue'] as const
    let count = 0
    let exit!: (code: number | null) => void
    const exited = new Promise<number | null>(resolve => { exit = resolve })
    setCompilerHost({
      emitOutput: m => {
        log += m.text + '\n'
        if (m.text === '__YCDBG_BREAK_END__' && count < commands.length) continueDebugExecutable(commands[count++])
      },
      notifyProcessExit: code => exit(code),
      requestFocusIdeWindow: () => {}, openPathExternally: async () => '',
    })
    const native = arch !== 'zig'
    const result = native ? buildNativeProject({ ...options, mode: 'run' })
      : await compileProject({ ...options, arch: 'x64', debug: true, mode: 'run' })
    expect(result.success, log.slice(-1500)).toBe(true)
    log = ''
    expect(runExecutable(result.outputFile, native ? projectDir : undefined, native)).toBe(true)
    const timer = setTimeout(() => { stopExecutable(); exit(null) }, 8000)
    const status = await exited
    clearTimeout(timer)
    expect(status, log).toBe(0)
    expect([...log.matchAll(/__YCDBG_BREAK_BEGIN__\|启动.eyc\|(\d+)/g)].map(m => +m[1]), log).toEqual([10, 16, 11, 12, 13])
    expect(log).toContain('__YCDBG_VAR__|值|整数型|5')
    expect(log).toContain('__YCDBG_VAR__|数|整数型|8')
    expect(log).toContain('__YCDBG_VAR__|文|文本型|调试|100%')
    if (!native) return
    expect(log).toContain('__YCDBG_FRAME__|加一|启动.eyc|16\n__YCDBG_FRAME__|_启动子程序|启动.eyc|10')
    expect(log).not.toContain('\n第二行')
    expect(log).toContain('__YCDBG_VAR__|实|双精度小数型|1.25')
    const release = buildNativeProject({ ...options, mode: 'compile' })
    expect(release.error).toBeUndefined()
    expect(readFileSync(release.outputFile).includes('__YCDBG_')).toBe(false)
  } finally {
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}, 120000)

it.skipIf(process.platform !== 'win32').each(['x86', 'x64'])('%s 无断点暂停、数组、记录和条件命中', async arch => {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-debug-'))
  try {
    setRuntimeEnv({ appPath: process.cwd(), isPackaged: false, userDataPath: projectDir, appVersion: 'test' })
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\nFile=EDT|类型.edt|0\n')
    writeFileSync(join(projectDir, '类型.edt'), '.版本 2\n.数据类型 坐标, 公开\n.成员 横, 整数型\n.成员 纵, 整数型')
    const source = `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 表, 整数型, , "0"
.局部变量 点, 坐标
.局部变量 次, 整数型
.局部变量 定, 整数型, , "2"
重定义数组 (表, 假, 3)
表 [2] ＝ 7
定 [1] ＝ 8
点.横 ＝ 9
.判断循环首 (次 < 4)
次 ＝ 次 ＋ 1
.判断循环尾 ()
返回 (0)`
    for (const manual of [false, true]) {
      // 快速 x64 主机可能在 120 ms 的暂停请求到达前完成一亿次循环。
      writeFileSync(join(projectDir, '启动.eyc'), manual ? source.replace('次 < 4', '次 < 400000000') : source)
      let values: SnapshotValue[] = []
      const hits: number[] = []
      let finish!: (status: number | null) => void
      const ended = new Promise<number | null>(resolve => { finish = resolve })
      setCompilerHost({
        requestFocusIdeWindow: () => {}, openPathExternally: async () => '', notifyProcessExit: finish,
        emitOutput: ({ text }) => {
          if (text.startsWith('__YCDBG_BREAK_BEGIN__')) values = []
          if (text.startsWith('__YCDBG_VAR__')) addSnapshotValue(values, text)
          if (text === '__YCDBG_BREAK_END__') {
            if (manual || evaluateWatch('次 ＝ 2 且 表[2] + 点.横 = 16', values)) hits.push(Number(values.find(v => v.name === '次')?.value))
            if (manual) { stopExecutable(); finish(0) }
            else continueDebugExecutable()
          }
        },
      })
      const result = buildNativeProject({ projectDir, arch, mode: 'run', debug: true, breakpoints: manual ? {} : { '启动.eyc': [13] } })
      expect(result.error).toBeUndefined()
      expect(runExecutable(result.outputFile, projectDir, true)).toBe(true)
      const timer = setTimeout(() => { stopExecutable(); finish(null) }, 7000)
      if (manual) setTimeout(() => pauseDebugExecutable(), 120)
      const status = await ended
      clearTimeout(timer)
      expect(status, JSON.stringify(values)).toBe(0)
      expect(hits).toHaveLength(1)
      expect(manual ? hits[0] > 0 : hits[0] === 2).toBe(true)
      expect(evaluateWatch('定[1] + 表[2] + 点.横', values)).toBe(24)
    }
  } finally {
    stopExecutable()
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}, 30000)

it.skipIf(process.platform !== 'win32').each(['x86','x64'])('%s 栈帧查询、末页、写回及恢复执行', async arch => {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-live-'))
  try {
    setRuntimeEnv({ appPath: process.cwd(), isPackaged: false, userDataPath: projectDir, appVersion: 'test' })
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir, '启动.eyc'), `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 表, 整数型, , "0"
.局部变量 名, 文本型
.局部变量 原名, 文本型
.局部变量 数, 整数型
.局部变量 实, 双精度小数型
.局部变量 长值, 长整数型
.局部变量 标记, 逻辑型
.局部变量 数据, 字节集
.局部变量 名单, 文本型, , "0"
.局部变量 甲, 字体
.局部变量 乙, 字体
.局部变量 固定, 整数型, , "3"
.局部变量 矩阵, 整数型, , "3,30"
.局部变量 立体, 整数型, , "2,3,4"
.局部变量 动态, 整数型, , "0"
.局部变量 对话框, 通用对话框
重定义数组 (动态, 假, 2, 3, 4)
对话框.类型 ＝ 1
重定义数组 (名单, 假, 3)
名单 [2] ＝ “保留”
名单 [3] ＝ “移除”
甲.字体大小 ＝ 11
乙.字体大小 ＝ 22
数据 ＝ {1, 2}
重定义数组 (表, 假, 130)
表 [130] ＝ 9
名 ＝ “旧值”
原名 ＝ 名
数 ＝ 5
实 ＝ 1.5
数 ＝ 数 ＋ 子调用 ()
.如果真 (取数组成员数 (名单) ≠ 132 或 名单 [2] ≠ “保留” 或 名单 [3] ≠ “” 或 名单 [132] ≠ “末项”)
返回 (2)
.如果真结束
.如果真 (取字节集长度 (数据) ≠ 65537 或 数据 [65537] ≠ 128 或 矩阵[3][30] ≠ 91 或 立体[2][3][4] ≠ 92 或 动态[2][3][4] ≠ 93 或 对话框.类型 ≠ 2)
返回 (3)
.如果真结束
.如果真 (甲.字体大小 ≠ 33 或 乙.字体大小 ≠ 33)
返回 (4)
.如果真结束
.如果真 (表 [130] ≠ 77 或 名 ≠ “修改后” 或 原名 ≠ “旧值” 或 实 ≠ 2.5 或 长值 ≠ 123 或 标记 ≠ 真)
返回 (1)
.如果真结束
返回 (数 － 8)
.子程序 子调用, 整数型
.局部变量 临时, 整数型
临时 ＝ 1
返回 (临时)`)
    const result = buildNativeProject({ projectDir, arch, mode: 'run', debug: true, breakpoints: { '启动.eyc': [readFileSync(join(projectDir,'启动.eyc'),'utf8').split('\n').indexOf('返回 (临时)') + 1] } })
    expect(result.error).toBeUndefined()
    const lines: string[] = []
    let finish!: (status: number | null) => void
    const ended = new Promise<number | null>(resolve => { finish = resolve })
    let wake: (() => void) | undefined
    setCompilerHost({ requestFocusIdeWindow: () => {}, openPathExternally: async () => '', notifyProcessExit: finish,
      emitOutput: ({text}) => {
        lines.push(text)
        if (text === '__YCDBG_BREAK_END__' || text.startsWith('__YCDBG_VIEW_END__')) wake?.()
      } })
    const wait = async (send: () => boolean) => {
      lines.length = 0
      const ready = new Promise<void>(resolve => { wake = resolve })
      expect(send()).toBe(true)
      let timer!: ReturnType<typeof setTimeout>
      try { await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(lines.join('\n'))), 3000) })]) }
      finally { clearTimeout(timer) }
      return lines.join('\n')
    }
    expect(await wait(() => runExecutable(result.outputFile, projectDir, true))).toContain('临时|整数型|1')
    expect(inspectDebugExecutable({ frame: 0, slot: 0, kind: 'i', value: '2147483648' })).toBe(false)
    const view = (frame: number, slot = -1, kind = '-', value = '', offset = 0, index = 0) =>
      wait(() => inspectDebugExecutable({ frame, slot, kind, value, offset, index }))
    expect(await view(0,0,'i','3')).toContain('临时|整数型|3')
    const parent = await view(1)
    expect(parent).toContain('数|整数型|5')
    expect(parent.match(/表\[\]/g)).toHaveLength(64)
    expect((await view(1,0,'-','',64)).match(/表\[\]/g)).toHaveLength(64)
    const last = await view(1,0,'-','',128)
    expect(last.match(/表\[\]/g)).toHaveLength(2)
    expect(last).toContain('表[]|整数型|9')
    expect(await view(1,0,'i','77',128,130)).toContain('表[]|整数型|77')
    expect(await view(1,1,'t','修改后')).toContain('名|文本型|修改后')
    expect(await view(1,4,'d','2.5')).toContain('实|双精度小数型|2.5')
    expect(await view(1,5,'l','123')).toContain('长值|长整数型|123')
    expect(await view(1,6,'b','真')).toContain('标记|逻辑型|真')
    const slot = (name: string) => {
      const rows = parent.split('\n')
      const at = rows.findIndex(row => row.startsWith('__YCDBG_VAR__|' + name + '|'))
      expect(at, name + parent.slice(-750)).toBeGreaterThan(0)
      return Number(rows[at-1].split('|')[1])
    }
    expect(await readDebugMember(1,0,130)).toBe('77')
    expect(await readDebugMember(1,0,131)).toBeNull()
    expect(await view(1,slot('数据'),'x','{0, 255, 128}')).toContain('数据|字节集|00 FF 80')
    expect(await view(1,slot('固定'),'r','4')).toContain('__YCDBG_VIEW_END__|0')
    const dialog = slot('对话框.类型')
    expect(parent).toContain('对话框.类型|整数型|未读取')
    expect(await view(1,dialog,'p')).toContain('对话框.类型|整数型|1')
    expect(await view(1,dialog,'i','2')).toContain('对话框.类型|整数型|2')
    for (const [name,cols,depth,index,value] of [['矩阵',30,0,90,91],['立体',3,4,24,92],['动态',3,4,24,93]] as const) {
      const id = slot(name)
      expect(parent.includes('__YCDBG_SLOT__|' + id + '|0|i|0|' + cols + '|' + depth)).toBe(true)
      await view(1,id,'i',String(value),index>64?64:0,index)
      expect(await readDebugMember(1,id,index)).toBe(String(value))
    }
    const list = slot('名单')
    expect(await readDebugMember(1,list,2)).toBe('保留')
    expect(await view(1,list,'r','2')).toContain('名单|文本型数组|2')
    expect(await view(1,list,'r','132')).toContain('名单|文本型数组|132')
    expect(await readDebugMember(1,list,3)).toBe('')
    expect(await view(1,list,'t','末项',128,132)).toContain('名单[]|文本型|末项')
    expect(await view(1,slot('甲'),'o',String(slot('乙')))).toContain('甲.字体大小|整数型|22')
    expect(await view(1,slot('甲.字体大小'),'i','33')).toContain('乙.字体大小|整数型|33')
    const big = await view(1,slot('数据'),'x','AB'.repeat(65536)+'80')
    expect(big.includes('数据|字节集|'+'AB '.repeat(65536)+'80')).toBe(true)
    expect(await view(0)).toContain('临时|整数型|3')
    expect(continueDebugExecutable()).toBe(true)
    expect(await ended).toBe(0)
  } finally {
    stopExecutable()
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}, 20000)

it('covers every declared support library property and its access flags', () => {
  const catalog: Record<string, Library> = JSON.parse(readFileSync('resources/native/catalog.json','utf8'))
  let count = 0
  for (const lib of Object.values(catalog)) {
    for (const owner of new Set(lib.properties?.map(p => p.owner))) {
      const slots = debugProperties('实例', owner, lib)
      const fields = lib.properties!.filter(p => p.owner === owner)
      expect(slots.length).toBe(fields.length)
      fields.forEach((p,i) => {
        expect(slots[i].tag).toContain(':'+ (p.read || 0) + ':' + (p.write || 0) + ':0:' + lib.dll + '|实例.' + p.name + '|' + p.type)
        count++
      })
    }
  }
  expect(count).toBeGreaterThanOrEqual(980)
})
