import type { NativeWindow } from './ir'

export interface WindowEmitter {
  emit: (...bytes: number[]) => void
  int32: (value: number) => void
  relative: (label: string | symbol, ...opcode: number[]) => void
  mark: (label: symbol) => void
  callImport: (dll: string, name: string) => void
  loadWide: (value: string, register: 'rax' | 'rdx' | 'r8') => void
  prologue: () => number
  frame: (start: number, bytes: number) => void
}

const INSTANCE = 96
const HWND = 104
const WINDOW_CLASS = 112 // WNDCLASSEXW, 80 bytes on x64.
const MESSAGE = 192 // MSG, 48 bytes on x64.
const CLIENT_RECT = 240
const FONT = 256
const CALLBACK_STACK = 40
const OVERLAPPED_WINDOW = 0x00cf0000
const CW_USEDEFAULT = 0x80000000
const WINDOW_CLASS_NAME = 'ycIDE.NativeWindow'

export function emitWin32Window(window: NativeWindow, functions: ReadonlySet<string>, entry: string, asm: WindowEmitter, releaseStatics: () => void, initStatics: () => void): void {
  const { emit, int32, relative, mark, callImport, loadWide, prologue, frame } = asm
  const wndProc = Symbol()
  const failure = Symbol()
  const exit = Symbol()
  const messageLoop = Symbol()
  const eventPrefix = `_${window.name}_`
  const user32 = (name: string): void => callImport('USER32.dll', name)

  function stackAt(offset: number, ...opcode: number[]): void {
    emit(...opcode, 0x84, 0x24)
    int32(offset)
  }
  function setStack(offset: number, value: number, wide = true): void {
    stackAt(offset, ...(wide ? [0x48, 0xc7] : [0xc7]))
    int32(value)
  }
  function leaRcx(offset: number): void {
    emit(0x48, 0x8d, 0x8c, 0x24)
    int32(offset)
  }
  function movEdx(value: number): void {
    emit(0xba)
    int32(value)
  }
  function callStartup(name: string): void {
    if (!functions.has(name)) return
    emit(0x48, 0x8b, 0x8c, 0x24) // pass HWND in rcx to both startup callbacks
    int32(HWND)
    relative(name, 0xe8)
  }
  function createWindow(className: string, title: string, style: number): void {
    emit(0x31, 0xc9) // ecx = dwExStyle
    loadWide(className, 'rdx')
    loadWide(title, 'r8')
    emit(0x41, 0xb9)
    int32(style)
    stackAt(INSTANCE, 0x48, 0x8b)
    stackAt(80, 0x48, 0x89)
    setStack(88, 0) // lpParam
    user32('CreateWindowExW')
    emit(0x48, 0x85, 0xc0)
    relative(failure, 0x0f, 0x84)
  }

  const start = prologue()
  initStatics()
  // CreateFontW uses stack arguments through offset 104. Do this before
  // storing the instance and window handles in those same slots.
  const fonts = new Map<string, number>()
  const fontSlots = window.controls.map(({ font }) => {
    const key = JSON.stringify(font ?? null)
    const known = fonts.get(key)
    if (known !== undefined) return known
    const slot = FONT + fonts.size * 8
    if (slot >= 4080) throw new Error('控件字体种类超过原生窗口栈限制')
    fonts.set(key, slot)
    emit(0xb9)
    int32(font ? -Math.max(1, Math.min(1024, Math.round(font.size * 96 / 72))) : -15)
    emit(0x31, 0xd2, 0x45, 0x31, 0xc0, 0x45, 0x31, 0xc9)
    setStack(32, font?.bold ? 700 : 400)
    setStack(40, Number(!!font?.italic))
    setStack(48, Number(!!font?.underline))
    setStack(56, Number(!!font?.strikeout))
    for (let offset = 64; offset <= 96; offset += 8) setStack(offset, offset === 64 ? 1 : 0)
    loadWide(font?.name ?? 'Microsoft YaHei UI', 'rax')
    stackAt(104, 0x48, 0x89)
    callImport('GDI32.dll', 'CreateFontW')
    stackAt(slot, 0x48, 0x89)
    return slot
  })
  emit(0x31, 0xc9)
  callImport('KERNEL32.dll', 'GetModuleHandleW')
  stackAt(INSTANCE, 0x48, 0x89)
  if (window.controls.some(c => c.className === 'msctls_progress32')) callImport('COMCTL32.dll', 'InitCommonControls')
  const registered = new Set<string>()
  for (const { adapter, className } of window.controls) {
    if (!adapter || adapter.id === 'krnln' || !className || registered.has(adapter.dll)) continue
    registered.add(adapter.dll)
    stackAt(INSTANCE, 0x48, 0x8b)
    emit(0x48, 0x89, 0xc1)
    callImport(adapter.dll, 'yc_register')
  }
  for (let offset = 0; offset < 80; offset += 8) setStack(WINDOW_CLASS + offset, 0)
  setStack(WINDOW_CLASS, 80)
  relative(wndProc, 0x48, 0x8d, 0x05) // lea rax, [rip + wndProc]
  stackAt(WINDOW_CLASS + 8, 0x48, 0x89)
  stackAt(INSTANCE, 0x48, 0x8b)
  stackAt(WINDOW_CLASS + 24, 0x48, 0x89)
  emit(0x31, 0xc9)
  movEdx(32512) // IDC_ARROW
  user32('LoadCursorW')
  stackAt(WINDOW_CLASS + 40, 0x48, 0x89)
  setStack(WINDOW_CLASS + 48, 16) // COLOR_BTNFACE + 1, matching the default STATIC background
  loadWide(WINDOW_CLASS_NAME, 'rax')
  stackAt(WINDOW_CLASS + 64, 0x48, 0x89)
  leaRcx(WINDOW_CLASS)
  user32('RegisterClassExW')
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x84)

  setStack(CLIENT_RECT, 0)
  setStack(CLIENT_RECT + 8, window.width, false)
  setStack(CLIENT_RECT + 12, window.height, false)
  leaRcx(CLIENT_RECT)
  movEdx(OVERLAPPED_WINDOW)
  emit(0x45, 0x31, 0xc0, 0x45, 0x31, 0xc9) // bMenu and dwExStyle = 0
  user32('AdjustWindowRectEx')
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x84)
  setStack(32, CW_USEDEFAULT)
  setStack(40, CW_USEDEFAULT)
  stackAt(CLIENT_RECT + 8, 0x8b)
  stackAt(CLIENT_RECT, 0x2b)
  stackAt(48, 0x89)
  stackAt(CLIENT_RECT + 12, 0x8b)
  stackAt(CLIENT_RECT + 4, 0x2b)
  stackAt(56, 0x89)
  setStack(64, 0) // parent
  setStack(72, 0) // menu
  createWindow(WINDOW_CLASS_NAME, window.title, OVERLAPPED_WINDOW)
  stackAt(HWND, 0x48, 0x89)

  for (const [index, control] of window.controls.entries()) {
    if (!control.className) continue
    setStack(32, control.x)
    setStack(40, control.y)
    setStack(48, control.width)
    setStack(56, control.className === 'COMBOBOX' ? control.height + 160 : control.height)
    stackAt(HWND, 0x48, 0x8b)
    stackAt(64, 0x48, 0x89)
    setStack(72, index + 1)
    const style = 0x40000000 | (control.adapter?.style ?? 0) | (control.visible ? 0x10000000 : 0) | (control.disabled ? 0x08000000 : 0)
      | (control.className === 'EDIT' ? (control.multiline ? 0x00a11044 : 0x00810080) :
        control.className === 'BUTTON' ? (control.buttonStyle===7 ? 7 : 0x00010000 | (control.buttonStyle??0)) : control.align === 2 ? 2 : control.align === 1 ? 1 : 0)
    createWindow(control.className, control.text, style)
    if (control.initialProps) {
      stackAt(CLIENT_RECT, 0x48, 0x89)
      for (const [key, value] of control.initialProps) {
        stackAt(CLIENT_RECT, 0x48, 0x8b)
        emit(0x48, 0x89, 0xc1)
        movEdx(0x8001)
        emit(0x41, 0xb8)
        int32(key)
        emit(0x41, 0xb9)
        int32(value)
        user32('SendMessageW')
      }
      stackAt(CLIENT_RECT, 0x48, 0x8b)
    }
    emit(0x48, 0x89, 0xc1) // rcx = child HWND
    movEdx(0x30) // WM_SETFONT
    stackAt(fontSlots[index], 0x4c, 0x8b) // r8 = HFONT
    emit(0x45, 0x31, 0xc9)
    user32('SendMessageW')
  }
  callStartup(entry)
  callStartup(eventPrefix + '创建完毕')
  emit(0x48, 0x8b, 0x8c, 0x24) // mov rcx, [rsp + HWND]
  int32(HWND)
  movEdx(5) // SW_SHOW
  user32('ShowWindow')

  mark(messageLoop)
  leaRcx(MESSAGE)
  emit(0x31, 0xd2, 0x45, 0x31, 0xc0, 0x45, 0x31, 0xc9)
  user32('GetMessageW')
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x88) // -1 indicates a message retrieval error.
  relative(exit, 0x0f, 0x84)
  leaRcx(MESSAGE)
  user32('TranslateMessage')
  leaRcx(MESSAGE)
  user32('DispatchMessageW')
  relative(messageLoop, 0xe9)
  mark(exit)
  releaseStatics()
  for (const slot of fonts.values()) {
    stackAt(slot, 0x48, 0x8b)
    callImport('GDI32.dll', 'DeleteObject')
  }
  emit(0x31, 0xc9)
  callImport('KERNEL32.dll', 'ExitProcess')
  emit(0xcc)
  mark(failure)
  emit(0xb9)
  int32(1)
  callImport('KERNEL32.dll', 'ExitProcess')
  emit(0xcc)
  frame(start, FONT + (fonts.size | 1) * 8)

  mark(wndProc)
  const callback = prologue()
  const destroy = Symbol()
  const fallback = Symbol()
  const leave = Symbol()
  emit(0x83, 0xfa, 2) // WM_DESTROY
  relative(destroy, 0x0f, 0x84)
  for (const [index, control] of window.controls.entries()) {
    const event = '_' + control.name + '_周期事件'
    if (control.adapter?.type !== '时钟' || !functions.has(event)) continue
    const next = Symbol()
    emit(0x81, 0xfa)
    int32(0x113) // WM_TIMER
    relative(next, 0x0f, 0x85)
    emit(0x41, 0x81, 0xf8)
    int32(index + 1)
    relative(next, 0x0f, 0x85)
    relative(event, 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  for (const [index, control] of window.controls.entries()) {
    const event = '_' + control.name + '_图形鼠标左键被单击'
    if (control.className !== 'YcFigureWindow' || !functions.has(event)) continue
    const next = Symbol()
    emit(0x83, 0xfa, 0x4e) // WM_NOTIFY
    relative(next, 0x0f, 0x85)
    emit(0x41, 0x81, 0xf8)
    int32(index + 1)
    relative(next, 0x0f, 0x85)
    emit(0x4d, 0x85, 0xc9)
    relative(next, 0x0f, 0x84)
    emit(0x41, 0x81, 0x79, 16) // NMHDR.code
    int32(0x5703)
    relative(next, 0x0f, 0x85)
    emit(0x41, 0x8b, 0x51, 24) // EDX = NMITEMACTIVATE.iItem
    relative(event, 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  emit(0x81, 0xfa)
  int32(0x0111) // WM_COMMAND
  relative(fallback, 0x0f, 0x85)
  emit(0x4d, 0x85, 0xc9) // A control notification has a non-null lParam HWND.
  relative(fallback, 0x0f, 0x84)
  for (const [index, control] of window.controls.entries()) {
    const list = ['COMBOBOX','LISTBOX'].includes(control.className)
    const event = '_' + control.name + (list ? '_列表项被选择' : '_被单击')
    if ((!list && !control.adapter?.click && !['BUTTON', 'ycButton'].includes(control.className)) || !functions.has(event)) continue
    const next = Symbol()
    emit(0x41, 0x81, 0xf8) // BN_CLICKED=0, CBN_SELCHANGE and LBN_SELCHANGE=1.
    int32((index + 1) | (list ? 0x10000 : 0))
    relative(next, 0x0f, 0x85)
    relative(event, 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  mark(fallback)
  user32('DefWindowProcW')
  relative(leave, 0xe9)
  mark(destroy)
  if (functions.has(eventPrefix + '被销毁')) relative(eventPrefix + '被销毁', 0xe8)
  emit(0x31, 0xc9)
  user32('PostQuitMessage')
  emit(0x31, 0xc0)
  mark(leave)
  emit(0x48, 0x83, 0xc4, CALLBACK_STACK, 0xc3)
  frame(callback, CALLBACK_STACK)
}
