export type DebugViewRequest = {
  frame: number
  slot?: number
  offset?: number
  index?: number
  kind?: string
  value?: string
}
export const debugCommands = ['continue', 'stepInto', 'stepOver', 'stepOut'] as const
export type DebugCommand = typeof debugCommands[number]
