import type { NativeWindow } from './ir'

/** 两个机器码后端使用相同的磅值换算、字形与默认字体。 */
export function win32ControlFont(font: NativeWindow['controls'][number]['font']) {
  return {
    name: font?.name ?? 'Microsoft YaHei UI',
    height: font ? -Math.max(1, Math.min(1024, Math.round(font.size * 96 / 72))) : -15,
    weight: font?.bold ? 700 : 400,
    italic: Number(!!font?.italic),
    underline: Number(!!font?.underline),
    strikeout: Number(!!font?.strikeout),
  }
}

export interface WindowEmitter {
  reserve: () => number
  ref: (slot:number,...opcode:number[]) => void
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
const OWNER = 256
const MODAL = 264
const OWNED = 272
const FONT = 288
const CALLBACK_STACK = 40
const OVERLAPPED_WINDOW = 0x00cf0000
const CW_USEDEFAULT = 0x80000000
const WINDOW_CLASS_NAME = 'ycIDE.NativeWindow'

interface FormState {
  live: number
  handle: number
  reserve: () => number
  ref: (slot:number,...opcode:number[]) => void
}

export function emitWindowHost(name:string, asm:WindowEmitter, init:()=>void, release:()=>void, loadLiveCount:()=>void, startup?:string) {
  const {emit,relative,callImport,mark,frame,prologue}=asm
  const start=prologue(), loop=Symbol(), exit=Symbol()
  const msg=()=>emit(0x48,0x8d,0x4c,0x24,0x30)
  init()
  emit(0x31,0xc9,0x31,0xd2,0x45,0x31,0xc0)
  relative(startup ?? '$load:'+name,0xe8)
  loadLiveCount()
  emit(0x85,0xc0)
  relative(exit,0x0f,0x84)
  mark(loop)
  msg()
  emit(0x31,0xd2,0x45,0x31,0xc0,0x45,0x31,0xc9)
  callImport('USER32.dll','GetMessageW')
  emit(0x85,0xc0)
  relative(exit,0x0f,0x8e)
  msg()
  callImport('USER32.dll','TranslateMessage')
  msg()
  callImport('USER32.dll','DispatchMessageW')
  relative(loop,0xe9)
  mark(exit)
  release()
  emit(0x31,0xc9)
  callImport('KERNEL32.dll','ExitProcess')
  emit(0xcc)
  frame(start,104)
}

export function emitWin32Window(window: NativeWindow, functions: ReadonlySet<string>, entry: string, asm: WindowEmitter, releaseStatics: () => void, initStatics: () => void, state?: FormState): void {
  const { emit, int32, relative, mark, callImport, loadWide, prologue, frame } = asm
  const classId = state ? WINDOW_CLASS_NAME+'.'+window.name : WINDOW_CLASS_NAME
  const handler = (name:string) => window.handlers?.get(name) ?? name
  const handles = (name:string) => window.handlers ? window.handlers.has(name) : functions.has(name)
  // Creating an EDIT with initial text can send EN_CHANGE synchronously.
  // The handler may need siblings which have not been created yet.
  const creating = window.controls.some(c=>c.className==='EDIT'&&handles('_'+c.name+'_内容被改变')) ? asm.reserve() : undefined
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
    if (!handles(name) && !(name === entry && functions.has(name))) return
    emit(0x48, 0x8b, 0x8c, 0x24) // pass HWND in rcx to both startup callbacks
    int32(HWND)
    relative(handler(name), 0xe8)
  }
  function createWindow(className: string, title: string, style: number, exStyle=0): void {
    if(exStyle){emit(0xb9);int32(exStyle)}else emit(0x31, 0xc9) // ecx = dwExStyle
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
  const done = Symbol()
  if (state) {
    emit(0x48,0x89,0x8c,0x24); int32(OWNER)
    emit(0x89,0x94,0x24); int32(MODAL)
    emit(0x44,0x89,0x84,0x24); int32(OWNED)
    state.ref(state.handle,0x48,0x8b,0x05)
    emit(0x48,0x85,0xc0)
    relative(done,0x0f,0x85)
  } else initStatics()
  // CreateFontW uses stack arguments through offset 104. Do this before
  // storing the instance and window handles in those same slots.
  const menuCommands=new Map<number,string>()
  const fontBase=FONT + (window.menu?.length ? 272 : 0)
  const fonts = new Map<string, number>()
  const fontSlots = window.controls.map(({ font }) => {
    const spec = win32ControlFont(font)
    const key = JSON.stringify(spec)
    const known = fonts.get(key)
    if (known !== undefined) return known
    const slot = fontBase + fonts.size * 8
    if (slot >= 4080) throw new Error('控件字体种类超过原生窗口栈限制')
    fonts.set(key, slot)
    const cached=Symbol(), fontSlot=state?.reserve()
    if (state) {
      state.ref(fontSlot!,0x48,0x8b,0x05)
      emit(0x48,0x85,0xc0)
      relative(cached,0x0f,0x85)
    }
    emit(0xb9)
    int32(spec.height)
    emit(0x31, 0xd2, 0x45, 0x31, 0xc0, 0x45, 0x31, 0xc9)
    setStack(32, spec.weight)
    setStack(40, spec.italic)
    setStack(48, spec.underline)
    setStack(56, spec.strikeout)
    for (let offset = 64; offset <= 96; offset += 8) setStack(offset, offset === 64 ? 1 : 0)
    loadWide(spec.name, 'rax')
    stackAt(104, 0x48, 0x89)
    callImport('GDI32.dll', 'CreateFontW')
    if (state) state.ref(fontSlot!,0x48,0x89,0x05)
    mark(cached)
    stackAt(slot, 0x48, 0x89)
    return slot
  })
  emit(0x31, 0xc9)
  callImport('KERNEL32.dll', 'GetModuleHandleW')
  stackAt(INSTANCE, 0x48, 0x89)
  if (window.controls.some(c => ['msctls_progress32','msctls_updown32','msctls_trackbar32','SysTabControl32','SysDateTimePick32'].includes(c.className))) callImport('COMCTL32.dll', 'InitCommonControls')
  if (window.controls.some(c=>['SysMonthCal32','SysDateTimePick32'].includes(c.className))) {
    setStack(40,8,false)
    setStack(44,0x100,false) // ICC_DATE_CLASSES
    leaRcx(40)
    callImport('COMCTL32.dll','InitCommonControlsEx')
  }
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
  setStack(WINDOW_CLASS + 4, 8, false) // CS_DBLCLKS
  relative(wndProc, 0x48, 0x8d, 0x05) // lea rax, [rip + wndProc]
  stackAt(WINDOW_CLASS + 8, 0x48, 0x89)
  stackAt(INSTANCE, 0x48, 0x8b)
  stackAt(WINDOW_CLASS + 24, 0x48, 0x89)
  emit(0x31, 0xc9)
  movEdx(32512) // IDC_ARROW
  user32('LoadCursorW')
  stackAt(WINDOW_CLASS + 40, 0x48, 0x89)
  setStack(WINDOW_CLASS + 48, 16) // COLOR_BTNFACE + 1, matching the default STATIC background
  loadWide(classId, 'rax')
  stackAt(WINDOW_CLASS + 64, 0x48, 0x89)
  leaRcx(WINDOW_CLASS)
  user32('RegisterClassExW')
  if (state) {
    const registered=Symbol()
    emit(0x66,0x85,0xc0)
    relative(registered,0x0f,0x85)
    callImport('KERNEL32.dll','GetLastError')
    emit(0x3d); int32(1410) // ERROR_CLASS_ALREADY_EXISTS
    relative(failure,0x0f,0x85)
    mark(registered)
    emit(0xb8); int32(1)
  }
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x84)

