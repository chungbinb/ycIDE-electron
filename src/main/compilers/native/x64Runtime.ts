import { blockAbi, managedDescriptor } from '../memoryAbi'
import { emitCpuInfo } from './cpuInfo'
import { emitUtfCount } from './x86Text'
import { trimRange, webViewKey } from './textIntrinsics'
import type { RuntimeOperation } from './ir'
import type { WindowEmitter } from './win32Window'

interface RuntimeEmitter extends WindowEmitter {
  loadManaged: (value: string) => void
  loadString: (value: string, register: 'rcx' | 'rdx') => void
}

type Helper = RuntimeOperation | 'singleCell' | 'storeSingle' | 'loadSingle' | 'normalizeBuffer' | 'privatePayload' | 'copyText' | 'copyWide' | 'storeWide' | 'boxBits' | 'alloc' | 'refill' | 'retain' | 'release' | 'releaseArray' | 'resizeArray' | 'print' | 'offset' | 'open' | 'wide' | 'gbkText' | 'gbkAnsi' | 'dllAnsi' | 'dllTextW' | 'dllTextA' | 'readControl' | 'writeControl'
type Register = 'rax' | 'rcx' | 'rdx' | 'r8' | 'r9'
const registers = { rax: 0, rcx: 1, rdx: 2, r8: 8, r9: 9 }
const conditions = { eq: 0x84, ne: 0x85, lt: 0x8c, le: 0x8e, ge: 0x8d, gt: 0x8f, below: 0x82, above: 0x87, sign: 0x88 }

/**
 * 单线程不可变对象。rax 指向数据，前 8 字节依次为引用计数和字节数，
 * 末尾另留一个 0。长度不依赖终止符。堆对象另在 -16、-12 保存最近的
 * 码点和字节偏移。只读常量采用同样的块头，引用计数为 -1。
 * 运行时以 Windows x64 ABI 借用输入，返回值交由调用方持有。
 */
