import type { ControlText, RealExpression } from './ir'
import type { WindowEmitter } from './win32Window'

// Windows x64: 32 bytes of caller shadow space, then the current form's HWND.
export const FORM_HANDLE = 32
const CAPACITY = 256
const operations = { '+': 0x58, '-': 0x5c, '*': 0x59, '/': 0x5e }

export function emitControlText(
  asm: WindowEmitter, target: number, text: ControlText, buffer: number,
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
  function read(id: number): void {
    select(id)
    address('r8', buffer)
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

  if (text.kind === 'text') {
    loadWide(text.value, 'r8')
  } else {
    if (text.kind === 'copy') read(text.control)
    else {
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
    loadWide('请输入有效数值', 'r8')
    relative(write, 0xe9)
    mark(badResult)
    loadWide('运算无效或结果超出范围', 'r8')
    mark(write)
  }
  select(target)
  callImport('USER32.dll', 'SetDlgItemTextW')
  return required
}
