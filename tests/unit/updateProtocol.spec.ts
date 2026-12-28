import { expect, test } from 'vitest'
import { decodeRelease, newer } from '../../src/main/updateProtocol'

test('通道隔离、版本顺序和无效签名', () => {
  expect(newer('1.0.0-beta.10','1.0.0-beta.9')).toBe(true)
  expect(newer('1.0.0-beta.10','1.0.0')).toBe(false)
  expect(newer('1.0.0','1.0.1')).toBe(false)
  expect(newer('1.0.0','1.0.0')).toBe(false)
  expect(() => decodeRelease(Buffer.from('{"payload":"e30=","signature":"AAAA"}'),'stable')).toThrow(/签名/)
})
