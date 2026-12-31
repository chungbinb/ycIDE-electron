// Must match lib/krnln/include/yc_memory.hpp. The last two words preserve
// the bridge's original payload-relative offsets on PE32 and PE32+.
export const blockAbi = {
  magic: 0x424d4359,
  version: 1,
  headerSize: 32,
  managed: 1,
  manual: 2,
  literal: 3,
} as const

export const managedDescriptor = blockAbi.version | (blockAbi.managed << 16)

export function writeLiteralHeader(buffer: Buffer, payload: number, length: number) {
  const base = payload - blockAbi.headerSize
  buffer.writeUInt32LE(blockAbi.magic, base)
  buffer.writeUInt32LE(blockAbi.version | (blockAbi.literal << 16), base + 4)
  buffer.writeUInt32LE(length, base + 8)
  buffer.writeInt32LE(-1, payload - 8)
  buffer.writeUInt32LE(length, payload - 4)
}
