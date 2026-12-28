export type AIBuiltinModel = 'deepseek' | 'deepseek-flash' | 'glm'
export type AISupportedModel = string
export type AIPermission = 'ask' | 'full'

export interface AICustomModelConfig {
  id: string
  label: string
  endpoint: string
  modelName: string
  apiKey: string
}

/** 一个可请求的模型：插件贡献的模型与用户自定义模型都转成这个形状交给主进程 */
export interface AIModelEndpoint {
  id: string
  endpoint: string
  modelName: string
  /** 设置里没有 Key 时读取的环境变量 */
  envKey?: string
  /** 仅在主进程给社区模型绑定，不接受来自插件或配置文件的请求函数 */
  request?: typeof fetch
  session?: symbol
}

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  images?: string[]
  name?: string
  tool_call_id?: string
  tool_calls?: AIChatToolCall[]
  /** 仅供同一轮 Agent 工具调用回传，不写入聊天历史。 */
  reasoning_content?: string
}

export interface AIChatToolFunction {
  name: string
  description?: string
  parameters?: unknown
}

export interface AIChatTool {
  type: 'function'
  function: AIChatToolFunction
}

export interface AIChatToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

export interface AIChatRequest {
  model: AISupportedModel
  messages: AIChatMessage[]
}

export interface AIChatWithToolsRequest {
  model: AISupportedModel
  messages: AIChatMessage[]
  tools: AIChatTool[]
  tool_choice?: 'auto' | 'none'
}

export interface AIChatResult {
  ok: boolean
  message: string
  error?: string
}

export interface AIChatWithToolsResult extends AIChatResult {
  toolCalls?: AIChatToolCall[]
  reasoningContent?: string
}

export interface AIEditRequest {
  model: AISupportedModel
  instruction: string
  images?: string[]
  filePath: string
  fileContent: string
  problems?: { line: number; column: number; message: string; severity: string; file?: string }[]
  ideContext?: string
}

export interface AIEditResult {
  ok: boolean
  filePath: string
  summary: string
  diff: string
  originalContent: string
  proposedContent: string
  error?: string
}
