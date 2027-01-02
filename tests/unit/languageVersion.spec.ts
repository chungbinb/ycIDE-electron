import { describe, expect, it, vi } from 'vitest'
import { colorize } from '@/components/Editor/editorCoreUtils'
import { canEditAsTable, parseSourceVersion } from '../../src/shared/languageVersion'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { matchEditorFiles, snapshotProjectSources } from '../../src/main/compilers/sourceSnapshot'
import { buildBlocks } from '@/components/Editor/eycBlocks'
import { eycToInternalFormat, eycToYiFormat, sanitizePastedTextForCurrent } from '@/components/Editor/eycFormat'
import { buildEditorDiagnosticsProblems } from '@/components/Editor/editorDiagnosticsShared'
import { v3Info } from '@/components/v3Library'
import { v3Commands } from '../../src/shared/languageV3'
import { requestVersionChange, requestFeatureUpgrade } from '@/components/Editor/languageUpgrade'
import { collectProjectCallables } from '@/languages/eyc/projectCallables'

const entry = '.子程序 _启动子程序'
const file = '启动.eyc'
const project = { projectDir: '.', files: [{ fileName: file }] }
function diagnose(text: string) {
  return buildEditorDiagnosticsProblems({ text, hasCommandCatalog: false, validCommandNames: [], allKnownVarNames: [], reservedNames: [] })
}

describe('逐文件语言版本', () => {
  it.each(['[x64]', '[x86]', '[ X64 ]'])('仅将置入代码开头的 %s 识别为架构标记', tag => {
    const source = '置入代码 （{ ' + tag + ' 144}）'
    const spans = colorize(source)
    expect(spans.map(s => s.text).join('')).toBe(source)
    expect(spans).toContainEqual({ text: tag, cls: 'conscolor' })
    expect(colorize('调试输出 (列表' + tag + ')')).toContainEqual({ text: tag.slice(1,-1).trim(), cls: '' })
  })
  it.each(['', '\uFEFF'])('V01 保留 BOM、注释和前置空行之后的行号 %j', bom => {
    const text = bom + "\r\n ' 注释\r\n  .版本\t2 ' 说明\r\n.子程序 测试, , 公开\r\n未知 ()"
    expect(parseSourceVersion(text)).toMatchObject({ version: 2, declaration: { line: 3, column: 3 }, diagnostics: [] })
    expect(buildBlocks(text).find(block => block.tableType === 'sub')?.lineIndex).toBe(3)
    expect(collectProjectCallables([{ filePath: file, text }]).subprograms[0].line).toBe(4)
    expect(() => lowerSources([[file, text]], false)).toThrow('启动.eyc:5：未知子程序')
  })

  it('V02 旧源码、字符串、注释、备注和长文本不触发升级', () => {
    const text = "' .版本 3\n.程序集 启动, , , .版本 3\n" + entry + '\n调试输出 (“.版本 3”)\n'
    expect(parseSourceVersion(text)).toEqual({ version: 2, diagnostics: [] })
    expect(eycToYiFormat(eycToInternalFormat(text))).toBe(text)
    expect(parseSourceVersion('.长文本常量 文, "正文\n.版本 3\n结束"').diagnostics).toEqual([])
    expect(sanitizePastedTextForCurrent('.版本 3\n.子程序 新建', '')).toBe('.子程序 新建')
    expect(parseSourceVersion('')).toEqual({ version: 2, diagnostics: [] })
  })

  it.each([
    ['.版本 2\n.版本 2', 'version.duplicate', 2, 1],
    ['.版本 2\r\n  .版本 3', 'version.conflict', 2, 3],
    [entry + '\r.版本 2', 'version.position', 2, 1],
    ['\uFEFF .版本 42', 'version.unknown', 1, 2],
    ['\n.版本', 'version.syntax', 2, 1],
    ['.版本2', 'version.syntax', 1, 1],
    ['.版本 2.0', 'version.syntax', 1, 1],
    ['.版本 2 备注', 'version.syntax', 1, 1],
  ] as const)('V03 各入口一致拒绝 %s', (text, code, line, column) => {
    const problem = parseSourceVersion(text).diagnostics[0]
    expect(problem).toMatchObject({ code, line, column })
    if (code === 'version.conflict') expect(problem.related).toEqual({ line: 1, column: 1 })
    expect(diagnose(text)).toEqual([{ line, column, message: problem.message, severity: 'error' }])
    const error = file + ':' + line + ':' + column + '：' + problem.message
    expect(() => lowerSources([[file, text]])).toThrow(error)
    expect(() => snapshotProjectSources(project, new Map([[file, text]]))).toThrow(error)
    expect(eycToYiFormat(eycToInternalFormat(text))).toBe(text)
  })

  it('V04 版本 3 支持表格和编译', () => {
    const text = '\uFEFF.版本 3\r\n' + entry + '\r\n.返回 ()\r\n'
    expect(parseSourceVersion(text)).toMatchObject({version:3,diagnostics:[]})
    expect(canEditAsTable(text)).toBe(true)
    expect(buildBlocks(text).some(b=>b.tableType==='sub')).toBe(true)
    expect(() => lowerSources([[file, text]])).not.toThrow()
  })

  it('V05 文件切换、未保存快照和撤销互不影响', () => {
    const original = '.版本 2\n' + entry
    const modified = original.replace('2', '3')
    for (const text of [original, modified, entry, '', original]) {
      expect(diagnose(text).length).toBe(0)
      expect(canEditAsTable(text)).toBe(true)
    }
    const files = [{ fileName: file }, { fileName: '库\\' + file }]
    const buffers = matchEditorFiles({ ...project, files }, new Map([[file, ''], ['库/' + file, modified]]))
    expect(buffers.get(file)).toBe('')
    expect(buffers.get('库\\' + file)).toBe(modified)
    expect(snapshotProjectSources({ ...project, files }, buffers).size).toBe(2)
  })

  it.each(['\uFEFF.版本\t2  \r\n', '\uFEFF', ''])('V06 测试特性仅在确认后提交一次可撤销编辑 %j', header => {
    const original = header + "' 注释\r\n\r\n" + entry
    const other = '.版本 2\n.程序集 其他'
    const files = [original, other]
    const history: string[] = []
    const commit = vi.fn((before: string, after: string) => {
      history.push(before)
      files[0] = after
    })
    requestFeatureUpgrade(files[0], 3, () => false, commit)
    expect(commit).not.toHaveBeenCalled()
    requestFeatureUpgrade(files[0], 3, () => true, commit)
    expect(commit).toHaveBeenCalledOnce()
    expect(files[0]).toBe(header.includes('2') ? original.replace('2', '3') : header + '.版本 3\r\n' + original.slice(header.length))
    expect(files[1]).toBe(other)
    files[0] = history.pop()!
    expect(files[0]).toBe(original)
  })
})

