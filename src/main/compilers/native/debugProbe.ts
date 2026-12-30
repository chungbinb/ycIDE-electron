import type { DebugProbe } from './ir'

interface DebugEmitter {
  wide: boolean
  emit(...bytes: number[]): void
  jump(label: symbol, condition?: number): void
  mark(label: symbol): void
  position(text: string): void
  pause(target: symbol): void
  frames(): void
  loadLimit(): void
  saveLimit(): void
  print(format: string): void
  readCommand(): void
}

// Both backends keep a fixed stack pointer between statements. Deeper calls
// have lower SP. Zero disables stepping, one admits every frame.
export function emitDebugProbe(point: DebugProbe, a: DebugEmitter): void {
  const done = Symbol(), save = Symbol(), over = Symbol(), out = Symbol()
  const ptr = a.wide ? [0x48] : []
  const stop = Symbol()
  a.position('__YCDBG_FRAME__|' + point.name + '|' + point.file + '|' + point.line + '\n')
  if (!point.stop) {
    a.pause(stop)
    a.loadLimit()
    a.emit(...ptr, 0x85, 0xc0) // test ax, ax
    a.jump(done, 0x84)
    a.emit(...ptr, 0x39, 0xc4) // cmp sp, ax
    a.jump(done, 0x82)
  }
  a.mark(stop)
  const escape = (s: string) => s.replace(/%/g, '%%')
  a.print('\n__YCDBG_BREAK_BEGIN__|' + escape(point.file) + '|' + point.line + '\n')
  a.frames()
  a.readCommand()
  a.emit(0x83, 0xf8, 2)
  a.jump(over, 0x84)
  a.emit(0x83, 0xf8, 3)
  a.jump(out, 0x84)
  a.emit(0x83, 0xf8, 1, 0x0f, 0x94, 0xc0, 0x0f, 0xb6, 0xc0) // into = 1, continue/EOF = 0
  a.jump(save)
  a.mark(over)
  a.emit(...ptr, 0x89, 0xe0)
  a.jump(save)
  a.mark(out)
  a.emit(...ptr, 0x8d, 0x44, 0x24, 1)
  a.mark(save)
  a.saveLimit()
  a.mark(done)
}
