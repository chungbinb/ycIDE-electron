import { describe, it, expect } from 'vitest'
import { parseMethodBodyText } from '../../src/main/eproject/methodCode'

describe('原生工程未验证语句', () => {
  it.each([0, 0x20, 0x40, 0x60])('标志 %i 区分被屏蔽文本与活动代码', flag => {
    const empty = new Uint8Array()
    const expressionData = Uint8Array.from([
      0x6a, 0,0,0,0, 255,255, flag,0,
      5,0,0,0, 65,13,10,66,0, 0,0,0,0, 0x36,0x37,
    ])
    const lines = parseMethodBodyText({
      expressionData, lineOffset:empty, blockOffset:empty, methodReference:empty,
      variableReference:empty, constantReference:empty,
    }, String)
    expect(lines.join('\n')).toBe(flag === 0x40 ? 'A\r\nB' : "' A\n' B")
  })
})