  function buildMenu(items: NonNullable<NativeWindow['menu']>,depth=0) {
    const slot=FONT+depth*8
    user32(depth ? 'CreatePopupMenu' : 'CreateMenu')
    emit(0x48,0x85,0xc0)
    relative(failure,0x0f,0x84)
    stackAt(slot,0x48,0x89)
    for (const item of items) {
      if (item.children.length) {
        buildMenu(item.children,depth+1)
        stackAt(slot+8,0x4c,0x8b)
      } else {
        const id=menuCommands.size+1
        if (id>0xfffe) throw Error('窗口菜单项超过上限')
        menuCommands.set(id,'_'+item.name+'_被选择')
        emit(0x41,0xb8); int32(id)
      }
      loadWide(item.caption,'rax')
      emit(0x49,0x89,0xc1)
      emit(0x48,0x8b,0x8c,0x24); int32(slot)
      movEdx(item.flags | (item.children.length ? 0x10 : 0))
      user32('AppendMenuW')
      emit(0x85,0xc0)
      relative(failure,0x0f,0x84)
    }
  }
  if (window.menu?.length) buildMenu(window.menu)
  setStack(CLIENT_RECT, 0)
  setStack(CLIENT_RECT + 8, window.width, false)
  setStack(CLIENT_RECT + 12, window.height, false)
  leaRcx(CLIENT_RECT)
  const frameStyle=window.borderless ? 0x80000000 : OVERLAPPED_WINDOW
  movEdx(frameStyle)
  emit(0x41,0xb8); int32(window.menu?.length ? 1 : 0)
  emit(0x45,0x31,0xc9)
  user32('AdjustWindowRectEx')
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x84)
  stackAt(CLIENT_RECT + 8, 0x8b)
  stackAt(CLIENT_RECT, 0x2b)
  stackAt(48, 0x89)
  stackAt(CLIENT_RECT + 12, 0x8b)
  stackAt(CLIENT_RECT + 4, 0x2b)
  stackAt(56, 0x89)
  if (window.placement === 'center') {
    // The adjusted outer dimensions are already in the cx/cy argument slots.
    for (const axis of [0, 1]) {
      emit(0xb9); int32(axis) // SM_CXSCREEN, SM_CYSCREEN
      user32('GetSystemMetrics')
      stackAt(48 + axis * 8, 0x2b)
      emit(0xd1, 0xf8) // sar eax, 1
      stackAt(32 + axis * 8, 0x89)
    }
  } else {
    setStack(32, window.placement?.x ?? CW_USEDEFAULT)
    setStack(40, window.placement?.y ?? CW_USEDEFAULT)
  }
  setStack(64, 0) // parent
  if (window.menu?.length) {
    stackAt(FONT,0x48,0x8b)
    stackAt(72,0x48,0x89)
  } else setStack(72,0)
  if (state) {
    const independent=Symbol()
    stackAt(MODAL,0x8b)
    emit(0x0b,0x84,0x24); int32(OWNED)
    relative(independent,0x0f,0x84)
    stackAt(OWNER,0x48,0x8b)
    stackAt(64,0x48,0x89)
    mark(independent)
  }
  createWindow(classId, window.title, frameStyle)
  if (state) {
    state.ref(state.handle,0x48,0x89,0x05)
    state.ref(state.live,0xff,0x05)
  }
  stackAt(HWND, 0x48, 0x89)
  if(creating!==undefined)asm.ref(creating,0xff,0x05) // inc dword [rip+slot]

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
    const settings=control.standard?.settings
    const extraStyle=control.className==='msctls_trackbar32'
      ? (settings?.方向?2:0) | (settings?.刻度类型===3?16:1)
      : control.standard ? (control.standard.type==='外形框'?0:0x10100) : 0
    createWindow(control.className, control.text, style | extraStyle | (control.progress?.style??0),control.progress?.exStyle)
    if (control.checked) {
      stackAt(CLIENT_RECT,0x48,0x89)
      emit(0x48,0x89,0xc1)
      movEdx(0xf1) // BM_SETCHECK
      emit(0x41,0xb8); int32(1)
      emit(0x45,0x31,0xc9)
      user32('SendMessageW')
      stackAt(CLIENT_RECT,0x48,0x8b)
    }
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
  if(creating!==undefined)asm.ref(creating,0xff,0x0d) // dec dword [rip+slot]
  if (state) {
    const skip=Symbol()
    stackAt(MODAL,0x8b)
    emit(0x85,0xc0)
    relative(skip,0x0f,0x84)
    emit(0x48,0x8b,0x8c,0x24); int32(OWNER)
    emit(0x31,0xd2)
    user32('EnableWindow')
    mark(skip)
    const reloaded=Symbol()
    stackAt(OWNER,0x48,0x8b)
    emit(0x48,0x85,0xc0)
    relative(reloaded,0x0f,0x85)
    callStartup(entry)
    mark(reloaded)
  } else callStartup(entry)
  callStartup(eventPrefix + '创建完毕')
  emit(0x48, 0x8b, 0x8c, 0x24) // mov rcx, [rsp + HWND]
  int32(HWND)
  movEdx(5) // SW_SHOW
  user32('ShowWindow')

  if (state) {
    stackAt(MODAL,0x8b)
    emit(0x85,0xc0)
    relative(done,0x0f,0x84)
  }
  mark(messageLoop)
  if (state) {
    state.ref(state.handle,0x48,0x8b,0x05)
    emit(0x48,0x3b,0x84,0x24); int32(HWND)
    relative(exit,0x0f,0x85)
  }
  leaRcx(MESSAGE)
  emit(0x31, 0xd2, 0x45, 0x31, 0xc0, 0x45, 0x31, 0xc9)
  user32('GetMessageW')
  emit(0x85, 0xc0)
  relative(failure, 0x0f, 0x88) // -1 indicates a message retrieval error.
  if (state) {
    const dispatch=Symbol()
    relative(dispatch,0x0f,0x85)
    emit(0x31,0xc9)
    user32('PostQuitMessage')
    relative(exit,0xe9)
    mark(dispatch)
  } else relative(exit, 0x0f, 0x84)
  leaRcx(MESSAGE)
  user32('TranslateMessage')
  leaRcx(MESSAGE)
  user32('DispatchMessageW')
  relative(messageLoop, 0xe9)
  mark(exit)
  const stackSize=fontBase + (fonts.size | 1) * 8
  if (state) {
    emit(0x48,0x8b,0x8c,0x24); int32(OWNER)
    movEdx(1)
    user32('EnableWindow')
    emit(0x48,0x8b,0x8c,0x24); int32(OWNER)
    user32('SetActiveWindow')
    mark(done)
    emit(0x48,0x81,0xc4); int32(stackSize)
    emit(0xc3)
  } else {
  releaseStatics()
  for (const slot of fonts.values()) {
    stackAt(slot, 0x48, 0x8b)
    callImport('GDI32.dll', 'DeleteObject')
  }
  emit(0x31, 0xc9)
  callImport('KERNEL32.dll', 'ExitProcess')
  emit(0xcc)
  }
  mark(failure)
  emit(0xb9)
  int32(1)
  callImport('KERNEL32.dll', 'ExitProcess')
  emit(0xcc)
  frame(start, stackSize)

  mark(wndProc)
  const callback = prologue()
  const destroy = Symbol()
  const fallback = Symbol()
  const leave = Symbol()
  for (const [message,suffix] of [[0x100,'按下某键'],[0x101,'放开某键']] as const) {
    const event=eventPrefix+suffix
    if (!handles(event)) continue
    const skip=Symbol()
    emit(0x81,0xfa); int32(message)
    relative(skip,0x0f,0x85)
    // Save WndProc arguments in its incoming x64 home slots across GetKeyState.
    const home=CALLBACK_STACK+8
    emit(0x48,0x89,0x4c,0x24,home,0x4c,0x89,0x44,0x24,home+16,0x4c,0x89,0x4c,0x24,home+24)
    emit(0x31,0xc0,0x89,0x44,0x24,32)
    for (let bit=0;bit<3;bit++) {
      emit(0xb9); int32(0x10+bit) // Shift, Ctrl, Alt
      user32('GetKeyState')
      emit(0x0f,0xb7,0xc0,0xc1,0xe8,15,0xc1,0xe0,bit,0x09,0x44,0x24,32)
    }
    emit(0x48,0x8b,0x4c,0x24,home,0x8b,0x54,0x24,home+16,0x44,0x8b,0x44,0x24,32)
    relative(handler(event),0xe8)
    emit(0x85,0xc0)
    const handled=Symbol()
    relative(handled,0x0f,0x85)
    emit(0x48,0x8b,0x4c,0x24,home,0x4c,0x8b,0x44,0x24,home+16,0x4c,0x8b,0x4c,0x24,home+24)
    movEdx(message)
    relative(fallback,0xe9)
    mark(handled)
    emit(0x31,0xc0)
    relative(leave,0xe9)
    mark(skip)
  }
  for(const [message,suffix] of [[0x200,'鼠标位置被移动'],[0x201,'鼠标左键被按下'],[0x202,'鼠标左键被放开'],[0x203,'被双击'],[0x204,'鼠标右键被按下'],[0x205,'鼠标右键被放开']] as const){
    if(!handles(eventPrefix+suffix))continue
    const skip=Symbol()
    emit(0x81,0xfa);int32(message)
    relative(skip,0x0f,0x85)
    // WM_MOUSEMOVE carries signed x and y in the two halves of LPARAM.
    emit(0x41,0x0f,0xbf,0xd1,0x44,0x89,0xc0,0xc1,0xe8,2,0x83,0xe0,3)
    emit(0x45,0x89,0xc8,0x41,0xc1,0xf8,16,0x41,0x89,0xc1)
    relative(handler(eventPrefix+suffix),0xe8)
    emit(0x31,0xc0)
    relative(leave,0xe9)
    mark(skip)
  }
  if(handles(eventPrefix+'可否被关闭')){
    const skip=Symbol(),allow=Symbol()
    emit(0x83,0xfa,16)
    relative(skip,0x0f,0x85)
    emit(0x48,0x89,0x4c,0x24,32)
    relative(handler(eventPrefix+'可否被关闭'),0xe8)
    emit(0x85,0xc0)
    relative(allow,0x0f,0x85)
    relative(leave,0xe9)
    mark(allow)
    emit(0x48,0x8b,0x4c,0x24,32,0x45,0x31,0xc0,0x45,0x31,0xc9)
    movEdx(16)
    mark(skip)
  }
  for (const [message,suffix] of [[5,'尺寸被改变'],[16,'将被销毁']] as const) {
    const event=eventPrefix+suffix
    if (!handles(event)) continue
    const skip=Symbol()
    emit(0x83,0xfa,message)
    relative(skip,0x0f,0x85)
    if (message===16) emit(0x48,0x89,0x4c,0x24,32)
    relative(handler(event),0xe8)
    if (message===16) {
      emit(0x48,0x8b,0x4c,0x24,32)
      user32('DestroyWindow')
    }
    emit(0x31,0xc0)
    relative(leave,0xe9)
    mark(skip)
  }
  emit(0x83, 0xfa, 2) // WM_DESTROY
  relative(destroy, 0x0f, 0x84)
  for (const [index, control] of window.controls.entries()) {
    const paint='_'+control.name+'_绘画'
    if (control.adapter?.type==='画板' && handles(paint)) {
      const skip=Symbol()
      emit(0x81,0xfa); int32(0x8155)
      relative(skip,0x0f,0x85)
      emit(0x66,0x41,0x81,0xf8,(index+1)&255,(index+1)>>8)
      relative(skip,0x0f,0x85)
      // WPARAM packs the ID, left and top. LPARAM packs right and bottom.
      emit(0x44,0x89,0xc2,0xc1,0xea,16,0x49,0xc1,0xe8,32)
      emit(0x44,0x89,0xc8,0xc1,0xe8,16,0x89,0x44,0x24,32)
      emit(0x45,0x0f,0xb7,0xc9)
      relative(handler(paint),0xe8)
      emit(0x31,0xc0)
      relative(leave,0xe9)
      mark(skip)
    }
    for (const [message,suffix] of [[0x8152,'鼠标左键被按下'],[0x8153,'鼠标位置被移动'],[0x8154,'鼠标左键被放开']] as const) {
      const mouse='_'+control.name+'_'+suffix
      if (!['图片框','画板'].includes(control.adapter?.type??'') || !handles(mouse)) continue
      const skip=Symbol()
      emit(0x81,0xfa); int32(message)
      relative(skip,0x0f,0x85)
      emit(0x66,0x41,0x81,0xf8,(index+1)&255,(index+1)>>8)
      relative(skip,0x0f,0x85)
      // Signed coordinates in LPARAM, modifier mask in HIWORD(wParam).
      emit(0x41,0x0f,0xbf,0xd1,0x44,0x89,0xc0,0xc1,0xe8,16)
      emit(0x45,0x89,0xc8,0x41,0xc1,0xf8,16,0x41,0x89,0xc1)
      relative(handler(mouse),0xe8)
      relative(leave,0xe9)
      mark(skip)
    }
    const event = '_' + control.name + '_周期事件'
    if (control.adapter?.type !== '时钟' || !handles(event)) continue
    const next = Symbol()
    emit(0x81, 0xfa)
    int32(0x113) // WM_TIMER
    relative(next, 0x0f, 0x85)
    emit(0x41, 0x81, 0xf8)
    int32(index + 1)
    relative(next, 0x0f, 0x85)
    relative(handler(event), 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  for (const [index, control] of window.controls.entries()) {
    const event = '_' + control.name + '_图形鼠标左键被单击'
    if (control.className !== 'YcFigureWindow' || !handles(event)) continue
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
    relative(handler(event), 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  const sliders=window.controls.filter(c=>c.standard?.type==='滑块条' && handles('_'+c.name+'_位置被改变'))
  if (sliders.length) {
    const skip=Symbol(),scroll=Symbol()
    emit(0x81,0xfa);int32(0x114)
    relative(scroll,0x0f,0x84)
    emit(0x81,0xfa);int32(0x115)
    relative(skip,0x0f,0x85)
    mark(scroll)
    emit(0x48,0x89,0x4c,0x24,32,0x4c,0x89,0xc9)
    user32('GetDlgCtrlID')
    for (const c of sliders) {
      const next=Symbol()
      emit(0x3d);int32(window.controls.indexOf(c)+1)
      relative(next,0x0f,0x85)
      emit(0x48,0x8b,0x4c,0x24,32)
      relative(handler('_'+c.name+'_位置被改变'),0xe8)
      relative(leave,0xe9)
      mark(next)
    }
    emit(0x31,0xc0)
    relative(leave,0xe9)
    mark(skip)
  }
  emit(0x81, 0xfa)
  int32(0x0111) // WM_COMMAND
  relative(fallback, 0x0f, 0x85)
  emit(0x4d, 0x85, 0xc9) // A control notification has a non-null lParam HWND.
  const notification=Symbol()
  relative(notification,0x0f,0x85)
  for (const [id,event] of menuCommands) {
    if (!handles(event)) continue
    const next=Symbol()
    emit(0x41,0x81,0xf8); int32(id)
    relative(next,0x0f,0x85)
    emit(0x31,0xd2,0x41,0xb8);int32(1) // omitted optional text and its absence flag
    relative(handler(event),0xe8)
    emit(0x31,0xc0)
    relative(leave,0xe9)
    mark(next)
  }
  relative(fallback,0xe9)
  mark(notification)
  for (const [index, control] of window.controls.entries()) {
    if (['EDIT','YcJediDir','YcJediFile','YcJediEdit'].includes(control.className)) {
      for (const [message, suffix] of [[0,'按钮被单击'],[0x300,'内容被改变']] as const) {
        if(control.className==='EDIT'&&message!==0x300)continue
        const event='_'+control.name+'_'+suffix
        if (!handles(event)) continue
        const next=Symbol()
        emit(0x41,0x81,0xf8); int32((message<<16)|(index+1))
        relative(next,0x0f,0x85)
        if(control.className==='EDIT'&&creating!==undefined){
          asm.ref(creating,0x8b,0x05)
          emit(0x85,0xc0)
          relative(fallback,0x0f,0x85)
        }
        relative(handler(event),0xe8)
        emit(0x31,0xc0)
        relative(leave,0xe9)
        mark(next)
      }
      continue
    }
    const color=control.standard?.type==='颜色选择器'
    const list = color || ['COMBOBOX','LISTBOX'].includes(control.className)
    const selection = control.adapter?.type==='字体选择框' ? '_字体被选择' : control.adapter?.type==='驱动器框' ? '_驱动器被改变' : control.adapter?.type==='目录框' ? '_目录被改变' : control.adapter?.type==='文件框' ? '_选择文件被改变' : '_列表项被选择'
    const event = '_' + control.name + (color ? '_颜色被改变' : list ? selection : '_被单击')
    if ((!list && !control.adapter?.click && !['BUTTON', 'ycButton'].includes(control.className)) || !handles(event)) continue
    const next = Symbol()
    emit(0x41, 0x81, 0xf8) // BN_CLICKED=0, CBN_SELCHANGE and LBN_SELCHANGE=1.
    int32((index + 1) | (list ? 0x10000 : 0))
    relative(next, 0x0f, 0x85)
    relative(handler(event), 0xe8)
    emit(0x31, 0xc0)
    relative(leave, 0xe9)
    mark(next)
  }
  mark(fallback)
  user32('DefWindowProcW')
  relative(leave, 0xe9)
  mark(destroy)
  if (handles(eventPrefix + '被销毁')) relative(handler(eventPrefix + '被销毁'), 0xe8)
  const remaining=Symbol()
  if (state) {
    emit(0x31,0xc0)
    state.ref(state.handle,0x48,0x89,0x05)
    state.ref(state.live,0xff,0x0d)
    relative(remaining,0x0f,0x85)
  }
  emit(0x31, 0xc9)
  user32('PostQuitMessage')
  mark(remaining)
  emit(0x31, 0xc0)
  mark(leave)
  emit(0x48, 0x83, 0xc4, CALLBACK_STACK, 0xc3)
  frame(callback, CALLBACK_STACK)
}
