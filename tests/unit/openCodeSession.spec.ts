import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { registerOpenCode } from '../../src/main/openCodeIpc'
import { OpenCodeSession } from '../../src/main/openCode'
import type { OpenCodeRequest, OpenCodeResult } from '../../src/shared/openCode'

const ipc = vi.hoisted(() => ({ handle: vi.fn(), on: vi.fn() }))
vi.mock('electron', () => ({ app: { on: vi.fn(), getAppPath: () => '.' }, ipcMain: ipc }))
vi.mock('node:fs', async importOriginal => ({ ...await importOriginal<typeof import('node:fs')>(), existsSync: () => true }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function fixture() {
  registerOpenCode(() => ({ model: 'test', endpoint: 'http://localhost', key: 'mock' }), () => true)
  const sender = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false })
  const handle = ipc.handle.mock.calls.find(([name]) => name === 'ai:openCode')![1]
  const stop = () => ipc.on.mock.calls.find(([name]) => name === 'ai:openCodeStop')![1]({ sender })
  const run = (mode: OpenCodeRequest['mode'], prompt: string, projectDir = 'project'): Promise<OpenCodeResult> =>
    handle({ sender }, { id: '1', model: 'test', projectDir, mode, prompt })
  // 仅模拟 ACP 进程边界，保留真实的 IPC、模式选择、上下文和重连流程。
  type Transport = {
    proc?: { kill(): void }
    cleanup(): void
    start(): Promise<void>
    rpc(method: string, params: { prompt?: Array<{ text: string }> }): Promise<object>
  }
  const transport = OpenCodeSession.prototype as unknown as Transport
  const start = vi.spyOn(transport, 'start').mockImplementation(async function (this: Transport) {
    this.proc = { kill: () => this.cleanup() }
  })
  const prompts: string[] = []
  const rpc = vi.spyOn(transport, 'rpc').mockImplementation(async function (this: OpenCodeSession, method, params) {
    if (method === 'session/prompt') {
      prompts.push(params.prompt![0].text)
      const active = (this as unknown as { active: { answer: string } }).active
      active.answer = 'A.数字键盘 B.保留原样'
      return { stopReason: 'end_turn' }
    }
    return {}
  })
  return { run, stop, start, prompts, rpc }
}

it('同模式连续运行不重复切换，模式切换超时重连一次并携带前文', async () => {
  const { run, stop, start, prompts, rpc } = fixture()
  try {
    expect((await run('plan', '设计计算器')).ok).toBe(true)
    expect((await run('plan', '给出方案')).ok).toBe(true)
    expect(rpc.mock.calls.filter(([method]) => method === 'session/set_mode')).toHaveLength(1)
    rpc.mockRejectedValueOnce(new Error('OpenCode 请求超时：session/set_mode'))
    expect((await run('agent', '选A')).ok).toBe(true)
    expect(start).toHaveBeenCalledTimes(2)
    expect(prompts).toHaveLength(3)
    expect(prompts[2]).toContain('A.数字键盘')
    expect(prompts[2]).toContain('选A')
    expect((await run('agent', '新任务', 'other')).ok).toBe(true)
    expect(prompts[3]).not.toContain('数字键盘')
  } finally { stop() }
})

it('提交后失败不重发，停止任务也不重建会话', async () => {
  const { run, stop, start, rpc } = fixture()
  try {
    await run('agent', '第一个任务')
    rpc.mockRejectedValueOnce(new Error('OpenCode 请求超时：session/prompt'))
    expect(await run('agent', '第二个任务')).toMatchObject({ ok: false, error: expect.stringContaining('session/prompt') })
    expect(start).toHaveBeenCalledTimes(1)
    rpc.mockImplementationOnce(async () => { stop(); throw new Error('已停止') })
    expect((await run('plan', '中途停止')).ok).toBe(false)
    expect(start).toHaveBeenCalledTimes(2)
  } finally { stop() }
})