export function createRuntime(asm: RuntimeEmitter, legacyTextPositions = false) {
  // 导入工程保留 取文本中间 起始位置 0/负数返回空文本 的语义
  const legacySlice = legacyTextPositions
  const { emit, int32, relative, mark, callImport, loadManaged, loadString, loadWide } = asm
  const used = new Map<Helper, symbol>()
  function call(name: Helper): void {
    if (!used.has(name)) used.set(name, Symbol(name))
    relative(used.get(name)!, 0xe8)
  }
  const branch = (test: keyof typeof conditions, target: symbol) => relative(target, 0x0f, conditions[test])
  const jump = (target: symbol) => relative(target, 0xe9)
  const crt = (name: string) => callImport('msvcrt.dll', name)
  const kernel = (name: string) => callImport('KERNEL32.dll', name)
  // 0..47 用于传出参数。48..87 为私有临时区。
  const a = 48, b = 56, c = 64, d = 72, e = 80
  function stack(reg: Register, slot: number, write: boolean): void {
    const id = registers[reg]
    emit(id >= 8 ? 0x4c : 0x48, write ? 0x89 : 0x8b, 0x44 | ((id & 7) << 3), 0x24, slot)
  }
  const save = (slot: number, reg: Register) => stack(reg, slot, true)
  const load = (reg: Register, slot: number) => stack(reg, slot, false)
  function set(reg: Register, value: number): void {
    const id = registers[reg]
    if (id >= 8) emit(0x41)
    emit(0xb8 + (id & 7))
    int32(value)
  }
  function error(message: string): void {
    loadString(message, 'rcx')
    crt('puts')
    set('rcx', 0)
    crt('fflush')
    set('rcx', 1)
    kernel('ExitProcess')
    emit(0xcc)
  }

  function changeCase(upper:boolean){
    call('wide')
    save(a,'rax')
    load('rcx',a)
    kernel('lstrlenW')
    emit(0x89,0xc2)
    load('rcx',a)
    callImport('USER32.dll',upper?'CharUpperBuffW':'CharLowerBuffW')
    load('rcx',a)
    call('dllTextW')
    save(b,'rax')
    load('rcx',a)
    crt('free')
    load('rax',b)
  }
  function emitdllTextA(end: symbol, cp: number) {
    // A DLL can return a pointer into an input buffer. Copy it before freeing inputs.
    const empty = Symbol(), failed = Symbol()
    emit(0x48,0x85,0xc9)
    branch('eq',empty)
    save(c,'rcx')
    for (const write of [false,true]) {
        set('rcx', cp)
      set('rdx',0)
      load('r8',c)
      set('r9',-1)
      set('rax',0)
      if (write) load('rax',e)
      save(32,'rax')
      if (write) load('rax',d)
      save(40,'rax')
      kernel('MultiByteToWideChar')
      emit(0x85,0xc0)
      branch('le',failed)
      if (!write) {
        save(d,'rax')
        load('rcx',d)
        set('rdx',2)
        crt('calloc')
        save(e,'rax')
        emit(0x48,0x85,0xc0)
        branch('eq',failed)
      }
    }
    load('rcx',e)
    call('dllTextW')
    save(c,'rax')
    load('rcx',e)
    crt('free')
    load('rax',c)
    jump(end)
    mark(failed)
    error('DLL 返回文本转换失败')
    mark(empty)
    set('rcx',0)
    call('alloc')
  }
  function emitdllAnsi(end: symbol, cp: number) {
    // Return a temporary CRT buffer just like wide(). The caller frees it.
    const failed = Symbol(), source = 64, output = 72, length = 80
    call('wide')
    save(source, 'rax')
    emit(0x48, 0x85, 0xc0)
    branch('eq', failed)
    for (const write of [false, true]) {
      set('rax', 0)
      save(48, 'rax')
      save(56, 'rax')
      if (write) load('rax', output)
      save(32, 'rax')
      if (write) load('rax', length)
      save(40, 'rax')
      set('rcx', cp)
      set('rdx', 0)
      load('r8', source)
      set('r9', -1)
      kernel('WideCharToMultiByte')
      emit(0x85, 0xc0)
      branch('le', failed)
      if (!write) {
        save(length, 'rax')
        load('rcx', length)
        set('rdx', 1)
        crt('calloc')
        save(output, 'rax')
        emit(0x48, 0x85, 0xc0)
        branch('eq', failed)
      }
    }
    load('rcx', source)
    crt('free')
    load('rax', output)
    jump(end)
    mark(failed)
    error('DLL 文本参数转换失败')
  }
  const bodies: Record<Helper, (end: symbol) => void> = {
    // 到字节集(文本) 在降级阶段已改写为普通工程复用缓冲、导入工程走内置 GBK 编码，不会走到这里。
    textBytes(){ throw new Error('到字节集(文本) 未在降级阶段改写') },
    textReal(){
      set('rdx',0);callImport('ucrtbase.dll','strtod')
      emit(0x66,0x48,0x0f,0x7e,0xc0)
      boxNumber()
    },
    shiftLeft(){
      emit(0x89,0xc8,0x89,0xd1,0xd3,0xe0,0x31,0xd2,0x83,0xf9,32,0x0f,0x43,0xc2)
    },
    shiftRight(){
      emit(0x89,0xc8,0x89,0xd1,0xd3,0xf8,0x31,0xd2,0x83,0xf9,32,0x0f,0x43,0xc2)
    },
    joinWord(){emit(0x0f,0xb7,0xc1,0xc1,0xe2,16,0x09,0xd0)},
    joinByte(){emit(0x0f,0xb6,0xc1,0x0f,0xb6,0xd2,0xc1,0xe2,8,0x09,0xd0)},
    bitAnd(){emit(0x89,0xc8,0x21,0xd0)},
    bitOr(){emit(0x89,0xc8,0x09,0xd0)},
    bitXor(){emit(0x89,0xc8,0x31,0xd0)},
    spaces(){
      call('blank')
      emit(0x48,0x89,0xc1,0x44,0x8b,0x40,0xfc)
      set('rdx',32);crt('memset')
    },
    // Consume the local's current reference. Never overwrite constants,
    // shared values, or an allocation with a different logical length.
    refill(end) {
      const replace = Symbol(), zero = Symbol()
      emit(0x48, 0x85, 0xc9)
      branch('eq', replace)
      emit(0x83, 0x79, 0xf8, 1)
      branch('ne', replace)
      emit(0x39, 0x51, 0xfc)
      branch('ne', replace)
      emit(0x48, 0xc7, 0x41, 0xf0, 0, 0, 0, 0) // discard the UTF-8 cursor
      emit(0xc6, 0x04, 0x11, 0) // restore trailing NUL after a shortened buffer
      emit(0x44, 0x87, 0xc2) // exchange edx and r8d for memset
      crt('memset')
      jump(end)
      mark(replace)
      save(a, 'rdx')
      save(b, 'r8')
      call('release')
      load('rcx', a)
      load('rdx', b)
      emit(0x85, 0xd2)
      branch('eq', zero)
      call('spaces')
      jump(end)
      mark(zero)
      call('blank')
    },
    trimText(){
      save(a,'rdx')
      trimRange(emit,mark,(target,cc)=>relative(target,0x0f,cc),()=>emit(0xf6,0x44,0x24,a))
      emit(0x41,0x89,0xd0,0x8d,0x50,1)
      call('byteMid')
    },
    webViewVersion(){
      const read=Symbol(),finish=Symbol()
      set('rcx',520);set('rdx',2);crt('calloc');save(b,'rax')
      for(const hive of [0x80000002,0x80000001]){
        set('rax',1040);save(c,'rax')
        emit(0x48,0x8d,0x44,0x24,c);save(48,'rax')
        load('rax',b);save(40,'rax');set('rax',0);save(32,'rax')
        emit(0x48,0xc7,0xc1);int32(hive)
        loadWide(webViewKey,'rdx');loadWide('EBWebView','r8');set('r9',0x10020006)
        callImport('ADVAPI32.dll','RegGetValueW')
        emit(0x85,0xc0);branch('eq',read)
      }
      loadManaged('');jump(finish)
      mark(read)
      load('rcx',b);set('rdx',92);crt('wcsrchr')
      load('rcx',b)
      emit(0x48,0x8d,0x50,2,0x48,0x85,0xc0,0x48,0x0f,0x45,0xca)
      call('dllTextW')
      mark(finish)
      save(c,'rax');load('rcx',b);crt('free');load('rax',c)
    },
    uppercase(){ changeCase(true) },
    lowercase(){ changeCase(false) },
    writeStandard(){
      save(a,'rcx');save(b,'rdx')
      set('rcx',0);crt('fflush')
      load('rcx',a);load('rdx',b)
      emit(0x83,0xf9,2,0x0f,0x94,0xc1,0x0f,0xb6,0xc9,0xff,0xc1)
      emit(0x44,0x8b,0x42,0xfc)
      crt('_write')
      set('rax',0)
    },
    // cncnv：前 64 字节留给八参数 Win32 调用。两个临时缓冲区归本例程所有。
    cnConvert(end) {
      const mode = 64, wide = 72, temp = 80, count = 88, lost = 96, page = 104, result = 112
      const fail = Symbol(), finish = Symbol(), map = Symbol(), target = Symbol(), utf8 = Symbol()
      const when = (n: number, label: symbol) => {
        emit(0x83, 0x7c, 0x24, mode, n)
        branch('eq', label)
      }
      function selectPage(fallback: number, choices: [number, number][]) {
        set('rax', fallback)
        for (const [id, code] of choices) {
          set('rdx', code)
          emit(0x83, 0x7c, 0x24, mode, id, 0x0f, 0x44, 0xc2) // cmove eax, edx
        }
        save(page, 'rax')
      }
      function checkedSize() {
        emit(0x85, 0xc0)
        branch('le', fail)
        save(count, 'rax')
      }
      function encode(unicode: boolean, write: boolean) {
        set('rax', 0)
        save(48, 'rax')
        save(lost, 'rax')
        if (!unicode) emit(0x48, 0x8d, 0x44, 0x24, lost)
        save(56, 'rax')
        if (write) load('rax', unicode ? result : temp)
        else set('rax', 0)
        save(32, 'rax')
        if (write) load('rax', count)
        save(40, 'rax')
        if (unicode) set('rcx', 65001)
        else load('rcx', page)
        set('rdx', unicode ? 0x80 : 0x400) // WC_ERR_INVALID_CHARS / WC_NO_BEST_FIT_CHARS
        load('r8', wide)
        set('r9', -1)
        kernel('WideCharToMultiByte')
        checkedSize()
        emit(0x83, 0x7c, 0x24, lost, 0)
        branch('ne', fail)
      }
      function allocateTemp(width: number) {
        load('rcx', count)
        set('rdx', width)
        crt('calloc')
        emit(0x48, 0x85, 0xc0)
        branch('eq', fail)
        save(temp, 'rax')
      }
      function replaceWide() {
        load('rcx', wide)
        crt('free')
        load('rax', temp)
        save(wide, 'rax')
        set('rax', 0)
        save(temp, 'rax')
      }
      function mapText(write: boolean) {
        set('rcx', 0x0804)
        set('rdx', 0x04000000) // LCMAP_TRADITIONAL_CHINESE
        const ready = Symbol()
        when(1, ready)
        when(4, ready)
        set('rdx', 0x02000000)
        mark(ready)
        load('r8', wide)
        set('r9', -1)
        load('rax', temp)
        save(32, 'rax')
        if (write) load('rax', count)
        save(40, 'rax')
        kernel('LCMapStringW')
        checkedSize()
      }
      save(mode, 'rdx')
      set('rax', 0)
      save(temp, 'rax')
      save(wide, 'rax')
      save(result, 'rax')
      emit(0x83, 0xfa, 1)
      branch('lt', fail)
      emit(0x83, 0xfa, 7)
      branch('gt', fail)
      call('wide')
      save(wide, 'rax')
      emit(0x48, 0x85, 0xc0)
      branch('eq', fail)
      when(3, map)
      when(4, map)
      selectPage(936, [[2, 950], [5, 950], [7, 932]])
      encode(false, false)
      when(1, map)
      when(5, map)
      jump(target)
      mark(map)
      mapText(false)
      allocateTemp(2)
      mapText(true)
      replaceWide()
      when(3, utf8)
      when(4, utf8)
      mark(target)
      selectPage(936, [[1, 950], [6, 932]])
      encode(false, false)
      allocateTemp(1)
      encode(false, true)
      // 目标代码页往返。双字节编码的 UTF-16 单元数不会超过字节数。
      load('rcx', wide)
      crt('free')
      load('rcx', count)
      set('rdx', 2)
      crt('calloc')
      save(wide, 'rax')
      emit(0x48, 0x85, 0xc0)
      branch('eq', fail)
      save(32, 'rax')
      load('rax', count)
      save(40, 'rax')
      load('rcx', page)
      set('rdx', 8)
      load('r8', temp)
      set('r9', -1)
      kernel('MultiByteToWideChar')
      checkedSize()
      mark(utf8)
      encode(true, false)
      emit(0x8d, 0x48, 0xff) // 托管文本长度不含终止符
      call('alloc')
      save(result, 'rax')
      encode(true, true)
      jump(finish)
      mark(fail)
      load('rcx', result)
      call('release')
      loadManaged('')
      save(result, 'rax')
      mark(finish)
      load('rcx', wide)
      crt('free')
      load('rcx', temp)
      crt('free')
      load('rax', result)
    },
    xpStyle(end) {
      const failed = Symbol()
      emit(0x83, 0xf9, 3)
      branch('above', failed)
      save(a, 'rcx')
      set('rax', 8)
      save(b, 'rax')
      emit(0xc7, 0x44, 0x24, b + 4, 4, 0, 0, 0) // ICC_BAR_CLASSES
      emit(0x48, 0x8d, 0x4c, 0x24, b)
      callImport('COMCTL32.dll', 'InitCommonControlsEx')
      emit(0x85, 0xc0)
      branch('eq', failed)
      set('rcx', 0)
      emit(0x83, 0x7c, 0x24, a, 0, 0x0f, 0x95, 0xc1, 0x01, 0xc9) // STAP_ALLOW_CONTROLS
      callImport('UXTHEME.dll', 'SetThemeAppProperties')
      set('rax', 1)
      jump(end)
      mark(failed)
      set('rax', 0)
    },
    narrowInt() {
      const done = Symbol()
      numberBits()
      emit(0x85, 0xd2)
      branch('eq', done)
      // MOVQ xmm0,rax followed by CVTTSD2SI eax,xmm0.
      emit(0x66, 0x48, 0x0f, 0x6e, 0xc0, 0xf2, 0x0f, 0x2c, 0xc0)
      mark(done)
    },
    textLong() {
      emit(0x31,0xd2,0x41,0xb8,10,0,0,0)
      crt('_strtoi64')
      boxNumber()
    },
    toLong() {
      emit(0x48, 0x63, 0xc1)
      boxNumber()
    },
    realToLong() {
      numberBits()
      emit(0x66,0x48,0x0f,0x6e,0xc0,0xf2,0x48,0x0f,0x2c,0xc0)
      boxNumber()
    },
    longToReal() {
      numberBits()
      emit(0xf2,0x48,0x0f,0x2a,0xc0,0x66,0x48,0x0f,0x7e,0xc0)
      boxNumber()
    },
    toReal() {
      emit(0xf2, 0x0f, 0x2a, 0xc1, 0x66, 0x48, 0x0f, 0x7e, 0xc0)
      boxNumber()
    },
    wideText() {
      const real = Symbol(), format = Symbol()
      save(b, 'rdx')
      numberBits()
      save(a, 'rax')
      set('rcx', 48)
      call('alloc')
      save(c, 'rax')
      emit(0x48, 0x89, 0xc1)
      load('r8', a)
      load('rdx', b)
      emit(0x85, 0xd2)
      branch('ne', real)
      loadString('%I64d', 'rdx')
      jump(format)
      mark(real)
      loadString('%.15g', 'rdx')
      emit(0x66, 0x49, 0x0f, 0x6e, 0xd0)
      mark(format)
      crt('sprintf')
      load('rdx', c)
      emit(0x89, 0x42, 0xfc, 0x48, 0x89, 0xd0)
    },
    boxBits() {
      emit(0x48, 0x89, 0xc8)
      boxNumber()
    },
    roundSingle() {
      numberBits()
      emit(0x66, 0x48, 0x0f, 0x6e, 0xc0)
      emit(0xf2, 0x0f, 0x5a, 0xc0, 0xf3, 0x0f, 0x5a, 0xc0) // double -> float -> double
      emit(0x66, 0x48, 0x0f, 0x7e, 0xc0)
      boxNumber()
    },
    wideMath() { wideOp(false) },
    wideCompare() { wideOp(true) },
    matrixSize(end) {
      const bad=Symbol()
      emit(0x85,0xc9)
      branch('lt',bad)
      emit(0x85,0xd2)
      branch('le',bad)
      emit(0x89,0xc8,0x0f,0xaf,0xc2)
      relative(bad,0x0f,0x80)
      emit(0x3d); int32(0xfffffff)
      branch('above',bad)
      jump(end)
      mark(bad)
      error('二维数组维度无效或成员数超出范围')
    },
    tableIndex(end) {
      const bad = Symbol()
      emit(0x85, 0xc9)
      branch('le', bad)
      emit(0x85, 0xd2)
      branch('le', bad)
      emit(0x44, 0x39, 0xc2)
      branch('gt', bad)
      emit(0x8d, 0x41, 0xff, 0x41, 0x0f, 0xaf, 0xc0)
      relative(bad, 0x0f, 0x80)
      emit(0x01, 0xd0)
      relative(end, 0x0f, 0x81)
      mark(bad)
      error('二维数组下标越界')
    },
    setByte(){
      const valid=Symbol(),copy=Symbol(),store=Symbol()
      emit(0xff,0xca,0x3b,0x51,0xfc)
      branch('below',valid)
      error('字节集下标越界')
      mark(valid)
      save(b,'rdx');save(c,'r8')
      // Only the destination variable and its temporary argument own it.
      emit(0x83,0x79,0xf8,2);branch('ne',copy)
      call('retain');jump(store)
      mark(copy)
      set('rdx',1);emit(0x44,0x8b,0x41,0xfc);call('byteMid')
      mark(store)
      load('rdx',b);load('r8',c);emit(0x44,0x88,0x04,0x10)
    },
    byteAt() {
      const valid = Symbol()
      emit(0xff, 0xca, 0x3b, 0x51, 0xfc)
      branch('below', valid)
      error('字节集下标越界')
      mark(valid)
      emit(0x0f, 0xb6, 0x04, 0x11)
    },
    iconvConvert(end) { convertBytes('yc_convert', end) },
    iconvRun(end) { convertBytes('yc_run', end) },
    iconvOpen() { callImport('yc-iconv-v1.dll', 'yc_open') },
    iconvClose() { callImport('yc-iconv-v1.dll', 'yc_close') },
    retain(end) {
      const nonNull = Symbol()
      emit(0x48, 0x89, 0xc8, 0x48, 0x85, 0xc0) // rax = rcx
      branch('ne', nonNull)
      loadManaged('') // 未初始化的变量
      jump(end)
      mark(nonNull)
      emit(0x83, 0x78, 0xf8, 0xff) // cmp [rax-8], -1
      branch('eq', end)
      emit(0xf0, 0xff, 0x40, 0xf8)
    },
    release(end) {
      emit(0x48, 0x85, 0xc9)
      branch('eq', end)
      emit(0x83, 0x79, 0xf8, 0xff)
      branch('eq', end)
      emit(0xf0, 0xff, 0x49, 0xf8) // dec [rcx-8]
      branch('ne', end)
      const free = Symbol()
      emit(0x83, 0x79, 0xfc, 0xff) // 对象的长度标志为 -1，首字段是 DLL 的析构入口
      branch('ne', free)
      save(a, 'rcx')
      emit(0xff, 0x11)
      load('rcx', a)
      mark(free)
      save(a,'rcx')
      kernel('GetProcessHeap')
      load('r8',a)
      emit(0x49,0x83,0xe8,blockAbi.headerSize,0x48,0x89,0xc1,0x31,0xd2)
      kernel('HeapFree')
    },
    releaseArray() {
      save(a, 'rcx')
      save(b, 'rdx')
      const next = Symbol()
      mark(next)
      load('rcx', a)
      emit(0x48, 0x8b, 0x09)
      call('release')
      emit(0x48, 0x83, 0x44, 0x24, a, 8, 0xff, 0x4c, 0x24, b)
      branch('ne', next)
    },
    // rcx 指向描述符，edx 是新长度，r8d 指示保留原数据，r9d 是元素宽度。
    // 调用方已检查固定长度和借用状态。缩短时立即释放尾部，扩容按倍数增长。
    resizeArray(end) {
      const valid = Symbol(), keep = Symbol(), releaseDone = Symbol(), nonEmpty = Symbol()
      const capacityReady = Symbol(), allocated = Symbol(), initialized = Symbol()
      emit(0x81, 0xfa)
      int32(0x0fffffff)
      relative(valid, 0x0f, 0x86) // jbe，负数按无符号比较同时排除
      error('原生运行时：数组成员数超出范围')
      mark(valid)
      save(a, 'rcx')
      save(b, 'rdx')
      save(d, 'r9')
      emit(0x31, 0xc0, 0x45, 0x85, 0xc0)
      branch('eq', keep)
      emit(0x8b, 0x41, 8, 0x39, 0xd0, 0x0f, 0x47, 0xc2) // min(oldLength, newLength)
      mark(keep)
      save(c, 'rax')
      emit(0x41, 0x83, 0xf9, 8)
      branch('ne', releaseDone)
      emit(0x8b, 0x51, 8, 0x29, 0xc2)
      branch('eq', releaseDone)
      emit(0x48, 0x8b, 0x09, 0x48, 0x8d, 0x0c, 0xc1)
      call('releaseArray')
      mark(releaseDone)
      load('rcx', a)
      load('rdx', b)
      emit(0x85, 0xd2)
      branch('ne', nonEmpty)
      emit(0x48, 0x8b, 0x09)
      crt('free')
      load('rcx', a)
      emit(0x31, 0xc0, 0x48, 0x89, 0x01, 0x48, 0x89, 0x41, 8) // 清空指针、长度和容量
      jump(end)
      mark(nonEmpty)
      emit(0x8b, 0x41, 12, 0x39, 0xd0)
      branch('ge', capacityReady)
      // newCapacity = max(newLength, min(2 * capacity + 4, 0x0fffffff))
      emit(0x8d, 0x44, 0x00, 4)
      set('r8', 0x0fffffff)
      emit(0x44, 0x39, 0xc0, 0x41, 0x0f, 0x47, 0xc0, 0x39, 0xd0, 0x0f, 0x42, 0xc2)
      save(e, 'rax')
      load('rdx', d)
      emit(0x0f, 0xaf, 0xd0, 0x48, 0x8b, 0x09)
      crt('realloc')
      emit(0x48, 0x85, 0xc0)
      branch('ne', allocated)
      error('原生运行时：数组内存不足')
      mark(allocated)
      load('rcx', a)
      load('rdx', e)
      emit(0x48, 0x89, 0x01, 0x89, 0x51, 12)
      load('rdx', b)
      mark(capacityReady)
      emit(0x89, 0x51, 8) // 写入新长度
      load('rax', c)
      emit(0x29, 0xc2)
      branch('eq', initialized)
      load('r8', d)
      emit(0x41, 0x0f, 0xaf, 0xc0, 0x44, 0x0f, 0xaf, 0xc2) // eax = 保留字节数，r8d = 新增字节数
      emit(0x48, 0x03, 0x01, 0x48, 0x89, 0xc1, 0x31, 0xd2)
      crt('memset')
      mark(initialized)
    },
    alloc() {
      const failed = Symbol(), ready = Symbol()
      emit(0x89, 0xc9, 0x85, 0xc9) // 仅取低 32 位，最大长度为 INT_MAX
      branch('sign', failed)
      save(a, 'rcx')
      kernel('GetProcessHeap')
      emit(0x48,0x89,0xc1)
      set('rdx',8) // HEAP_ZERO_MEMORY, including two trailing zero bytes
      load('r8',a)
      emit(0x49,0x83,0xc0,blockAbi.headerSize+2)
      kernel('HeapAlloc')
      emit(0x48, 0x85, 0xc0)
      branch('ne', ready)
      mark(failed)
      error('原生运行时：数据长度溢出或内存不足')
      mark(ready)
      load('rcx', a)
      emit(0xc7,0x00); int32(blockAbi.magic)
      emit(0xc7,0x40,4); int32(managedDescriptor)
      emit(0x89,0x48,8,0x48,0x83,0xc0,blockAbi.headerSize)
      emit(0xc7,0x40,0xf8,1,0,0,0,0x89,0x48,0xfc)
    },
    byteLength() {
      emit(0x8b, 0x41, 0xfc)
    },
    blank() {
      emit(0x31, 0xc0, 0x85, 0xc9, 0x0f, 0x48, 0xc8) // max(0, ecx)
      call('alloc')
    },
    integerBytes() {
      save(a, 'rcx')
      set('rcx', 4)
      call('alloc')
      load('rcx', a)
      emit(0x89, 0x08)
    },
    byteMid(end) {
      const empty = Symbol()
      emit(0x45, 0x85, 0xc0)
      branch('le', empty)
      clampPosition()
      emit(0x8b, 0x41, 0xfc, 0x29, 0xd0)
      branch('le', empty)
      emit(0x44, 0x39, 0xc0, 0x41, 0x0f, 0x47, 0xc0) // min(剩余字节数, count)
      emit(0x48, 0x01, 0xd1)
      save(a, 'rcx')
      emit(0x89, 0xc1)
      call('alloc')
      load('rdx', a)
      emit(0x48, 0x89, 0xc1, 0x44, 0x8b, 0x40, 0xfc)
      crt('memcpy')
      jump(end)
      mark(empty)
      loadManaged('')
    },
    byteRight() {
      emit(0x41, 0x89, 0xd0, 0x8b, 0x51, 0xfc, 0x44, 0x29, 0xc2, 0xff, 0xc2)
      call('byteMid')
    },
    readByte(end) { readInteger(1, end) },
    readShort(end) { readInteger(2, end) },
    readInt(end) { readInteger(4, end) },
    readLong() {
      const done=Symbol()
      readInteger(8,done)
      mark(done)
      boxNumber()
    },
    concat() {
      save(a, 'rcx')
      save(b, 'rdx')
      emit(0x8b, 0x49, 0xfc, 0x03, 0x4a, 0xfc) // ecx = len(a) + len(b)
      call('alloc')
      save(c, 'rax')
      load('rdx', a)
      emit(0x48, 0x89, 0xc1, 0x44, 0x8b, 0x42, 0xfc)
      crt('memcpy')
      load('rcx', a)
      load('rdx', b)
      emit(0x8b, 0x49, 0xfc, 0x48, 0x01, 0xc1, 0x44, 0x8b, 0x42, 0xfc)
      crt('memcpy')
      load('rax', c)
    },
    equal(end) {
      emit(0x31, 0xc0, 0x44, 0x8b, 0x41, 0xfc, 0x44, 0x3b, 0x42, 0xfc)
      branch('ne', end)
      crt('memcmp')
      emit(0x85, 0xc0, 0x0f, 0x94, 0xc0, 0x0f, 0xb6, 0xc0)
    },
    print() {
      // 与 printf 写出的前缀和数字保持顺序。按长度输出，文本中的 0 不截断后续字节。
      save(a, 'rcx')
      set('rcx', 0)
      crt('fflush')
      load('rdx', a)
      emit(0x44, 0x8b, 0x42, 0xfc)
      set('rcx', 1)
      crt('_write')
    },
    integerText() {
      save(a, 'rcx')
      set('rcx', 11)
      call('alloc')
      save(b, 'rax')
      load('rcx', a)
      load('rdx', b)
      set('r8', 10)
      crt('_itoa')
      load('rcx', b)
      crt('strlen')
      load('rdx', b)
      emit(0x89, 0x42, 0xfc, 0x48, 0x89, 0xd0)
    },
    booleanText(end) {
      loadManaged('假')
      emit(0x85, 0xc9)
      branch('eq', end)
      loadManaged('真')
    },
    // 输入在进入文本域时验证 UTF-8，以下扫描器只处理合法序列。
    decode(end) {
      const valid = Symbol(), validate = Symbol(), whole = Symbol()
      save(a, 'rcx')
      // The text domain ends at the first NUL. Bound the scan by the byte
      // vector length, then validate only the prefix and leave the input intact.
      emit(0x44, 0x8b, 0x41, 0xfc)
      set('rdx', 0)
      crt('memchr')
      load('r8', a)
      emit(0x45, 0x8b, 0x48, 0xfc, 0x48, 0x85, 0xc0)
      branch('eq', validate)
      emit(0x4c, 0x29, 0xc0, 0x41, 0x89, 0xc1) // r9d = first NUL - data
      mark(validate)
      save(b, 'r9')
      emit(0x45, 0x85, 0xc9)
      branch('eq', valid)
      emit(0x31, 0xc0)
      save(32, 'rax')
      save(40, 'rax')
      set('rcx', 65001)
      set('rdx', 8) // MB_ERR_INVALID_CHARS
      kernel('MultiByteToWideChar')
      emit(0x85, 0xc0)
      branch('ne', valid)
      error('原生运行时：字节集不是有效的 UTF-8 文本')
      mark(valid)
      load('rdx', a)
      load('rcx', b)
      emit(0x3b, 0x4a, 0xfc)
      branch('eq', whole)
      call('alloc')
      load('rdx', a)
      load('r8', b)
      emit(0x48, 0x89, 0xc1)
      crt('memcpy')
      jump(end)
      mark(whole)
      load('rcx', a)
      call('retain')
    },
    length() {
      emit(0x8b, 0x51, 0xfc)
      emitUtfCount(false, emit, mark, (target, cc) => relative(target, 0x0f, cc))
    },
    // edx 为零基码点位置，返回字节偏移。前后查找均停在码点边界。
    // 词法扫描通常前进一位或回看刚读过的记号，复用堆对象的游标以避免重复遍历前缀。
    offset(end) {
      const reset = Symbol(), forward = Symbol(), advance = Symbol(), back = Symbol(), done = Symbol()
      function skipContinuation(loop: symbol): void {
        // (data[eax] & 0xc0) == 0x80
        emit(0x44, 0x8a, 0x14, 0x01, 0x41, 0x80, 0xe2, 0xc0, 0x41, 0x80, 0xfa, 0x80)
        branch('eq', loop)
      }
      emit(0x44, 0x8b, 0x41, 0xfc, 0x83, 0x79, 0xf8, 0xff) // r8d = 字节长度
      branch('eq', reset)
      emit(0x44, 0x8b, 0x49, 0xf0, 0x8b, 0x41, 0xf4) // r9d = 已跳过码点，eax = 字节偏移
      emit(0x44, 0x39, 0xca)
      branch('ge', forward)
      emit(0x45, 0x89, 0xca, 0x41, 0xd1, 0xea, 0x44, 0x39, 0xd2) // 目标更接近开头时重置
      branch('lt', reset)
      mark(back)
      emit(0xff, 0xc8)
      skipContinuation(back)
      emit(0x41, 0xff, 0xc9, 0x44, 0x39, 0xca)
      branch('lt', back)
      jump(done)
      mark(reset)
      emit(0x31, 0xc0, 0x45, 0x31, 0xc9)
      mark(forward)
      emit(0x44, 0x39, 0xc0)
      branch('eq', done)
      emit(0x44, 0x39, 0xca)
      branch('le', done)
      emit(0x41, 0xff, 0xc1)
      mark(advance)
      emit(0xff, 0xc0, 0x44, 0x39, 0xc0)
      branch('eq', done)
      skipContinuation(advance)
      jump(forward)
      mark(done)
      emit(0x83, 0x79, 0xf8, 0xff)
      branch('eq', end)
      emit(0x44, 0x89, 0x49, 0xf0, 0x89, 0x41, 0xf4)
    },
    codePoint(end) {
      const two = Symbol(), three = Symbol(), valid = Symbol()
      save(a, 'rcx')
      clampPosition()
      call('offset')
      load('rcx', a)
      emit(0x3b, 0x41, 0xfc)
      branch('below', valid)
      emit(0x31, 0xc0)
      jump(end)
      mark(valid)
      emit(0x48, 0x01, 0xc1, 0x0f, 0xb6, 0x01) // rcx += offset, eax = 首字节
      emit(0x3c, 0x80)
      branch('below', end)
      emit(0x3c, 0xe0)
      branch('below', two)
      emit(0x3c, 0xf0)
      branch('below', three)
      function decodeSequence(length: number): void {
        emit(0x83, 0xe0, 0x7f >> length)
        for (let i = 1; i < length; i++) {
          emit(0xc1, 0xe0, 6, 0x0f, 0xb6, 0x51, i, 0x83, 0xe2, 0x3f, 0x09, 0xd0)
        }
        jump(end)
      }
      decodeSequence(4)
      mark(three)
      decodeSequence(3)
      mark(two)
      decodeSequence(2)
    },
    character(end) {
      const invalid = Symbol(), valid = Symbol()
      save(a, 'rcx')
      // Like the x86 character constructor, code zero produces an empty
      // string. Other text operations still preserve embedded NUL bytes.
      emit(0x85, 0xc9)
      branch('eq', invalid)
      emit(0x81, 0xf9)
      int32(0x10ffff)
      branch('above', invalid) // 同时排除负数
      emit(0x81, 0xf9)
      int32(0xd800)
      branch('below', valid)
      emit(0x81, 0xf9)
      int32(0xdfff)
      branch('above', valid)
      mark(invalid)
      loadManaged('')
      jump(end)
      mark(valid)
      for (const [index, limit] of [0x7f, 0x7ff, 0xffff, 0x10ffff].entries()) {
        const next = Symbol()
        emit(0x81, 0xf9)
        int32(limit)
        branch('above', next)
        set('rcx', index + 1)
        call('alloc')
        load('rcx', a)
        for (let i = index; i > 0; i--) {
          emit(0x89, 0xca, 0x80, 0xe2, 0x3f, 0x80, 0xca, 0x80, 0x88, 0x50, i)
          emit(0xc1, 0xe9, 6)
        }
        emit(0x80, 0xc9, [0, 0xc0, 0xe0, 0xf0][index], 0x88, 0x08)
        jump(end)
        mark(next)
      }
    },
    mid(end) {
      const nonEmpty = Symbol(), noOverflow = Symbol()
      emit(0x45, 0x85, 0xc0)
      branch('gt', nonEmpty)
      loadManaged('')
      jump(end)
      mark(nonEmpty)
      if (legacySlice) {
        // 导入工程保持易语言原语义：起始位置 0 或负数时返回空文本，而不是从首位截取。
        const positive = Symbol()
        emit(0x85, 0xd2)
        branch('gt', positive)
        loadManaged('')
        jump(end)
        mark(positive)
      }
      // For a slice contained in a full ASCII prefix, byte and code-point
      // positions agree. Guard both the vector load and position arithmetic.
      const unicode = Symbol()
      emit(0x83,0x79,0xfc,16)
      branch('lt',unicode)
      emit(0x83,0xfa,16)
      relative(unicode,0x0f,0x87) // unsigned: negative positions use clampPosition
      emit(0x85,0xd2)
      branch('eq',unicode)
      emit(0xb8,17,0,0,0,0x29,0xd0,0x41,0x39,0xc0)
      branch('gt',unicode)
      emit(0xf3,0x0f,0x6f,0x01,0x66,0x0f,0xd7,0xc0,0x85,0xc0)
      branch('ne',unicode)
      call('byteMid')
      jump(end)
      mark(unicode)
      save(a, 'rcx')
      clampPosition()
      save(b, 'rdx')
      save(c, 'r8')
      call('offset')
      save(d, 'rax')
      load('rdx', b)
      load('r8', c)
      emit(0x44, 0x01, 0xc2) // 起始码点偏移 + 长度
      relative(noOverflow, 0x0f, 0x81)
      set('rdx', 0x7fffffff)
      mark(noOverflow)
      load('rcx', a)
      call('offset')
      load('rdx', d)
      emit(0x29, 0xd0, 0x89, 0xc1)
      call('alloc')
      load('rdx', a)
      load('r8', d)
      emit(0x4c, 0x01, 0xc2, 0x48, 0x89, 0xc1, 0x44, 0x8b, 0x40, 0xfc)
      crt('memcpy')
    },
    right(end) {
      const positive = Symbol()
      emit(0x85, 0xd2)
      branch('gt', positive)
      loadManaged('')
      jump(end)
      mark(positive)
      save(a, 'rcx')
      save(b, 'rdx')
      call('length')
      load('rcx', a)
      load('r8', b)
      emit(0x44, 0x29, 0xc0, 0x8d, 0x50, 0)
      call('mid')
    },
    find(end) {
      const next = Symbol(), match = Symbol(), absent = Symbol()
      set('rax', 1)
      emit(0x83, 0x7a, 0xfc, 0)
      branch('eq', end)
      save(a, 'rcx')
      save(b, 'rdx')
      emit(0x8b, 0x41, 0xfc, 0x2b, 0x42, 0xfc)
      branch('sign', absent)
      save(c, 'rax') // 最后一个可能匹配的起点
      emit(0x44, 0x89, 0xc2)
      clampPosition()
      call('offset')
      mark(next)
      load('r8', c)
      emit(0x41, 0x29, 0xc0) // last start - byte offset
      branch('below', absent)
      emit(0x41, 0xff, 0xc0)
      load('rcx', a)
      emit(0x48, 0x01, 0xc1)
      load('rdx', b)
      emit(0x0f, 0xb6, 0x12, 0x80, 0xfa, 0xc0)
      branch('lt', absent) // a continuation byte cannot start a match
      crt('memchr')
      emit(0x48, 0x85, 0xc0)
      branch('eq', absent)
      save(e, 'rax')
      emit(0x48, 0x89, 0xc1)
      load('rdx', b)
      emit(0x44, 0x8b, 0x42, 0xfc)
      crt('memcmp')
      emit(0x85, 0xc0)
      branch('eq', match)
      load('rax', e)
      load('rcx', a)
      emit(0x48, 0x29, 0xc8, 0xff, 0xc0)
      jump(next)
      mark(match)
      load('rcx', a)
      load('rdx', e)
      emit(0x48, 0x29, 0xca)
      emitUtfCount(false, emit, mark, (target, cc) => relative(target, 0x0f, cc))
      emit(0xff, 0xc0)
      jump(end)
      mark(absent)
      set('rax', -1)
    },
    // 从 UTF-8 转为 UTF-16。返回缓冲区由调用方释放。
    dllTextA(end) { emitdllTextA(end, 0) },
    gbkText(end) { emitdllTextA(end, 936) },
    dllTextW(end) {
      const empty = Symbol(), failed = Symbol()
      emit(0x48,0x85,0xc9)
      branch('eq',empty)
      save(c,'rcx')
      kernel('lstrlenW')
      emit(0x85,0xc0)
      branch('eq',empty)
      save(d,'rax')
      finishWide(end,failed,false)
      mark(failed)
      error('DLL 返回宽文本转换失败')
      mark(empty)
      set('rcx',0)
      call('alloc')
    },
    dllAnsi(end) { emitdllAnsi(end, 0) },
    gbkAnsi(end) { emitdllAnsi(end, 936) },
    wide(end) {
      const failed = Symbol(), allocate = Symbol()
      save(a, 'rcx')
      emit(0x44, 0x8b, 0x41, 0xfc, 0x45, 0x85, 0xc0)
      branch('eq', allocate)
      set('rdx', 0)
      crt('memchr') // 不能让嵌入的 0 截断文件名或控件内容
      emit(0x48, 0x85, 0xc0)
      branch('ne', failed)
      mark(allocate)
      load('rcx', a)
      emit(0x8b, 0x49, 0xfc, 0x48, 0xff, 0xc1)
      set('rdx', 2)
      crt('calloc')
      emit(0x48, 0x85, 0xc0)
      branch('eq', failed)
      save(c, 'rax')
      save(32, 'rax')
      load('r8', a)
      emit(0x45, 0x8b, 0x48, 0xfc, 0x45, 0x85, 0xc9)
      branch('eq', end)
      save(40, 'r9')
      set('rcx', 65001)
      set('rdx', 8)
      kernel('MultiByteToWideChar')
      emit(0x85, 0xc0)
      load('rax', c)
      branch('ne', end)
      load('rcx', c)
      crt('free')
      mark(failed)
      emit(0x31, 0xc0)
    },
    open(end) {
      save(b, 'rdx')
      call('wide')
      emit(0x48, 0x85, 0xc0)
      branch('eq', end)
      save(c, 'rax')
      load('rcx', c)
      load('rdx', b)
      crt('_wfopen')
      save(d, 'rax')
      load('rcx', c)
      crt('free')
      load('rax', d)
    },
    // rcx 为窗体，edx 为控件 ID，r8 为移交给本例程的文本引用。
    writeControl(end) {
      const failed = Symbol()
      save(a, 'rcx')
      save(b, 'rdx')
      save(c, 'r8')
      emit(0x4c, 0x89, 0xc1)
      call('wide')
      save(d, 'rax')
      load('rcx', c)
      call('release')
      load('r8', d)
      emit(0x4d, 0x85, 0xc0)
      branch('eq', failed)
      load('rcx', a)
      load('rdx', b)
      callImport('USER32.dll', 'SetDlgItemTextW')
      save(e, 'rax')
      load('rcx', d)
      crt('free')
      load('rax', e)
      emit(0x85, 0xc0)
      branch('ne', end)
      mark(failed)
      error('原生运行时：无法写入控件文本')
    },
    readControl(end) {
      const empty = Symbol(), failed = Symbol()
      callImport('USER32.dll', 'GetDlgItem')
      save(a, 'rax')
      load('rcx', a)
      callImport('USER32.dll', 'GetWindowTextLengthW')
      emit(0x85, 0xc0)
      branch('le', empty)
      emit(0x8d, 0x48, 1)
      save(b, 'rcx')
      set('rdx', 2)
      crt('calloc')
      emit(0x48, 0x85, 0xc0)
      branch('eq', failed)
      save(c, 'rax')
      load('rcx', a)
      load('rdx', c)
      load('r8', b)
      callImport('USER32.dll', 'GetWindowTextW')
      save(d, 'rax')
      finishWide(end, failed)
      mark(failed)
      error('原生运行时：无法读取控件文本')
      mark(empty)
      loadManaged('')
    },
    exitProcess() {
      emit(0x31,0xc9)
      callImport('KERNEL32.dll','ExitProcess')
    },
    closeForm() {
      set('rdx', 16)
      set('r8', 0)
      set('r9', 0)
      callImport('USER32.dll', 'PostMessageW')
    },
    arrayDataPointer(){
      // Return null for an empty descriptor even when capacity is retained.
      emit(0x31,0xc0,0x83,0x79,8,0,0x48,0x0f,0x45,0x01)
      boxNumber()
    },
    // sdk/native/bridge.hpp Box.pointer points at Value, whose first field is VARIANT.
    automationPointer(){
      emit(0x31,0xc0,0x48,0x85,0xc9,0x74,4,0x48,0x8b,0x41,8)
      boxNumber()
    },
    slotPointer(){emit(0x48,0x89,0xc8);boxNumber()},
    // rcx = address of slot, edx = 8 for boxed scalars, 0 for variable-length data.
    // Never hand out a read-only literal or a buffer shared with another value.
    privatePayload(end){
      const allocate=Symbol(), copy=Symbol(), ready=Symbol()
      save(b,'rcx')
      emit(0x48,0x8b,0x01,0x48,0x85,0xc0)
      branch('eq',allocate)
      emit(0x8b,0x48,0xfc,0x85,0xc9)
      branch('eq',allocate)
      emit(0x83,0x78,0xf8,1)
      branch('eq',end)
      save(c,'rcx')
      jump(copy)
      mark(allocate)
      const number = Symbol()
      emit(0x85,0xd2)
      branch('ne',number)
      // Canonicalize empty strings and byte sets before exposing either address.
      load('rcx',b)
      emit(0x48,0x8b,0x09)
      call('release')
      load('rcx',b)
      emit(0x31,0xc0,0x48,0x89,0x01)
      jump(end)
      mark(number)
      emit(0x31,0xc0)
      set('rcx',8)
      save(c,'rax')
      mark(copy)
      save(d,'rax')
      call('alloc')
      save(e,'rax')
      load('r8',c)
      emit(0x4d,0x85,0xc0)
      branch('eq',ready)
      emit(0x48,0x89,0xc1)
      load('rdx',d)
      crt('memcpy')
      mark(ready)
      load('rcx',b)
      emit(0x48,0x8b,0x09)
      call('release')
      load('rax',e)
      load('rcx',b)
      emit(0x48,0x89,0x01)
    },
    copyText(end) {
      const nonEmpty = Symbol()
      emit(0x48, 0x85, 0xc9)
      branch('ne', nonEmpty)
      loadManaged('')
      jump(end)
      mark(nonEmpty)
      save(b, 'rcx')
      emit(0x8b, 0x49, 0xfc)
      save(c, 'rcx')
      call('alloc')
      load('rdx', b)
      load('r8', c)
      emit(0x48, 0x89, 0xc1)
      crt('memcpy')
    },
    copyWide(){
      const zero=Symbol()
      emit(0x31,0xc0,0x48,0x85,0xc9)
      branch('eq',zero)
      numberBits()
      mark(zero)
      boxNumber()
    },
    storeWide(){
      // Store into the same cell even when the right hand side is a literal.
      save(a,'rdx')
      set('rdx',8)
      call('privatePayload')
      load('rcx',a)
      const zero=Symbol()
      emit(0x31,0xd2,0x48,0x85,0xc9)
      branch('eq',zero)
      emit(0x83,0x79,0xfc,8)
      branch('ne',zero)
      emit(0x48,0x8b,0x11)
      mark(zero)
      emit(0x48,0x89,0x10)
      call('release')
    },
    // A single passed by value arrives in an eight-byte arithmetic box.
    // Materialize its writable four-byte cell once and widen only on load.
    singleCell(end){
      const make=Symbol(), write=Symbol()
      save(a,'rcx')
      emit(0x48,0x8b,0x01,0x48,0x85,0xc0)
      branch('eq',make)
      emit(0x83,0x78,0xfc,4)
      branch('eq',end)
      mark(make)
      save(b,'rax')
      set('rcx',4);call('alloc')
      save(c,'rax');load('rcx',b)
      emit(0x48,0x85,0xc9)
      branch('eq',write)
      emit(0x83,0x79,0xfc,8)
      branch('ne',write)
      emit(0xf2,0x0f,0x5a,0x01,0xf3,0x0f,0x11,0x00)
      mark(write)
      call('release')
      load('rax',c);load('rcx',a)
      emit(0x48,0x89,0x01)
    },
    loadSingle(end){
      const ordinary=Symbol()
      emit(0x48,0x85,0xc9)
      branch('eq',ordinary)
      emit(0x83,0x79,0xfc,4)
      branch('ne',ordinary)
      emit(0xf3,0x0f,0x5a,0x01,0x66,0x48,0x0f,0x7e,0xc0)
      boxNumber();jump(end)
      mark(ordinary);call('copyWide')
    },
    storeSingle(){
      save(a,'rdx')
      call('singleCell')
      load('rcx',a)
      emit(0xf2,0x0f,0x5a,0x01,0xf3,0x0f,0x11,0x00)
      call('release')
    },
    singlePointer(){call('singleCell');boxNumber()},
    numberPointer(){set('rdx',8);call('privatePayload');boxNumber()},
    bufferSlot(){save(b,'rcx');set('rdx',0);call('privatePayload');load('rax',b);boxNumber()},
    normalizeBuffer(){set('rdx',0);call('privatePayload')},
    bufferPointer(){call('normalizeBuffer');boxNumber()},
    perfCount(){counter('QueryPerformanceCounter')},
    perfFrequency(){counter('QueryPerformanceFrequency')},
    cpuName(){cpu(false)},
    cpuVendor(){cpu(true)},
    cpuFeature(){kernel('IsProcessorFeaturePresent')},
    swap16(){emit(0x89,0xc8,0x66,0xc1,0xc0,8,0x0f,0xbf,0xc0)},
    swap32(){emit(0x89,0xc8,0x0f,0xc8)},
    swap64(){numberBits();emit(0x48,0x0f,0xc8);boxNumber()},
    timestampCounter() {
      emit(0x0f, 0x31, 0x48, 0xc1, 0xe2, 32, 0x48, 0x09, 0xd0) // combine EDX:EAX
      boxNumber()
    },
    tick() { kernel('GetTickCount') },
    removeFile(end) {
      call('wide')
      emit(0x48, 0x85, 0xc0)
      branch('eq', end)
      save(a, 'rax')
      load('rcx', a)
      kernel('DeleteFileW')
      save(b, 'rax')
      load('rcx', a)
      crt('free')
      load('rax', b)
    },
    directory(end) {
      const failure = Symbol()
      set('rcx', 32768)
      set('rdx', 2)
      crt('calloc')
      emit(0x48, 0x85, 0xc0)
      branch('eq', failure)
      save(c, 'rax')
      set('rcx', 0)
      load('rdx', c)
      set('r8', 32768)
      kernel('GetModuleFileNameW')
      emit(0x85, 0xc0)
      branch('eq', failure)
      load('rcx', c)
      set('rdx', 92)
      crt('wcsrchr')
      emit(0x48, 0x85, 0xc0)
      branch('eq', failure)
      load('rdx', c)
      emit(0x48, 0x29, 0xd0, 0x48, 0xd1, 0xe8)
      save(d, 'rax')
      finishWide(end, failure)
      mark(failure)
      error('原生运行时：无法取得程序目录')
    },
    exists(end) {
      call('wide')
      emit(0x48, 0x85, 0xc0)
      branch('eq', end)
      save(a, 'rax')
      load('rcx', a)
      kernel('GetFileAttributesW')
      save(b, 'rax')
      load('rcx', a)
      crt('free')
      load('rax', b)
      // INVALID_FILE_ATTRIBUTES 和目录都包含 FILE_ATTRIBUTE_DIRECTORY。
      emit(0xa8, 0x10, 0x0f, 0x94, 0xc0, 0x0f, 0xb6, 0xc0)
    },
    readFile(end) {
      const failed = Symbol(), close = Symbol(), discard = Symbol()
      loadWide('rb', 'rdx')
      call('open')
      emit(0x48, 0x85, 0xc0)
      branch('eq', failed)
      save(a, 'rax')
      load('rcx', a)
      crt('_fileno')
      emit(0x89, 0xc1)
      crt('_filelengthi64')
      emit(0x48, 0x3d)
      int32(0x7fffffff)
      branch('above', close) // 包括 -1
      save(b, 'rax')
      load('rcx', b)
      call('alloc')
      save(c, 'rax')
      load('rcx', c)
      set('rdx', 1)
      load('r8', b)
      load('r9', a)
      crt('fread')
      save(d, 'rax')
      load('rcx', a)
      crt('fclose')
      emit(0x85, 0xc0)
      branch('ne', discard)
      load('rdx', d)
      load('rax', c)
      emit(0x3b, 0x50, 0xfc)
      branch('eq', end)
      mark(discard)
      load('rcx', c)
      call('release')
      jump(failed)
      mark(close)
      load('rcx', a)
      crt('fclose')
      mark(failed)
      loadManaged('')
    },
    writeFile(end) {
      save(b, 'rdx')
      loadWide('wb', 'rdx')
      call('open')
      emit(0x48, 0x85, 0xc0)
      branch('eq', end)
      save(a, 'rax')
      load('rcx', b)
      set('rdx', 1)
      emit(0x44, 0x8b, 0x41, 0xfc)
      load('r9', a)
      crt('fwrite')
      save(c, 'rax')
      load('rcx', a)
      crt('fclose')
      emit(0x85, 0xc0, 0x0f, 0x94, 0xc0, 0x0f, 0xb6, 0xc0)
      load('rcx', b)
      load('rdx', c)
      emit(0x3b, 0x51, 0xfc, 0x0f, 0x94, 0xc2, 0x20, 0xd0)
    },
  }

  // 宽数值使用八字节托管载荷，未初始化的空载荷按零读取。
  function finishWide(end: symbol, failed: symbol, owned = true) {
    // UTF-16 单元最多占 3 字节，先查询实际字节数再分配 UTF-8。
    // WideCharToMultiByte 的第 7、8 个参数还需要 48、56 两个栈位置。
    function convert(measure: boolean): void {
      set('rcx', 65001)
      set('rdx', 0x80) // WC_ERR_INVALID_CHARS
      load('r8', c)
      load('r9', d)
      set('rax', 0)
      save(48, 'rax')
      save(56, 'rax')
      if (measure) {
        save(32, 'rax')
        save(40, 'rax')
      } else {
        load('rax', e)
        save(32, 'rax')
        emit(0x8b, 0x40, 0xfc)
        save(40, 'rax')
      }
      kernel('WideCharToMultiByte')
      emit(0x85, 0xc0)
      branch('eq', failed)
    }
    convert(true)
    emit(0x89, 0xc1)
    call('alloc')
    save(e, 'rax')
    convert(false)
    if (owned) {
      load('rcx', c)
      crt('free')
    }
    load('rax', e)
    jump(end)
  }
  function numberBits() {
    const empty = Symbol()
    emit(0x31, 0xc0, 0x83, 0x79, 0xfc, 8)
    branch('ne', empty)
    emit(0x48, 0x8b, 0x01)
    mark(empty)
  }
  function counter(api:string){
    set('rcx',8);call('alloc');save(a,'rax')
    load('rcx',a);kernel(api);load('rax',a)
  }
  function cpu(vendor:boolean){
    set('rcx',vendor?12:48);call('alloc');save(a,'rax')
    emitCpuInfo(emit,true,vendor)
    load('rcx',a);crt('strlen');load('rdx',a)
    emit(0x89,0x42,0xfc,0x48,0x89,0xd0)
  }
  function boxNumber() {
    save(a, 'rax')
    set('rcx', 8)
    call('alloc')
    load('rdx', a)
    emit(0x48, 0x89, 0x10)
  }
  function wideOp(compare: boolean) {
    numberBits()
    save(b, 'rax')
    emit(0x48, 0x89, 0xd1)
    numberBits()
    emit(0x48, 0x89, 0xc2)
    load('rax', b)
    const real = Symbol(), done = Symbol()
    emit(0x45, 0x85, 0xc9)
    branch('ne', real)
    for (const fp of [false, true]) {
      if (fp) {
        mark(real)
        emit(0x66, 0x48, 0x0f, 0x6e, 0xc0, 0x66, 0x48, 0x0f, 0x6e, 0xca)
      }
      const codes = fp ? [0x94, 0x95, 0x92, 0x96, 0x97, 0x93] : [0x94, 0x95, 0x9c, 0x9e, 0x9f, 0x9d]
      for (let i = 0; i < (compare ? 6 : 5); i++) {
        const next = Symbol()
        emit(0x41, 0x83, 0xf8, i)
        branch('ne', next)
        if (compare) {
          if (fp) emit(0x66, 0x0f, 0x2e, 0xc1)
          else emit(0x48, 0x39, 0xd0)
          emit(0x0f, codes[i], 0xc0)
          if (fp) {
            emit(0x0f, i === 1 ? 0x9a : 0x9b, 0xc1, i === 1 ? 0x08 : 0x20, 0xc8)
          }
          emit(0x0f, 0xb6, 0xc0)
        } else if (fp) {
          if (i === 4) crt('fmod')
          else emit(0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][i], 0xc1)
          emit(0x66, 0x48, 0x0f, 0x7e, 0xc0)
        } else if (i === 2) emit(0x48, 0x0f, 0xaf, 0xc2)
        else if (i < 2) emit(0x48, i === 0 ? 0x01 : 0x29, 0xd0)
        else {
          const valid=Symbol(), divide=Symbol()
          emit(0x48,0x85,0xd2)
          branch('ne',valid)
          error('长整数型除数不能为 0')
          mark(valid)
          // Special-case -1 to avoid IDIV overflow for INT64_MIN.
          emit(0x48,0x83,0xfa,0xff)
          branch('ne',divide)
          if(i===3)emit(0x48,0xf7,0xd8)
          else emit(0x31,0xc0)
          jump(done)
          mark(divide)
          emit(0x48,0x89,0xd1,0x48,0x99,0x48,0xf7,0xf9)
          if(i===4)emit(0x48,0x89,0xd0)
        }
        jump(done)
        mark(next)
      }
    }
    mark(done)
    if (!compare) boxNumber()
  }

  function convertBytes(name: string, end: symbol) {
    const ready = Symbol()
    callImport('yc-iconv-v1.dll', name)
    emit(0x48, 0x85, 0xc0)
    branch('ne', ready)
    error('编码转换结果过大')
    mark(ready)
    save(a, 'rax')
    emit(0x8b, 0x48, 8) // Result.length
    call('alloc')
    load('rdx', a)
    emit(0x44, 0x8b, 0x42, 8, 0x45, 0x85, 0xc0)
    branch('eq', end)
    emit(0x48, 0x8b, 0x12, 0x48, 0x89, 0xc1)
    crt('memcpy') // 返回目标指针，不跨 CRT 释放对象
  }

  // 取字节集数据使用一基索引。第三个实参是可写变量时，r8 指向待更新的索引。
  function readInteger(width: 1 | 2 | 4 | 8, end: symbol): void {
    const ready = Symbol(), done = Symbol(), write = Symbol()
    emit(0x4d, 0x85, 0xc0)
    branch('eq', ready)
    emit(0x41, 0x8b, 0x10)
    mark(ready)
    clampPosition()
    set('r9', -1)
    emit(0x44, 0x8b, 0x51, 0xfc, 0x41, 0x29, 0xd2, 0x41, 0x83, 0xfa, width)
    branch('lt', done) // 剩余字节不足，返回 0，游标移至末尾
    if (width === 1) emit(0x0f, 0xb6, 0x04, 0x11)
    else if (width === 2) emit(0x0f, 0xbf, 0x04, 0x11)
    else if(width===8)emit(0x48,0x8b,0x04,0x11)
    else emit(0x8b, 0x04, 0x11)
    branch('eq', done)
    emit(0x44, 0x8d, 0x4a, width + 1)
    mark(done)
    emit(0x4d, 0x85, 0xc0)
    branch('ne', write)
    jump(end)
    mark(write)
    emit(0x45, 0x89, 0x08)
  }

  function clampPosition(): void {
    // 一基位置转零基，包含 INT_MIN 在内的所有非正位置都从头开始。
    emit(0x31, 0xc0, 0x85, 0xd2, 0x0f, 0x4e, 0xd0, 0xff, 0xca)
    emit(0x0f, 0x48, 0xd0)
  }

  function emitUsed(): void {
    // 发射某个例程时可能新增依赖。Map 按首次使用顺序遍历，每个例程只生成一次。
    for (const [name, label] of used) {
      mark(label)
      const start = asm.prologue()
      const end = Symbol()
      bodies[name](end)
      mark(end)
      const bytes = name === 'cnConvert' ? 120 : 88
      emit(0x48, 0x83, 0xc4, bytes, 0xc3)
      asm.frame(start, bytes)
    }
  }
  function address(name: 'alloc' | 'release' | 'resizeArray'): void {
    if (!used.has(name)) used.set(name, Symbol(name))
    relative(used.get(name)!, 0x48, 0x8d, 0x05)
  }
  return { call, emitUsed, address }
}
