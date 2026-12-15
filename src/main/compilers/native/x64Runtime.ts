import type { RuntimeOperation } from './ir'
import type { WindowEmitter } from './win32Window'

interface RuntimeEmitter extends WindowEmitter {
  loadManaged: (value: string) => void
  loadString: (value: string, register: 'rcx' | 'rdx') => void
}

type Helper = RuntimeOperation | 'alloc' | 'retain' | 'release' | 'releaseArray' | 'resizeArray' | 'print' | 'offset' | 'open' | 'wide' | 'readControl' | 'writeControl'
type Register = 'rax' | 'rcx' | 'rdx' | 'r8' | 'r9'
const registers = { rax: 0, rcx: 1, rdx: 2, r8: 8, r9: 9 }
const conditions = { eq: 0x84, ne: 0x85, lt: 0x8c, le: 0x8e, ge: 0x8d, gt: 0x8f, below: 0x82, above: 0x87, sign: 0x88 }

/**
 * 单线程不可变对象。rax 指向数据，前 8 字节依次为引用计数和字节数，
 * 末尾另留一个 0。长度不依赖终止符。堆对象另在 -16、-12 保存最近的
 * 码点和字节偏移。静态常量的引用计数为 -1，只有 8 字节头且不可写。
 * 运行时以 Windows x64 ABI 借用输入，返回值交由调用方持有。
 */
export function createRuntime(asm: RuntimeEmitter) {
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

  const bodies: Record<Helper, (end: symbol) => void> = {
    retain(end) {
      const nonNull = Symbol()
      emit(0x48, 0x89, 0xc8, 0x48, 0x85, 0xc0) // rax = rcx
      branch('ne', nonNull)
      loadManaged('') // 未初始化的变量
      jump(end)
      mark(nonNull)
      emit(0x83, 0x78, 0xf8, 0xff) // cmp [rax-8], -1
      branch('eq', end)
      emit(0xff, 0x40, 0xf8)
    },
    release(end) {
      emit(0x48, 0x85, 0xc9)
      branch('eq', end)
      emit(0x83, 0x79, 0xf8, 0xff)
      branch('eq', end)
      emit(0xff, 0x49, 0xf8) // dec [rcx-8]
      branch('ne', end)
      emit(0x48, 0x83, 0xe9, 16)
      crt('free')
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
      emit(0x48, 0x83, 0xc1, 17)
      set('rdx', 1)
      crt('calloc')
      emit(0x48, 0x85, 0xc0)
      branch('ne', ready)
      mark(failed)
      error('原生运行时：数据长度溢出或内存不足')
      mark(ready)
      load('rcx', a)
      emit(0xc7, 0x40, 8, 1, 0, 0, 0, 0x89, 0x48, 12, 0x48, 0x83, 0xc0, 16)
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
    decode() {
      const valid = Symbol()
      save(a, 'rcx')
      emit(0x44, 0x8b, 0x49, 0xfc, 0x45, 0x85, 0xc9)
      branch('eq', valid)
      emit(0x49, 0x89, 0xc8, 0x31, 0xc0)
      save(32, 'rax')
      save(40, 'rax')
      set('rcx', 65001)
      set('rdx', 8) // MB_ERR_INVALID_CHARS
      kernel('MultiByteToWideChar')
      emit(0x85, 0xc0)
      branch('ne', valid)
      error('原生运行时：字节集不是有效的 UTF-8 文本')
      mark(valid)
      load('rcx', a)
      call('retain')
    },
    length(end) {
      const next = Symbol(), skip = Symbol()
      emit(0x31, 0xc0, 0x8b, 0x51, 0xfc) // eax = 0, edx = len
      mark(next)
      emit(0x85, 0xd2)
      branch('eq', end)
      emit(0xff, 0xca, 0x44, 0x8a, 0x04, 0x11) // r8b = [rcx + --edx]
      emit(0x41, 0x80, 0xe0, 0xc0, 0x41, 0x80, 0xf8, 0x80)
      branch('eq', skip)
      emit(0xff, 0xc0)
      mark(skip)
      jump(next)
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
      emit(0x44, 0x29, 0xc0, 0x8d, 0x50, 1)
      call('mid')
    },
    find(end) {
      const next = Symbol(), skip = Symbol(), match = Symbol(), absent = Symbol()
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
      save(d, 'rdx')
      call('offset')
      mark(next)
      load('rcx', c)
      emit(0x39, 0xc8)
      branch('above', absent)
      save(e, 'rax')
      load('rcx', a)
      emit(0x48, 0x01, 0xc1, 0x8a, 0x01, 0x24, 0xc0, 0x3c, 0x80)
      branch('eq', skip)
      emit(0xff, 0x44, 0x24, d)
      load('rdx', b)
      emit(0x44, 0x8b, 0x42, 0xfc)
      crt('memcmp')
      emit(0x85, 0xc0)
      branch('eq', match)
      mark(skip)
      load('rax', e)
      emit(0xff, 0xc0)
      jump(next)
      mark(match)
      load('rax', d)
      jump(end)
      mark(absent)
      set('rax', -1)
    },
    // 从 UTF-8 转为 UTF-16。返回缓冲区由调用方释放。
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
      load('rcx', c)
      crt('free')
      load('rax', e)
      jump(end)
      mark(failed)
      error('原生运行时：无法读取控件文本')
      mark(empty)
      loadManaged('')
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

  // 取字节集数据使用一基索引。第三个实参是可写变量时，r8 指向待更新的索引。
  function readInteger(width: 1 | 2 | 4, end: symbol): void {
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
      emit(0x48, 0x83, 0xc4, 88, 0xc3)
      asm.frame(start, 88)
    }
  }
  return { call, emitUsed }
}