describe('语言版本菜单与内置命令', () => {
  it('版本切换只修改声明，保留 BOM、备注与换行，取消后不写入', () => {
    const original = "\uFEFF.版本 2 ' 备注\r\n.程序集 启动"
    const upgraded = original.replace('版本 2', '版本 3')
    const edit = vi.fn()
    requestVersionChange(original, 3, () => true, edit)
    expect(edit).toHaveBeenCalledWith(original, upgraded)
    requestVersionChange(upgraded, 2, () => false, edit)
    expect(edit).toHaveBeenCalledTimes(1)
    requestVersionChange(upgraded, 2, () => true, edit)
    expect(edit).toHaveBeenLastCalledWith(upgraded, original)
  })

  it('内置命令与语言清单一致，提供版本说明和参数', () => {
    expect(v3Info.commands.map(c => c.name).sort()).toEqual([...v3Commands].sort())
    expect(v3Info.commands.every(c => c.description.includes('.版本 3'))).toBe(true)
    expect(v3Info.commands.find(c => c.name === '取成员偏移')?.params).toHaveLength(2)
  })

  it('旧版提示切换入口，升级后识别命令', () => {
    const check = (version: number) => buildEditorDiagnosticsProblems({
      text: '.版本 ' + version + '\n.程序集 启动\n' + entry + '\n取高精度时间戳 ()',
      hasCommandCatalog: true, validCommandNames: [], allKnownVarNames: [], reservedNames: []
    })
    expect(check(2).some(p => p.message.includes('右键源码标签'))).toBe(true)
    expect(check(3)).toEqual([])
  })
})
