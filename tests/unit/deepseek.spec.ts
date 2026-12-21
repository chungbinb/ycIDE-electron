import { afterEach, expect, it, vi } from 'vitest'
import { runAIChatStream, runAIChatWithTools } from '../../src/main/ai-assistant'
import { resolveIDESettings } from '../../src/shared/settings'
import manifest from '../../plugins/ycide.ai-deepseek/plugin.json'

const provider = manifest.contributes.aiProviders[0]
const models = provider.models.map(m => ({ id: m.id, endpoint: provider.endpoint, modelName: m.model }))
const messages = [{ role: 'user' as const, content: '测试' }]
afterEach(() => { vi.unstubAllGlobals() })

it('旧模型迁移保留密钥及自定义模型，默认使用 V4.1 Flash', () => {
  expect(provider.models.find(m => m.id === resolveIDESettings().aiModel)).toMatchObject({
    label: 'DeepSeek V4.1 Flash 1214', model: 'deepseek-flash',
  })
  expect(resolveIDESettings().aiModel).toBe('deepseek-flash')
  expect(resolveIDESettings({ aiModel: ' ' }).aiModel).toBe('deepseek-flash')
  expect(resolveIDESettings({ aiModel: 'deepseek' }).aiModel).toBe('deepseek')
  for (const aiModel of ['deepseek-v3.2', 'deepseek-v4-flash']) {
    expect(resolveIDESettings({ aiModel, aiDeepseekApiKey: 'test' })).toMatchObject({
      aiModel: 'deepseek-flash', aiDeepseekApiKey: 'test',
    })
  }
  const custom = { id: 'deepseek-v3.2', label: 'custom', endpoint: 'https://example.org', modelName: 'local', apiKey: '' }
  expect(resolveIDESettings({ aiModel: custom.id, aiCustomModels: [custom] }).aiModel).toBe(custom.id)
})

it.each([['deepseek', 'deepseek-v4-pro'], ['deepseek-v4-flash', 'deepseek-flash']])('流式调用 %s 使用官方模型名', async (aiModel, expected) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(
    'data: {"choices":[{"delta":{"content":"完成"}}]}\n\ndata: [DONE]\n\n',
  ))
  vi.stubGlobal('fetch', fetch)
  const result = await runAIChatStream({ model: resolveIDESettings({ aiModel }).aiModel, messages }, vi.fn(), 'test', models)
  expect(result.message).toBe('完成')
  expect(fetch.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions')
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({ model: expected, stream: true })
})

it('工具调用回传原始上下文，正文不混入推理字段', async () => {
  const tool = { type: 'function' as const, function: { name: 'test' } }
  const calls = [{ ...tool, id: 'a', function: { name: 'test', arguments: '{}' } }]
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({
    choices: [{ message: { content: null, reasoning_content: 'opaque', tool_calls: calls } }],
  })).mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '完成' } }] }))
  vi.stubGlobal('fetch', fetch)
  const request = { model: 'deepseek-flash', messages, tools: [tool] }
  const first = await runAIChatWithTools(request, 'test', models)
  expect(first.message).toBe('')
  const next = await runAIChatWithTools({ ...request, messages: [
    ...messages, { role: 'assistant', content: first.message, tool_calls: first.toolCalls, reasoning_content: first.reasoningContent },
    { role: 'tool', tool_call_id: 'a', content: 'ok' },
  ] }, 'test', models)
  expect(JSON.parse(fetch.mock.calls[1][1].body).messages[1]).toMatchObject({ reasoning_content: 'opaque', tool_calls: calls })
  expect(next.message).toBe('完成')
})
