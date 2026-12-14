import type { ControlText, RealExpression, TextQuery } from './ir'
import type { WindowEmitter } from './win32Window'

// Windows x64: 32 bytes of caller shadow space, then the current form's HWND.
export const FORM_HANDLE = 32
const CAPACITY = 256
const operations = { '+': 0x58, '-': 0x5c, '*': 0x59, '/': 0x5e }

export function emitControlText(
  asm: WindowEmitter, target: number, text: ControlText | TextQuery, buffer: number,
): number {
  const { emit, int32, callImport, loadWide, relative, mark } = asm
  const endPtr = buffer + CAPACITY * 2
  const scratch = endPtr + 8
  let required = text.kind === 'text' ? buffer : scratch
  const badInput = Symbol()
  const badResult = Symbol()
  const write = Symbol()
  const crt = (name: string): void => callImport('msvcrt.dll', name)

  function address(reg: 'rcx' | 'rdx' | 'r8', offset: number): void {
    emit(reg === 'r8' ? 0x4c : 0x48, 0x8d, reg === 'rcx' ? 0x8c : reg === 'rdx' ? 0x94 : 0x84, 0x24)
    int32(offset)
  }
  function select(id: number): void {
    emit(0x48, 0x8b, 0x4c, 0x24, FORM_HANDLE, 0xba) // rcx = HWND, edx = child ID
    int32(id)
  }
  function read(id: number, destination = buffer): void {
    select(id)
    address('r8', destination)
    emit(0x41, 0xb9)
    int32(CAPACITY)
    callImport('USER32.dll', 'GetDlgItemTextW')
    emit(0x3d)
    int32(CAPACITY - 1)
    relative(badInput, 0x0f, 0x83) // Never parse a potentially truncated value.
  }
  function spill(offset: number, store: boolean): void {
    required = Math.max(required, offset + 8)
    emit(0xf2, 0x0f, store ? 0x11 : 0x10, 0x84, 0x24) // movsd [rsp+offset], xmm0 or reverse
    int32(offset)
  }
  function finite(offset: number, error: symbol): void {
    spill(offset, true)
    crt('_finite')
    emit(0x85, 0xc0)
    relative(error, 0x0f, 0x84)
    spill(offset, false)
  }

  // Every real expression returns a double in XMM0. Spill the left operand
  // before descending into a right subtree that can call USER32 or the CRT.
  function evaluate(expr: RealExpression, offset: number): void {
    switch (expr.kind) {
      case 'constant': {
        const bytes = Buffer.alloc(8)
        bytes.writeDoubleLE(expr.value)
        emit(0x48, 0xb8, ...bytes, 0x66, 0x48, 0x0f, 0x6e, 0xc0) // movq xmm0, rax
        return
      }
      case 'parse':
        read(expr.control)
        emit(0x85, 0xc0)
        relative(badInput, 0x0f, 0x84)
        address('rcx', buffer)
        address('rdx', endPtr)
        crt('wcstod')
        emit(0x48, 0x8b, 0x84, 0x24)
        int32(endPtr)
        emit(0x66, 0x83, 0x38, 0) // Reject a non-empty suffix, including partial numbers.
        relative(badInput, 0x0f, 0x85)
        finite(offset, badInput)
        return
      case 'math':
        evaluate(expr.arg, offset)
        crt(expr.operation)
        break
      case 'operation':
        evaluate(expr.left, offset)
        spill(offset, true)
        evaluate(expr.right, offset + 8)
        emit(0x0f, 0x28, 0xc8) // movaps xmm1, xmm0
        spill(offset, false)
        if (expr.operator === 'pow') crt('pow')
        else emit(0xf2, 0x0f, operations[expr.operator], 0xc1)
        break
    }
    finite(offset, badResult)
  }

  // Queries return EAX directly and never change a control.
  if (text.kind === 'length' || text.kind === 'find' || text.kind === 'equals') {
    read(text.control)
    if (text.kind !== 'length') {
      address('rcx', buffer)
      loadWide(text.text, 'rdx')
      if (text.kind === 'equals') {
        crt('wcscmp')
        emit(0x85, 0xc0, 0x0f, 0x94, 0xc0, 0x0f, 0xb6, 0xc0)
      } else {
        crt('wcsstr')
        emit(0x48, 0x85, 0xc0)
        relative(badInput, 0x0f, 0x84)
        address('rcx', buffer)
        emit(0x48, 0x29, 0xc8, 0xd1, 0xe8, 0xff, 0xc0) // (match - buffer) / 2 + 1
      }
    }
    relative(write, 0xe9)
    mark(badInput)
    emit(0xb8)
    int32(text.kind === 'equals' ? 0 : -1)
    mark(write)
    return required
  }

  if (text.kind === 'text') {
    loadWide(text.value, 'r8')
  } else {
    if (text.kind === 'copy') read(text.control)
    else if (text.kind === 'prefix') {
      // Count arrives in EAX. Clamp to [0, number of characters read].
      emit(0x31, 0xd2, 0x85, 0xc0, 0x0f, 0x48, 0xc2, 0x89, 0x84, 0x24)
      int32(endPtr)
      read(text.control)
      emit(0x8b, 0x94, 0x24)
      int32(endPtr)
      emit(0x39, 0xd0, 0x0f, 0x47, 0xc2, 0x66, 0xc7, 0x84, 0x44)
      int32(buffer)
      emit(0, 0)
    } else if (text.kind === 'concat') {
      required = scratch + CAPACITY * 2
      emit(0x31, 0xc0, 0x89, 0x84, 0x24)
      int32(buffer)
      emit(0x89, 0x84, 0x24)
      int32(endPtr)
      for (const part of text.parts) {
        if (typeof part === 'number') {
          read(part, scratch)
          address('rdx', scratch)
        } else {
          emit(0xb8)
          int32(part.length)
          loadWide(part, 'rdx')
        }
        // Check the cumulative UTF-16 length before appending, including when target is a source.
        emit(0x01, 0x84, 0x24)
        int32(endPtr)
        emit(0x81, 0xbc, 0x24)
        int32(endPtr)
        int32(CAPACITY)
        relative(badInput, 0x0f, 0x83)
        address('rcx', buffer)
        crt('wcscat')
      }
    } else {
      evaluate(text.expression, scratch)
      // Variadic fourth parameter must be passed in both XMM3 and R9.
      emit(0x0f, 0x28, 0xd8, 0x66, 0x49, 0x0f, 0x7e, 0xc1)
      address('rcx', buffer)
      emit(0xba)
      int32(CAPACITY)
      loadWide('%.15g', 'r8')
      crt('_snwprintf')
      emit(0x85, 0xc0)
      relative(badResult, 0x0f, 0x88)
    }
    address('r8', buffer)
    relative(write, 0xe9)
    mark(badInput)
    loadWide(text.kind === 'format' ? '请输入有效数值' : '文本过长', 'r8')
    relative(write, 0xe9)
    mark(badResult)
    loadWide('运算无效或结果超出范围', 'r8')
    mark(write)
  }
  select(target)
  callImport('USER32.dll', 'SetDlgItemTextW')
  return required
}
