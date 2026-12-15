import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { localizeToolLog, toolLabel } from '../../src/shared/aiLanguage'
import { executeTool, listTools, approvalPrompt } from '../../src/main/openCodeTools'
import { appendEvent, changeForm } from '../../src/renderer/src/workbench/agentDesigner'
import type { LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'

const temp: string[] = []
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'oc-test-'))
  temp.push(dir)
  return { projectDir: dir, model: 'mock', id: '1', prompt: 'test', mode: 'plan' as const }
}
afterEach(() => { for (const dir of temp.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('OpenCode MCP 工具边界', () => {
  it('空工作区只开放查询与建项，不会隐式访问进程工作目录', async () => {
    const req = { ...project(), projectDir: '', mode: 'agent' as const }
    const invoke = vi.fn().mockResolvedValue({ ok: true, data: {} })
    expect(listTools(false).map(t => t.name).sort()).toEqual(['create_project', 'get_project', 'search_library'])
    expect(listTools(true).some(t => t.name === 'create_project')).toBe(false)
    expect(await executeTool(req, 'get_project', {}, invoke)).toEqual({ ok: true, data: [] })
    await expect(executeTool(req, 'read_source', { path: 'a.eyc' }, invoke)).rejects.toThrow('项目')
    for (const name of ['..', '../x', 'C:/x', 'COM1', 'aux', 'abc ']) {
      await expect(executeTool(req, 'create_project', { name, type: 'console' }, invoke)).rejects.toThrow()
    }
    expect(invoke).not.toHaveBeenCalled()
    await executeTool(req, 'create_project', { name: '计算器', type: 'windows-app' }, invoke)
    expect(invoke).toHaveBeenCalledTimes(1)
  })
  it('工具显示中文名，保留原始调用名和输出内容', () => {
    for (const tool of listTools()) expect(toolLabel(tool.name)).toMatch(/[一-龥]/)
    expect(toolLabel('ycide_read_source')).toBe('读取源码')
    expect(toolLabel('third_party')).toBe('third_party')
    expect(localizeToolLog('工具 terminal_send 输出：read_file failed')).toBe('执行终端命令 输出：read_file failed')
  })
  it('只读模式即使收到直接工具调用也拒绝写入、编译和运行', async () => {
    const req = project()
    const invoke = vi.fn()
    const writes = listTools().filter(t => approvalPrompt(t.name))
    expect(writes.map(t => t.name)).toEqual(['create_project', 'edit_source', 'add_control', 'set_property', 'add_event', 'compile', 'run'])
    for (const { name } of writes) await expect(executeTool(req, name, {}, invoke)).rejects.toThrow('不允许')
    expect(invoke).not.toHaveBeenCalled()
  })
  it('项目索引和读取排除工程外链接、私有文件、绝对路径及上级目录', async () => {
    const req = project()
    const outside = project().projectDir
    const invoke = vi.fn()
    writeFileSync(join(outside, '其他.eyc'), 'test')
    symlinkSync(outside, join(req.projectDir, 'link'), 'junction')
    mkdirSync(join(req.projectDir, '源码'))
    writeFileSync(join(req.projectDir, '源码/启动.eyc'), 'hello')
    writeFileSync(join(req.projectDir, '.ycide-ai-chat.json'), 'private')
    expect((await executeTool(req, 'get_project', {}, invoke)).data).toEqual(['源码/启动.eyc'])
    for (const path of ['link/其他.eyc', '../启动.eyc', join(outside, '其他.eyc'), '.ycide-ai-chat.json']) {
      await expect(executeTool(req, 'read_source', { path }, invoke)).rejects.toThrow()
    }
    expect(invoke).not.toHaveBeenCalled()
    await executeTool(req, 'read_source', { path: '源码/启动.eyc' }, invoke)
    expect(invoke).toHaveBeenCalledWith('read_source', { path: join(req.projectDir, '源码/启动.eyc') })
  })
  it('设计器使用已加载的控件身份并验证名称和尺寸', () => {
    const form = { name: '主窗', title: '项目', width: 500, height: 400, controls: [] }
    const unit = { name: '按钮', englishName: 'Button', libraryName: 'krnln' } as LibWindowUnit
    const args = { type: '按钮', name: '加法', left: '10', top: '20', width: '90', height: '24', text: '加' }
    const next = changeForm(form, 'add_control', args, [unit])
    expect(next.controls[0]).toMatchObject({ name: '加法', typeId: 'Button', libraryId: 'krnln', width: 90 })
    expect(() => changeForm(next, 'add_control', args, [unit])).toThrow('已存在')
    expect(() => changeForm(next, 'set_property', { target: '加法', property: '高度', value: '-2' }, [])).toThrow()
    const edited = changeForm(next, 'set_property', { target: '加法', property: '标题', value: '加法' }, [])
    expect(edited.controls[0].text).toBe('加法')
    expect(next.controls[0].text).toBe('加')
    const event = { target: '加法', event: '被单击', body: '返回 ()' }
    const code = appendEvent('.程序集 计算', event)
    expect(code).toContain('.子程序 _加法_被单击')
    expect(() => appendEvent(code, event)).toThrow('存在')
  })
})
