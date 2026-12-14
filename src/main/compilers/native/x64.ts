import type { NativeProgram, NativeStatement, NativeValue } from './ir'
import { emitControlText, FORM_HANDLE } from './win32Text'
import { emitWin32Window, type WindowEmitter } from './win32Window'

const compareOpcode = { '==': 0x94, '!=': 0x95, '<': 0x9c, '<=': 0x9e, '>': 0x9f, '>=': 0x9d }
const SHADOW_SPACE = 32
type Label = string | symbol

export function encodeX64(program: NativeProgram) {
  const localBase = program.window ? FORM_HANDLE + 8 : SHADOW_SPACE
  const code: number[] = []
  const fixups: Array<{ offset: number; label: Label }> = []
  const labels = new Map<Label, number>()
  const frames: Array<{ start: number; end: number; unwind: Buffer }> = []
  const imports: Array<{ offset: number; dll: string; name: string }> = []
  const strings: Array<{ offset: number; value: string; encoding: 'utf8' | 'utf16le' }> = []

  function mark(label: Label): void {
    labels.set(label, code.length)
  }

  function int32(value: number): void {
    code.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24)
  }

  function relative(label: Label, ...opcode: number[]): void {
    code.push(...opcode)
    fixups.push({ offset: code.length, label })
    int32(0)
  }

  function stackOperand(slot: number, ...opcode: number[]): void {
    code.push(...opcode, 0x84, 0x24) // Operand [rsp + disp32], reg field is eax.
    int32(localBase + slot * 4)
  }

  function callImport(dll: string, name: string): void {
    code.push(0xff, 0x15) // call [rip + IAT displacement]
    imports.push({ offset: code.length, dll, name })
    int32(0)
  }

  function loadString(value: string, register: 'rcx' | 'rdx'): void {
    code.push(0x48, 0x8d, register === 'rcx' ? 0x0d : 0x15)
    strings.push({ offset: code.length, value, encoding: 'utf8' })
    int32(0)
  }

  function loadWide(value: string, register: 'rax' | 'rdx' | 'r8'): void {
    code.push(register === 'r8' ? 0x4c : 0x48, 0x8d, register === 'rdx' ? 0x15 : 0x05)
    strings.push({ offset: code.length, value, encoding: 'utf16le' })
    int32(0)
  }

  function prologue(): number {
    const start = code.length
    code.push(0x48, 0x81, 0xec) // sub rsp, imm32
    int32(0)
    return start
  }

  function frame(start: number, stackBytes: number): void {
    for (let byte = 0; byte < 4; byte++) code[start + 3 + byte] = (stackBytes >>> (8 * byte)) & 255
    const unwind = stackBytes <= 128
      ? Buffer.from([1, 7, 1, 0, 7, ((stackBytes / 8 - 1) << 4) | 2, 0, 0])
      : Buffer.from([1, 7, 2, 0, 7, 1, (stackBytes / 8) & 255, stackBytes >>> 11])
    frames.push({ start, end: code.length, unwind })
  }

  const asm: WindowEmitter = {
    emit: (...bytes) => { code.push(...bytes) }, int32, relative, mark, callImport, loadWide, prologue, frame,
  }
  if (program.window) {
    emitWin32Window(program.window, new Set(program.functions.map(fn => fn.name)), program.entry, asm)
  } else {
    const start = prologue()
    relative(program.entry, 0xe8)
    code.push(0x89, 0xc1) // mov ecx, eax
    callImport('KERNEL32.dll', 'ExitProcess')
    code.push(0xcc)
    frame(start, 40)
  }

  for (const fn of program.functions) {
    mark(fn.name)
    const start = prologue()
    if (program.window) code.push(0x48, 0x89, 0x4c, 0x24, FORM_HANDLE) // save incoming HWND
    function callUser(name: string): void {
      if (program.window) code.push(0x48, 0x8b, 0x4c, 0x24, FORM_HANDLE)
      relative(name, 0xe8)
    }
    let textBytes = 0
    let highSlot = fn.localCount
    const epilogue = Symbol()

    function emitValue(value: NativeValue, scratch: number): void {
      switch (value.kind) {
        case 'length':
        case 'find':
        case 'equals': {
          // Keep the read buffer above live scalar spills.
          const buffer = localBase + Math.ceil(scratch / 2) * 8
          textBytes = Math.max(textBytes, emitControlText(asm, 0, value, buffer))
          break
        }
        case 'literal':
          code.push(0xb8)
          int32(value.value)
          break
        case 'load':
          stackOperand(value.slot, 0x8b)
          break
        case 'call':
          callUser(value.name)
          break
        case 'unary':
          emitValue(value.operand, scratch)
          if (value.operator === '-') code.push(0xf7, 0xd8) // neg eax
          else code.push(0x83, 0xf0, 1) // xor eax, 1
          break
        case 'binary': {
          emitValue(value.left, scratch)
          if (value.operator === '&&' || value.operator === '||') {
            const end = Symbol()
            code.push(0x85, 0xc0) // test eax, eax
            relative(end, 0x0f, value.operator === '&&' ? 0x84 : 0x85)
            emitValue(value.right, scratch)
            mark(end)
            break
          }
          highSlot = Math.max(highSlot, scratch + 1)
          stackOperand(scratch, 0x89) // Save left operand across right-hand calls.
          emitValue(value.right, scratch + 1)
          if (value.operator === '+' || value.operator === '-') {
            if (value.operator === '-') code.push(0xf7, 0xd8)
            stackOperand(scratch, 0x03) // add eax, [rsp + disp32]
          } else if (value.operator === '*') {
            stackOperand(scratch, 0x0f, 0xaf)
          } else {
            stackOperand(scratch, 0x39) // cmp [rsp + disp32], eax
            code.push(0x0f, compareOpcode[value.operator], 0xc0, 0x0f, 0xb6, 0xc0) // setcc al; movzx eax, al
          }
          break
        }
      }
    }

    function branchIfZero(value: NativeValue, target: Label): void {
      emitValue(value, fn.localCount)
      code.push(0x85, 0xc0)
      relative(target, 0x0f, 0x84)
    }

    function emitTrace(values: Extract<NativeStatement, { kind: 'trace' }>['values']): void {
      // Evaluate all arguments before writing the enclosing trace line.
      highSlot = Math.max(highSlot, fn.localCount + values.length)
      for (const [index, arg] of values.entries()) {
        emitValue(arg.value, fn.localCount + values.length)
        stackOperand(fn.localCount + index, 0x89)
      }
      if (!values.length) {
        loadString('* \n', 'rcx')
        callImport('msvcrt.dll', 'printf')
      }
      for (const [index, arg] of values.entries()) {
        stackOperand(fn.localCount + index, 0x8b)
        if (arg.type === 'int') {
          code.push(0x89, 0xc2) // mov edx, eax
        } else {
          const isFalse = Symbol()
          const ready = Symbol()
          code.push(0x85, 0xc0)
          relative(isFalse, 0x0f, 0x84)
          loadString('真', 'rdx')
          relative(ready, 0xe9)
          mark(isFalse)
          loadString('假', 'rdx')
          mark(ready)
        }
        const format = (index === 0 ? '* ' : '') + (arg.type === 'int' ? '%d' : '%s')
          + (index + 1 === values.length ? '\n' : '  ')
        loadString(format, 'rcx')
        callImport('msvcrt.dll', 'printf')
      }
      code.push(0x31, 0xc9) // xor ecx, ecx; fflush(NULL)
      callImport('msvcrt.dll', 'fflush')
    }

    function emitBlock(body: NativeStatement[], loop?: { next: Label; end: Label }): void {
      for (const stmt of body) {
        switch (stmt.kind) {
          case 'setText': {
            if (stmt.text.kind === 'prefix') emitValue(stmt.text.count, fn.localCount)
            const buffer = localBase + Math.ceil(fn.localCount / 2) * 8
            textBytes = Math.max(textBytes, emitControlText(asm, stmt.control, stmt.text, buffer))
            break
          }
          case 'store':
            emitValue(stmt.value, fn.localCount)
            stackOperand(stmt.slot, 0x89)
            break
          case 'call':
            callUser(stmt.name)
            break
          case 'trace':
            emitTrace(stmt.values)
            break
          case 'return':
            emitValue(stmt.value, fn.localCount)
            relative(epilogue, 0xe9)
            break
          case 'if': {
            const otherwise = Symbol()
            const end = Symbol()
            branchIfZero(stmt.condition, otherwise)
            emitBlock(stmt.yes, loop)
            if (stmt.no.length) relative(end, 0xe9)
            mark(otherwise)
            emitBlock(stmt.no, loop)
            mark(end)
            break
          }
          case 'while':
          case 'do': {
            const head = Symbol()
            const test = Symbol()
            const end = Symbol()
            if (stmt.kind === 'while') relative(test, 0xe9)
            mark(head)
            emitBlock(stmt.body, { next: test, end })
            mark(test)
            branchIfZero(stmt.condition, end)
            relative(head, 0xe9)
            mark(end)
            break
          }
          case 'break':
          case 'continue':
            if (!loop) throw new Error('原生中间表示包含循环外跳转')
            relative(stmt.kind === 'break' ? loop.end : loop.next, 0xe9)
            break
        }
      }
    }

    emitBlock(fn.body)
    const stackBytes = Math.ceil((Math.max(textBytes, localBase + highSlot * 4) + 8) / 16) * 16 - 8
    if (stackBytes >= 4096) throw new Error(`子程序「${fn.name}」的栈帧超过当前后端的单页限制`)
    mark(epilogue)
    code.push(0x48, 0x81, 0xc4) // add rsp, imm32; ret
    int32(stackBytes)
    code.push(0xc3)
    frame(start, stackBytes)
  }

  const bytes = Buffer.from(code)
  for (const { offset, label } of fixups) {
    const address = labels.get(label)
    if (address === undefined) throw new Error(`找不到原生跳转目标「${String(label)}」`)
    bytes.writeInt32LE(address - (offset + 4), offset)
  }
  return { bytes, frames, imports, strings, subsystem: program.window ? 2 : 3 }
}
