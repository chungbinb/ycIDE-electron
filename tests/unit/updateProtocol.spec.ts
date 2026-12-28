import { expect, test } from 'vitest'
import { channelOf, decodeRelease, newer } from '../../src/main/updateProtocol'

test('通道隔离、版本顺序和无效签名', () => {
  expect(newer('1.0.0-beta.10','1.0.0-beta.9')).toBe(true)
  expect(newer('1.0.0-beta.10','1.0.0')).toBe(false)
  expect(newer('1.0.0','1.0.1')).toBe(false)
  expect(newer('1.0.0','1.0.0')).toBe(false)
  expect(channelOf('0.1.0')).toBe('internal')
  expect(channelOf('0.0.5-beta.74')).toBe('beta')
  expect(newer('0.1.1','0.1.0')).toBe(true)
  expect(newer('0.1.10','0.1.9')).toBe(true)
  expect(newer('0.1.0','0.1.1')).toBe(false)
  expect(() => decodeRelease(Buffer.from('{"payload":"e30=","signature":"AAAA"}'),'stable')).toThrow(/签名/)
})
