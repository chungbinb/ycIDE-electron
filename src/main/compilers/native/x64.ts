import { planLongLayouts } from './x64Long'
import { emitLinearLoop } from './linearLoop'
import { checkedSwap } from './checkedSwap'
import { lowerCountedLoop } from './countedLoop'
import { emitDebugProbe } from './debugProbe'
import { adapters } from './bridge'
import { liftCoffCall, type CoffExpression } from './coffExpressions'
import { compareBranch, emitBaseCase } from './callOptimization'
import { borrowText, matchRefill } from './textOptimization'
import { emitRegisterLoop } from './registerLoop'
import { emitImmediate, emitReduction } from './x86Reduction'
import { storedValue, ARRAY_SLOTS, isManaged, slotCount, type NativeArray, type NativeCall, type NativeElement, type NativeProgram, type NativeSlot, type NativeStatement, type NativeValue, type RuntimeCall, type TypedValue } from './ir'
import { createRuntime } from './x64Runtime'
import { emitControlText } from './win32Text'
import { emitWindowHost, emitWin32Window, type WindowEmitter } from './win32Window'
import { fail } from './diagnostic'
import { matchWideElementUpdate, matchWideUpdate, pureIndex, type WideElementUpdate, type WideUpdate } from './wideUpdate'

const compareOpcode = { '==': 0x94, '!=': 0x95, '<': 0x9c, '<=': 0x9e, '>': 0x9f, '>=': 0x9d }
const SHADOW_SPACE = 32
// ECX、EDX、R8D、R9D 对应 mov reg32, [rsp + disp32] 的 ModR/M 字节。
const ARGUMENT_REGISTERS = [0x8c, 0x94, 0x84, 0x8c]
type Label = string | symbol

export function encodeX64(program: NativeProgram, dll = false, projectDir = '') {
  const exports: {name:string;offset:number}[] | undefined = dll ? [] : undefined
  const hiddenArgs = program.window ? 1 : 0
  const code: number[] = []
  const fixups: Array<{ offset: number; label: Label }> = []
  const labels = new Map<Label, number>()
  const frames: Array<{ start: number; end: number; unwind: Buffer }> = []
  const imports: Array<{ offset: number; dll: string; name: string }> = []
  const strings: Array<{ offset: number; value: string; encoding: 'utf8' | 'utf16le' | 'managed' | 'latin1' }> = []
  let staticCount = program.staticCount
  const formSlots=new Map<string,number>()
  const staticRefs: Array<{ offset: number; slot: number }> = []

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

  function patchInt32(offset: number, value: number): void {
    for (let byte = 0; byte < 4; byte++) code[offset + byte] = (value >>> (8 * byte)) & 255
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

  function loadManaged(value: string, binary = false): void {
    code.push(0x48, 0x8d, 0x05)
    strings.push({ offset: code.length, value, encoding: binary ? 'latin1' : 'managed' })
    int32(0)
  }

  function prologue(): number {
    const start = code.length
    code.push(0x48, 0x81, 0xec) // sub rsp, imm32
    int32(0)
    return start
  }

  function frame(start: number, stackBytes: number): void {
    let prefix=0
    if(stackBytes>=4096){
      // Touch each guard page before moving RSP. Only volatile R11 and EAX
      // are used, leaving the four incoming argument registers untouched.
      const probe=[
        0x49,0x89,0xe3,                         // mov r11,rsp
        0xb8,stackBytes>>>12,0,0,0,             // mov eax,page count
        0x49,0x81,0xeb,0,0x10,0,0,              // sub r11,4096
        0x41,0x85,0x03,                         // test [r11],eax
        0xff,0xc8,0x75,0xf2,                    // dec eax; jnz -14
        0x85,0x84,0x24,0,0,0,0,                 // test [rsp-stackBytes],eax
      ]
      prefix=probe.length
      code.splice(start,0,...probe)
      patchInt32(start+prefix-4,-stackBytes)
      for(const list of [fixups,imports,strings,staticRefs]){
        for(let i=list.length-1;i>=0&&list[i].offset>=start;i--)list[i].offset+=prefix
      }
      for(const [label,address] of labels)if(address>start)labels.set(label,address+prefix)
    }
    patchInt32(start + prefix + 3, stackBytes)
    const unwind = stackBytes <= 128
      ? Buffer.from([1, 7, 1, 0, 7, ((stackBytes / 8 - 1) << 4) | 2, 0, 0])
      : Buffer.from([1, 7+prefix, 2, 0, 7+prefix, 1, (stackBytes / 8) & 255, stackBytes >>> 11])
    frames.push({ start, end: code.length, unwind })
  }

  const asm: WindowEmitter = {
    reserve: () => { const slot = staticCount; staticCount += 2; return slot },
    ref(slot:number,...opcode:number[]) {
      code.push(...opcode)
      staticRefs.push({offset:code.length,slot})
      int32(0)
    },
    emit: (...bytes) => { code.push(...bytes) }, int32, relative, mark, callImport, loadWide, prologue, frame,
  }
  const runtime = createRuntime({ ...asm, loadManaged, loadString }, !!program.legacyTextPositions)
  function freeDynamicArray(slot: NativeSlot): void {
    code.push(0x31, 0xd2, 0x45, 0x31, 0xc0, 0x41, 0xb9)
    int32(isManaged(slot.type) ? 8 : 4)
    runtime.call('resizeArray')
  }
  function initStatics() {
    for(const name of program.runtimeInitializers??[]){
      code.push(0x31,0xc9)
      callImport('KERNEL32.dll','GetModuleHandleW')
      code.push(0x48,0x89,0xc1,0xba,1,0,0,0,0x45,0x31,0xc0)
      callImport(name,'$initialize')
    }
    for (const target of program.managedStatics) {
      if(target.initialLength && target.length===0){
        code.push(0x48,0x8d,0x0d)
        staticRefs.push({offset:code.length,slot:target.slot});int32(0)
        code.push(0xba);int32(target.initialLength)
        code.push(0x45,0x31,0xc0,0x41,0xb9);int32(slotCount(target.type!)*4)
        runtime.call('resizeArray')
        if(target.initialDepth){
          code.push(0xb8);int32(target.initialDepth)
          code.push(0x89,0x05)
          staticRefs.push({offset:code.length,slot:target.slot+6});int32(0)
        }
        if(target.initialWidth){
          code.push(0xb8);int32(target.initialWidth)
          code.push(0x89,0x05)
          staticRefs.push({offset:code.length,slot:target.slot+5});int32(0)
        }
      }
      if (!target.objectName || target.length === 0) continue
      const lib = Object.values(adapters).find(l => l.dll === target.objectDll && Object.prototype.hasOwnProperty.call(l.constructors, target.objectName!))
      if (!lib) throw new Error('缺少对象构造器 ' + target.objectName)
      // Construct each fixed array element independently, with a private loop counter.
      if (target.length) {
        code.push(0x48,0x83,0xec,0x40,0xc7,0x44,0x24,56)
        int32(target.length)
      }
      const construct = code.length
      for (const [i, name] of (['alloc', 'release', 'resizeArray'] as const).entries()) {
        runtime.address(name)
        code.push(0x48, 0x89, 0x44, 0x24, 32 + i * 8)
      }
      code.push(0xb9)
      int32(lib.constructors[target.objectName])
      code.push(0x31, 0xd2, 0x4c, 0x8d, 0x44, 0x24, 32)
      callImport(lib.dll, 'yc_invoke')
      if (target.length) {
        code.push(0x48,0x8d,0x0d)
        staticRefs.push({ offset: code.length, slot: target.slot })
        int32(0)
        code.push(0x8b,0x54,0x24,56,0xff,0xca,0x48,0x89,0x04,0xd1,0x89,0x54,0x24,56,0x0f,0x85)
        int32(construct-code.length-4)
        code.push(0x48,0x83,0xc4,0x40)
      } else {
        code.push(0x48, 0x89, 0x05)
        staticRefs.push({ offset: code.length, slot: target.slot })
        int32(0)
      }
    }
  }
  function releaseStatics(): void {
    for (const target of program.managedStatics) {
      const { slot, length } = target
      code.push(0x48, length !== undefined ? 0x8d : 0x8b, 0x0d)
      staticRefs.push({ offset: code.length, slot })
      int32(0)
      if (length === 0) freeDynamicArray(target)
      else if (length) {
        code.push(0xba)
        int32(length)
        runtime.call('releaseArray')
      } else runtime.call('release')
    }
  }
  const once=staticCount+(staticCount&1),initializer=Symbol()
  if (dll) {
    staticCount=once+2
    code.push(0xb8,1,0,0,0,0xc3)
    mark(initializer)
    const start=prologue()
    callImport('COMCTL32.dll','InitCommonControls')
    initStatics()
    if(program.functions.some(f=>f.name===program.entry)){
      code.push(0x31,0xc9)
      relative(program.entry,0xe8)
    }
    code.push(0xb8,1,0,0,0,0x48,0x81,0xc4)
    int32(56)
    code.push(0xc3)
    frame(start,56)
  }
  if (program.window) {
    const symbols = new Set(program.functions.map(fn => fn.name))
    if (dll || program.window.secondary?.length || program.window.usesLoad) {
      // The host owns the message loop and the lifetime of all form instances.
      const {reserve,ref}=asm
      const live = reserve()
      const startup=program.window.loadsFromEntry ? program.entry : undefined
      emitWindowHost(program.window.name,asm,initStatics,releaseStatics,()=>ref(live,0x8b,0x05),startup)
      for (const form of [program.window,...program.window.secondary ?? []]) {
        const handle=reserve()
        formSlots.set(form.name,handle)
        mark('$load:'+form.name)
        emitWin32Window(form,symbols,!dll && form === program.window && !startup ? program.entry : '',asm,releaseStatics,initStatics,
          {live,handle,reserve,ref})
      }
    } else emitWin32Window(program.window, symbols, program.entry, asm, releaseStatics, initStatics)
  } else if (!dll) {
    const start = prologue()
    initStatics()
    relative(program.entry, 0xe8)
    if (program.managedStatics.length) {
      code.push(0x89, 0x44, 0x24, 32)
      releaseStatics()
      code.push(0x8b, 0x44, 0x24, 32)
    }
    code.push(0x89, 0xc1) // mov ecx, eax
    callImport('KERNEL32.dll', 'ExitProcess')
    code.push(0xcc)
    frame(start, program.managedStatics.some(t => t.objectName) ? 56 : 40)
  }

  const longLayouts = planLongLayouts(program)
  for (const fn of program.functions) {
    const longs = longLayouts.get(fn.name)!
    const rawLocal = (s: NativeSlot) => s.storage === 'local' && s.type === 'long' && longs.locals.has(s.slot)
    const direct = (call: NativeCall) => call.callbackSlot === undefined ? longLayouts.get(call.name) : undefined
    const ownedLocals = fn.managedLocals.filter(s => !rawLocal(s))
    // DLL 导出与取址共用 Win64 ABI 入口。内部子程序还可能需要窗口上下文和装箱的长整数。
    if ((exports && fn.exported) || fn.callbackEntry) {
      if (exports && fn.exported) exports.push({name:fn.exportName??fn.name,offset:code.length})
      if (fn.callbackEntry) mark(fn.callbackEntry.symbol)
      const start=prologue()
      const out=Math.max(32,(hiddenArgs+fn.parameters.length)*8)
      const size=out*2+8
      if(size>=4096)throw Error(fn.location+' DLL 导出参数过多')
      const store=(i:number)=>{code.push(0x48,0x89,0x84,0x24);int32(i)}
      const read=(i:number)=>{code.push(0x48,0x8b,0x84,0x24);int32(i)}
      let n=0,self=0
      const params=fn.parameters.map(p=>{
        if(p.name.startsWith('$self.')){
          if(!self)n++
          return {p,idx:0,field:self++}
        }
        if(p.recordName||p.optional||p.array||p.generic||p.type==='bytes'||p.type==='object'||(p.byRef&&isManaged(p.type)))
          throw Error(fn.location+' DLL 导出不支持此参数 '+p.name)
        return {p,idx:n++,field:-1}
      })
      for(let i=0;i<n;i++){
        const fp=params.some(({idx,p,field})=>field<0&&idx===i&&p.type==='real')
        if(i<4){
          if(fp)code.push(0xf2,0x0f,0x11,0x84+i*8,0x24)
          else code.push(i<2?0x48:0x4c,0x89,ARGUMENT_REGISTERS[i],0x24)
          int32(out+i*8)
        }else{read(size+8+i*8);store(out+i*8)}
      }
      const finish=Symbol()
      if (exports) {
        code.push(0x48,0x8d,0x0d);staticRefs.push({offset:code.length,slot:once});int32(0)
        relative(initializer,0x48,0x8d,0x15)
        code.push(0x45,0x31,0xc0,0x45,0x31,0xc9)
        callImport('KERNEL32.dll','InitOnceExecuteOnce')
        code.push(0x85,0xc0);relative(finish,0x0f,0x84)
      }
      for(let i=params.length-1;i>=0;i--){
        const {p,idx,field}=params[i]
        read(out+idx*8)
        if(field>=0){code.push(0x48,0x05);int32(field*8)}
        else if(p.type==='text'){code.push(0x48,0x89,0xc1);runtime.call(self ? 'gbkText' : 'dllTextA')}
        else if(isManaged(p.type)){
          code.push(0xb9);int32(8);runtime.call('alloc')
          code.push(0x48,0x8b,0x94,0x24);int32(out+idx*8);code.push(0x48,0x89,0x10)
        }
        store(out+(i+hiddenArgs)*8)
      }
      if (hiddenArgs) {
        const form = fn.callbackEntry?.form
        const slot = form && formSlots.get(form)
        if (typeof slot === 'number') asm.ref(slot, 0x48, 0x8b, 0x0d)
        else code.push(0x31,0xc9)
      }
      for(let i=hiddenArgs;i<params.length+hiddenArgs;i++){
        if(i<4){code.push(i<2?0x48:0x4c,0x8b,ARGUMENT_REGISTERS[i],0x24);int32(out+i*8)}
        else{read(out+i*8);store(i*8)}
      }
      relative(fn.name,0xe8)
      if(fn.resultType==='text'){
        const last=staticCount;staticCount+=2
        store(out);code.push(0x48,0x89,0xc1);runtime.call(self ? 'gbkAnsi' : 'dllAnsi');store(out+8)
        read(out);code.push(0x48,0x89,0xc1);runtime.call('release')
        code.push(0x48,0x8b,0x0d);staticRefs.push({offset:code.length,slot:last});int32(0)
        callImport('msvcrt.dll','free')
        read(out+8);code.push(0x48,0x89,0x05);staticRefs.push({offset:code.length,slot:last});int32(0)
      }else if(fn.resultType==='long'||fn.resultType==='real'){
        code.push(0x48,0x89,0xc1,0x48,0x8b,0);store(out);runtime.call('release');read(out)
        if(fn.resultType==='real')code.push(0x66,0x48,0x0f,0x6e,0xc0)
      }else if(isManaged(fn.resultType))throw Error(fn.location+' DLL 不能直接返回托管对象')
      mark(finish);code.push(0x48,0x81,0xc4);int32(size);code.push(0xc3)
      frame(start,size)
    }
    mark(fn.name)
    if (!hiddenArgs) emitBaseCase(fn, false, (...bytes) => code.push(...bytes), int32)
    const start = prologue()
    const formHandle = Math.max(SHADOW_SPACE, (fn.maxCallArgs + hiddenArgs) * 8)
    const localBase = formHandle + hiddenArgs * 8
    const incoming: Array<{ offset: number; position: number }> = []
    let textBytes = 0
    let highSlot = fn.localCount
    const epilogue = Symbol()

    function stackOperand(slot: number, ...opcode: number[]): void {
      code.push(...opcode, 0x84, 0x24)
      int32(localBase + slot * 4)
    }

    function moveRegister(position: number, slot: number, store: boolean, wide = false): void {
      if (wide || position >= 2) code.push(0x40 | (wide ? 8 : 0) | (position >= 2 ? 4 : 0))
      code.push(store ? 0x89 : 0x8b, ARGUMENT_REGISTERS[position], 0x24)
      int32(localBase + slot * 4)
    }

    function variableOperand(variable: NativeSlot, opcode: number, rcx = false): void {
      // Keep stack slots aligned but access only the declared scalar width.
      // A DLL may have changed just the low byte or word since the last store.
      const width=variable.length===undefined ? variable.integerBytes : undefined
      const narrow = () => {
        if (width !== 1 && width !== 2) return
        if(opcode===0x8b){code.push(0x0f);opcode=width===1?0xb6:0xbf}
        else if(opcode===0x89){if(width===1)opcode=0x88;else code.push(0x66)}
      }
      if (variable.indirect) {
        // 参考参数保存调用方的地址。转交参考时直接传原地址，不取地址槽自身。
        if (opcode === 0x8d) {
          if (rcx) moveRegister(0, variable.slot, false, true)
          else stackOperand(variable.slot, 0x48, 0x8b)
          return
        }
        moveRegister(1, variable.slot, false, true)
        narrow()
        if (isManaged(variable.type)) code.push(0x48)
        code.push(opcode, rcx ? 0x0a : 0x02)
        return
      }
      narrow()
      if (isManaged(variable.type) || opcode === 0x8d) code.push(0x48)
      if (variable.storage === 'local') {
        code.push(opcode, rcx ? 0x8c : 0x84, 0x24)
        int32(localBase + variable.slot * 4)
        return
      }
      code.push(opcode, rcx ? 0x0d : 0x05) // [rip + disp32]
      staticRefs.push({ offset: code.length, slot: variable.slot })
      int32(0)
    }

    function runtimeError(message: string): void {
      loadString(message, 'rcx')
      callImport('msvcrt.dll', 'puts')
      code.push(0x31, 0xc9)
      callImport('msvcrt.dll', 'fflush')
      code.push(0xb9)
      int32(1)
      callImport('KERNEL32.dll', 'ExitProcess')
      code.push(0xcc)
    }

    function requireNonZero(message: string): void {
      const valid = Symbol()
      code.push(0x85, 0xc0)
      relative(valid, 0x0f, 0x85)
      runtimeError(message)
      mark(valid)
    }

    function emitInlineTableIndex(call: RuntimeCall, scratch: number): void {
      highSlot = Math.max(highSlot, scratch + 3)
      const argScratch = scratch + 3
      for (const [i, arg] of call.args.slice(0, 3).entries()) {
        emitValue(arg.value, argScratch)
        stackOperand(scratch + i, 0x89)
      }
      const bad = Symbol(), done = Symbol()
      stackOperand(scratch, 0x8b)
      code.push(0x85, 0xc0); relative(bad, 0x0f, 0x8e) // test eax,eax; jle
      code.push(0x89, 0xc1) // mov ecx, eax
      stackOperand(scratch + 1, 0x8b)
      code.push(0x85, 0xc0); relative(bad, 0x0f, 0x8e)
      code.push(0x89, 0xc2) // mov edx, eax
      stackOperand(scratch + 2, 0x8b)
      code.push(0x39, 0xc2); relative(bad, 0x0f, 0x8f) // cmp edx, eax; jg
      code.push(0x8d, 0x49, 0xff) // lea ecx, [rcx-1]
      code.push(0x0f, 0xaf, 0xc8) // imul ecx, eax
      relative(bad, 0x0f, 0x80) // jo
      code.push(0x01, 0xd1) // add ecx, edx
      relative(bad, 0x0f, 0x80) // jo
      code.push(0x89, 0xc8) // mov eax, ecx
      relative(done, 0xe9)
      mark(bad)
      runtimeError('二维数组下标越界')
      mark(done)
    }

    function elementAddress(target: NativeElement, scratch: number): void {
      if (target.index.kind === 'runtime' && target.index.operation === 'tableIndex' && !target.index.scan && target.index.args.length >= 3 && pureIndex(target.index)) {
        emitInlineTableIndex(target.index, scratch)
      } else emitValue(target.index, scratch)
      code.push(0xff, 0xc8) // 一基下标转为零基。用无符号比较同时排除负数和超长下标。
      if (!target.array.length) {
        const valid = Symbol()
        variableOperand(target.array, 0x8d, true)
        code.push(0x3b, 0x41, 8) // cmp eax, [rcx+8]
        relative(valid, 0x0f, 0x82)
        runtimeError(target.location + '：数组下标越界')
        mark(valid)
        code.push(0x48, 0x8b, 0x09)
      } else if (target.index.kind !== 'literal') {
        const valid = Symbol()
        code.push(0x3d)
        int32(target.array.length)
        relative(valid, 0x0f, 0x82)
        runtimeError(target.location + '：数组下标越界，应在 1 至 ' + target.array.length + ' 之间')
        mark(valid)
      }
      if (target.array.length) variableOperand(target.array, 0x8d, true)
      code.push(0x48, 0x8d, 0x04, isManaged(target.array.type) ? 0xc1 : 0x81) // lea rax, [rcx + rax * width]
    }

    // 在实参或赋值右侧求值期间，数组元素的地址可能仍在使用，禁止别名重分配。
    function borrowElement(target: NativeElement, acquire: boolean): void {
      if (target.array.length) return
      variableOperand(target.array, 0x8d, true)
      code.push(0xff, acquire ? 0x41 : 0x49, 16)
    }

    function resizeArray(array: NativeArray, location: string): void {
      const mutable = Symbol(), free = Symbol()
      variableOperand(array, 0x8d, true)
      if (array.indirect) {
        code.push(0x83, 0x79, 12, 0)
        relative(mutable, 0x0f, 0x8d)
        runtimeError(location + '：定长数组不能改变成员数')
        mark(mutable)
      }
      code.push(0x83, 0x79, 16, 0)
      relative(free, 0x0f, 0x84)
      runtimeError(location + '：数组元素正被参考，不能改变成员数')
      mark(free)
      code.push(0x41, 0xb9)
      int32(slotCount(array.type) * 4)
      runtime.call('resizeArray')
      variableOperand(array,0x8d,true)
      code.push(0xc7,0x41,20); int32(0)
      code.push(0xc7,0x41,24); int32(0)
    }

    if (program.window) {
      code.push(0x48, 0x89, 0x8c, 0x24)
      int32(formHandle)
    }
    let paramSlot = 0
    const flags = fn.parameters.filter(param => param.optional).map(() => ({ type: 'bool' as const, byRef: false, array: false }))
    for (const [index, param] of [...fn.parameters, ...flags].entries()) {
      const position = index + hiddenArgs
      const wide = ('procedure' in param && !!param.procedure) || param.byRef || param.array || isManaged(param.type)
      if (position < 4) moveRegister(position, paramSlot, true, wide)
      else {
        // 传入栈参数在调用者的帧内。等本帧临时区大小确定后回填偏移。
        if (wide) code.push(0x48)
        code.push(0x8b, 0x84, 0x24)
        incoming.push({ offset: code.length, position })
        int32(0)
        if (wide) code.push(0x48)
        stackOperand(paramSlot, 0x89)
      }
      paramSlot += wide ? 2 : 1
    }

    function evaluateArgs(args: TypedValue[], scratch: number, borrow = false, rawParams?: Set<number>): number[] {
      const slots: number[] = []
      for (const arg of args) {
        if (arg.value.kind === 'arrayPointer' && arg.value.array.length) {
          // 内联定长数组构造临时视图，容量为 -1。被调方可以读写成员，不能变更大小。
          variableOperand(arg.value.array, 0x8d)
          stackOperand(scratch, 0x48, 0x89)
          for (const [i, value] of [arg.value.array.length, -1, 0, arg.value.array.columns ?? 0,arg.value.array.depth ?? 0,0].entries()) {
            stackOperand(scratch + 2 + i, 0xc7)
            int32(value)
          }
          stackOperand(scratch, 0x48, 0x8d)
          scratch += ARRAY_SLOTS
        } else if (rawParams?.has(slots.length)) {
          emitLong(arg.value, scratch)
        } else if (borrow && arg.value.kind === 'load' && isManaged(arg.type)) {
          variableOperand(arg.value.source, 0x8b)
          const present = Symbol()
          code.push(0x48, 0x85, 0xc0)
          relative(present, 0x0f, 0x85)
          loadManaged('')
          mark(present)
        } else emitValue(arg.value, scratch)
        slots.push(scratch)
        const wide = isManaged(arg.type) || arg.value.kind === 'address' || arg.value.kind === 'arrayPointer' || arg.value.kind === 'widget' || arg.value.kind === 'callback'
        if (wide) code.push(0x48)
        stackOperand(scratch, 0x89)
        scratch += wide ? 2 : 1
      }
      highSlot = Math.max(highSlot, scratch)
      return slots
    }

    function callUser(call: NativeCall, scratch: number): void {
      if (!hiddenArgs && !call.ownerHandle && !call.form && !call.prepareRow && !call.writeRow &&
          call.callbackSlot === undefined && call.args.length === 1 && call.args[0].type === 'int' &&
          !['address', 'arrayPointer', 'callback', 'widget'].includes(call.args[0].value.kind)) {
        emitValue(call.args[0].value, scratch)
        code.push(0x89, 0xc1)
        relative(call.name, 0xe8)
        return
      }
      if(call.prepareRow)emitBlock(call.prepareRow,undefined,scratch)
      const ownerSlot=scratch
      if(call.ownerHandle){
        emitValue(call.ownerHandle,scratch)
        stackOperand(ownerSlot,0x48,0x89)
        scratch+=2
        highSlot=Math.max(highSlot,scratch)
      }
      const slots = evaluateArgs(call.args, scratch, false, direct(call)?.parameters)
      for (let index = 0; index < call.args.length; index++) {
        const position = index + hiddenArgs
        const wide = call.args[index].value.kind === 'callback' || isManaged(call.args[index].type) || call.args[index].value.kind === 'address' || call.args[index].value.kind === 'arrayPointer'
        if (position < 4) moveRegister(position, slots[index], false, wide)
        else {
          if (wide) code.push(0x48)
          stackOperand(slots[index], 0x8b)
          if (wide) code.push(0x48)
          code.push(0x89, 0x84, 0x24)
          int32(position * 8)
        }
      }
      if(call.ownerHandle)moveRegister(0,ownerSlot,false,true)
      else if(call.form){
        const slot=formSlots.get(call.form)
        if(slot===undefined)throw new Error('窗口句柄未分配 '+call.form)
        code.push(0x48,0x8b,0x0d)
        staticRefs.push({offset:code.length,slot});int32(0)
      }else if (program.window) {
        code.push(0x48, 0x8b, 0x8c, 0x24)
        int32(formHandle)
      }
      if (call.callbackSlot !== undefined) {
        stackOperand(call.callbackSlot,0x48,0x8b)
        code.push(0x48,0x85,0xc0,0x74,0x02,0xff,0xd0)
      } else relative(call.name, 0xe8)
      if(call.writeRow?.length){
        highSlot=Math.max(highSlot,scratch+2)
        stackOperand(scratch,0x48,0x89)
        emitBlock(call.writeRow,undefined,scratch+2)
        stackOperand(scratch,0x48,0x8b)
      }
      for (const { value } of call.args) {
        if (value.kind === 'address' && 'array' in value.target) borrowElement(value.target, false)
      }
    }

    function releaseSlots(slots: number[]): void {
      for (const slot of slots) {
        moveRegister(0, slot, false, true)
        runtime.call('release')
      }
    }

    function releaseKeepingResult(slots: number[], scratch: number): void {
      if (!slots.length) return
      highSlot = Math.max(highSlot, scratch + 2)
      stackOperand(scratch, 0x48, 0x89)
      releaseSlots(slots)
      stackOperand(scratch, 0x48, 0x8b)
    }

    function releaseLocals(): void {
      if (!ownedLocals.length && !fn.finalizers?.length) return
      highSlot = Math.max(highSlot, fn.localCount + 2)
      stackOperand(fn.localCount, 0x48, 0x89)
      emitBlock(fn.finalizers??[],undefined,fn.localCount+2)
      for (const local of ownedLocals) {
        if (local.length === 0) {
          variableOperand(local, 0x8d, true)
          freeDynamicArray(local)
        } else if (local.length) {
          variableOperand(local, 0x8d, true)
          code.push(0xba)
          int32(local.length)
          runtime.call('releaseArray')
        } else releaseSlots([local.slot])
      }
      stackOperand(fn.localCount, 0x48, 0x8b)
    }

    function callRuntime(call: RuntimeCall, scratch: number): void {
      if (call.scan) {
        const head = Symbol(), skip = Symbol(), end = Symbol()
        callRuntime(call.scan.begin, scratch)
        mark(head)
        code.push(0x85,0xc0)
        relative(end,0x0f,0x84)
        emitValue(call.scan.condition,scratch)
        code.push(0x85,0xc0)
        relative(skip,0x0f,0x84)
        callRuntime(call.scan.accept,scratch)
        mark(skip)
        callRuntime(call.scan.next,scratch)
        relative(head,0xe9)
        mark(end)
      }
      const borrow = borrowText(call)
      const slots = evaluateArgs(call.args, scratch, borrow)
      const owned: number[] = []
      if (call.operation === 'dll') {
        const dll = call.dll!
        let next = slots.length ? slots[slots.length - 1] + 2 : scratch
        if (call.dllPrepare) emitBlock(call.dllPrepare, undefined, next)
        // Legacy class and static-library bridges use GBK. Ordinary ANSI APIs use the host ACP.
        const gbk = !!dll.staticFiles || [...(call.dllRecords?.values() ?? [])].some(r => r.instance)
        const encodeAnsi = gbk ? 'gbkAnsi' : 'dllAnsi'
        const decodeAnsi = gbk ? 'gbkText' : 'dllTextA'
        const temporary: number[] = []
        const values = slots.slice()
        // SendMessageTimeout writes a DWORD_PTR. Legacy declarations often
        // supply a four-byte integer next to another live local/array element.
        const resultPointer = call.args[6]
        const wideMessageResult = /^user32\.dll$/i.test(dll.dll) && /^SendMessageTimeout[AW]$/.test(dll.entry) &&
          resultPointer?.value.kind === 'address' && dll.params[6]?.type === '整数型'
        if (wideMessageResult) {
          moveRegister(0, slots[6], false, true)
          code.push(0x8b, 0x01)
          stackOperand(next, 0x48, 0x89)
          stackOperand(next, 0x48, 0x8d)
          values[6] = next + 2
          stackOperand(values[6], 0x48, 0x89)
          next += 4
        }
        const buffers = new Map<number,number>()
        for (const [index,record] of call.dllRecords ?? []) {
          if(record.instance || record.fields.some(f => f.width === 8)) next += next & 1
          const base = next
          buffers.set(index,base)
          next += Math.ceil(record.size/4)
          for (let j=base;j<next;j++){stackOperand(j,0xc7);int32(0)}
          for (const {offset,width,slot} of record.fields) {
            variableOperand(slot,0x8b)
            if (!record.instance && slot.type === 'text') {
              // WNDCLASSEX borrows these strings only until RegisterClassEx returns.
              // An empty menu name means no menu, so leave the zeroed field NULL.
              const empty = Symbol()
              code.push(0x48,0x85,0xc0)
              relative(empty,0x0f,0x84)
              code.push(0x83,0x78,0xfc,0)
              relative(empty,0x0f,0x84)
              code.push(0x48,0x89,0xc1)
              runtime.call(dll.entry.endsWith('W') ? 'wide' : encodeAnsi)
              stackOperand(base + offset / 4, 0x48, 0x89)
              mark(empty)
              temporary.push(base + offset / 4)
              continue
            }
            if (slot.type==='real'||slot.type==='long') {
              // Boxed doubles and signed 64-bit integers share an eight-byte payload.
              const empty=Symbol()
              code.push(0x48,0x85,0xc0)
              relative(empty,0x0f,0x84)
              code.push(0x83,0x78,0xfc,8)
              relative(empty,0x0f,0x85)
              code.push(0x48,0x8b,0x00)
              if(width===4)code.push(0x66,0x48,0x0f,0x6e,0xc0,0xf2,0x0f,0x5a,0xc0,0x66,0x0f,0x7e,0xc0)
              if(width===8)code.push(0x48)
              code.push(0x89,0x84,0x24)
              int32(localBase+base*4+offset)
              mark(empty)
              continue
            }
            if (width === 8) code.push(0x48)
            if (width === 2) code.push(0x66)
            code.push(width === 1 ? 0x88 : 0x89,0x84,0x24)
            int32(localBase+base*4+offset)
          }
          stackOperand(base,0x48,0x8d)
          if (record.indexed) {
            moveRegister(1,slots[index],false) // edx = checked positive or zero offset
            code.push(0x48,0x01,0xd0) // add rax,rdx
          }
          stackOperand(next,0x48,0x89)
          values[index]=next
          next+=2
        }
        if(call.byteBuffer){
          // Pass a managed payload only for synchronous APIs with an explicit
          // byte count. Isolate writable buffers from shared values/literals.
          moveRegister(0,slots[1],false,true)
          if(call.byteBuffer==='output')code.push(0x48,0x8b,0x09)
          const measured=Symbol(),valid=Symbol()
          code.push(0x31,0xc0,0x48,0x85,0xc9)
          relative(measured,0x0f,0x84)
          code.push(0x8b,0x41,0xfc)
          mark(measured)
          stackOperand(slots[2],0x3b)
          relative(valid,0x0f,0x83)
          runtimeError('DLL 缓冲区长度超出字节集范围')
          mark(valid)
          if(call.byteBuffer==='output'){
            stackOperand(next,0x89)
            code.push(0x89,0xc1)
            runtime.call('alloc')
            values[1]=next+2
            stackOperand(next+2,0x48,0x89)
            const done=Symbol()
            moveRegister(2,next,false)
            code.push(0x45,0x85,0xc0)
            relative(done,0x0f,0x84)
            moveRegister(1,slots[1],false,true)
            code.push(0x48,0x8b,0x12,0x48,0x89,0xc1)
            callImport('msvcrt.dll','memcpy')
            mark(done)
            next+=4
          }
        }
        // Finish all allocations before loading Win64 argument registers.
        call.args.forEach(({ type }, i) => {
          if(call.args[i].value.kind==='arrayPointer'){
            moveRegister(0,slots[i],false,true)
            code.push(0x48,0x8b,0x01)
            stackOperand(slots[i],0x48,0x89)
            return
          }
          if (!isManaged(type)) return
          if(i===1&&call.byteBuffer==='output')return
          if (call.args[i].value.kind === 'address' && type==='text'){
            moveRegister(0,slots[i],false,true)
            const empty=Symbol()
            code.push(0x48,0x8b,0x09,0x31,0xc0,0x48,0x85,0xc9)
            relative(empty,0x0f,0x84)
            runtime.call(dll.entry.endsWith('W')?'wide':encodeAnsi)
            mark(empty)
            values[i]=next
            temporary.push(next)
            stackOperand(next,0x48,0x89)
            next+=2
            return
          }
          if (call.args[i].value.kind === 'address') {
            // Give a by-reference wide scalar its own writable payload.
            moveRegister(0,slots[i],false,true)
            code.push(0x48,0x8b,0x09,0x31,0xc0,0x48,0x85,0xc9)
            const empty = Symbol()
            relative(empty,0x0f,0x84)
            code.push(0x83,0x79,0xfc,8)
            relative(empty,0x0f,0x85)
            code.push(0x48,0x8b,0x01)
            mark(empty)
            if (dll.params[i].type === '小数型')
              code.push(0x66,0x48,0x0f,0x6e,0xc0,0xf2,0x0f,0x5a,0xc0,0x66,0x0f,0x7e,0xc0)
            stackOperand(next,0x48,0x89)
            stackOperand(next,0x48,0x8d)
            values[i]=next+2
            stackOperand(next+2,0x48,0x89)
            next+=4
            return
          }
          owned.push(slots[i])
          if (type === 'bytes') return
          moveRegister(0, slots[i], false, true)
          if (type === 'text') {
            runtime.call(dll.entry.endsWith('W') ? 'wide' : encodeAnsi)
            temporary.push(next)
          } else {
            const empty = Symbol()
            code.push(0x31, 0xc0, 0x83, 0x79, 0xfc, 8)
            relative(empty, 0x0f, 0x85)
            code.push(0x48, 0x8b, 0x01)
            mark(empty)
            if (dll.params[i].type === '小数型') {
              code.push(0x66, 0x48, 0x0f, 0x6e, 0xc0, 0xf2, 0x0f, 0x5a, 0xc0, 0x66, 0x0f, 0x7e, 0xc0)
            }
          }
          values[i] = next
          stackOperand(next, 0x48, 0x89)
          next += 2
        })
        highSlot = Math.max(highSlot, next + 2)
        call.args.forEach(({ type, value }, i) => {
          const wide = value.kind==='callback' || buffers.has(i) || isManaged(type) || value.kind === 'address' || value.kind==='arrayPointer'
          if (i < 4) {
            if (type === 'real' && value.kind !== 'address') {
              code.push(0xf3, 0x0f, 0x7e, 0x84 + 8 * i, 0x24)
              int32(localBase + 4 * values[i])
            } else moveRegister(i, values[i], false, wide)
          } else {
            if (wide) code.push(0x48)
            stackOperand(values[i], 0x8b)
            code.push(0x48, 0x89, 0x84, 0x24)
            int32(8 * i)
          }
        })
        if(!dll.staticFiles)callImport(dll.dll,dll.entry)
        else if(dll.dll.toLowerCase()==='user32.lib'){
          const out=call.args[0].value
          if(out.kind!=='load'||dll.entry!=='@_wsprintfA')throw Error('无效的 wsprintf 缓冲区或入口')
          // _snprintf(buffer, capacity, format, string, integer).
          const buffer=next+2
          highSlot=Math.max(highSlot,buffer+256)
          stackOperand(values[3],0x8b)
          code.push(0x89,0x44,0x24,32)
          moveRegister(3,values[2],false,true)
          moveRegister(2,values[1],false,true)
          code.push(0xba);int32(1024)
          stackOperand(buffer,0x48,0x8d)
          code.push(0x48,0x89,0xc1)
          callImport('msvcrt.dll','_snprintf')
          const valid=Symbol()
          code.push(0x3d);int32(1024)
          relative(valid,0x0f,0x82)
          runtimeError('格式化文本过长')
          mark(valid)
          stackOperand(next,0x89)
          variableOperand(out.source,0x8b,true)
          runtime.call('release')
          stackOperand(buffer,0x48,0x8d)
          code.push(0x48,0x89,0xc1)
          runtime.call(decodeAnsi)
          variableOperand(out.source,0x89)
          stackOperand(next,0x8b)
        }else{
          let remaining=2048
          const emitExpression=(v:CoffExpression,temp:number):void=>{
            if(--remaining<0||temp-next>256)throw Error('COFF 表达式过大')
            switch(v.kind){
              case 'arg':stackOperand(values[v.index],0x8b);break
              case 'int':code.push(0xb8);int32(v.value);break
              case 'add':case 'sub':
                highSlot=Math.max(highSlot,temp+1)
                emitExpression(v.right,temp)
                stackOperand(temp,0x89)
                emitExpression(v.left,temp+1)
                stackOperand(temp,v.kind==='add'?0x03:0x2b)
                break
              case 'time':
                code.push(0x31,0xc9)
                callImport('msvcrt.dll','_time64')
                break
              case 'message':
                loadString(v.title,'rdx')
                code.push(0x49,0x89,0xd0,0x31,0xc9)
                moveRegister(1,values[v.index],false,true)
                code.push(0x41,0xb9);int32(v.style)
                callImport('USER32.dll','MessageBoxA')
                break
            }
          }
          emitExpression(liftCoffCall(projectDir,dll),next)
        }
        if (call.resultType === 'bool') code.push(0x85, 0xc0, 0x0f, 0x95, 0xc0, 0x0f, 0xb6, 0xc0)
        if (dll.result === '字节型') code.push(0x0f, 0xb6, 0xc0)
        if (dll.result === '短整数型') code.push(0x0f, 0xbf, 0xc0)
        if (call.resultType === 'real') {
          if (dll.result === '小数型') code.push(0xf3, 0x0f, 0x5a, 0xc0)
          code.push(0x66, 0x48, 0x0f, 0x7e, 0xc0)
        }
        if (call.resultType === 'text') {
          code.push(0x48,0x89,0xc1)
          runtime.call(dll.entry.endsWith('W') ? 'dllTextW' : decodeAnsi)
        }
        stackOperand(next, 0x48, 0x89)
        for (const [index,record] of call.dllRecords ?? []) {
          if (!record.instance && !record.copyBack && !dll.params[index].ref && !dll.params[index].array) continue
          for (const {offset,width,slot} of record.fields) {
            if (!record.instance && slot.type === 'text') continue
            if(slot.type==='real'||slot.type==='long'){
              variableOperand(slot,0x8b,true)
              runtime.call('release')
              code.push(0xb9)
              int32(8)
              runtime.call('alloc')
              if(width===8)code.push(0x48)
              code.push(0x8b,0x94,0x24)
              int32(localBase+buffers.get(index)!*4+offset)
              if(width===4)code.push(0x66,0x0f,0x6e,0xc2,0xf3,0x0f,0x5a,0xc0,0x66,0x48,0x0f,0x7e,0xc2)
              code.push(0x48,0x89,0x10)
              variableOperand(slot,0x89)
              continue
            }
            if (width === 8) code.push(0x48,0x8b)
            else if (width === 4) code.push(0x8b)
            else code.push(0x0f,width === 1 ? 0xb6 : 0xbf)
            code.push(0x84,0x24)
            int32(localBase+buffers.get(index)!*4+offset)
            variableOperand(slot,0x89)
          }
        }
        if (wideMessageResult) {
          moveRegister(0, slots[6], false, true)
          stackOperand(values[6] - 2, 0x8b)
          code.push(0x89, 0x01)
        }
        call.args.forEach(({type,value},i)=>{
          if (value.kind !== 'address' || !isManaged(type)) return
          moveRegister(0,slots[i],false,true)
          code.push(0x48,0x8b,0x09)
          runtime.call('release')
          if(i===1&&call.byteBuffer==='output'){
            moveRegister(0,slots[i],false,true)
            moveRegister(1,values[i],false,true)
            code.push(0x48,0x89,0x11)
            return
          }
          if(type==='text'){
            moveRegister(0,values[i],false,true)
            runtime.call(dll.entry.endsWith('W')?'dllTextW':decodeAnsi)
            moveRegister(0,slots[i],false,true)
            code.push(0x48,0x89,0x01)
            return
          }
          code.push(0xb9)
          int32(8)
          runtime.call('alloc')
          moveRegister(1,values[i]-2,false,true)
          if (dll.params[i].type === '小数型')
            code.push(0x66,0x0f,0x6e,0xc2,0xf3,0x0f,0x5a,0xc0,0x66,0x48,0x0f,0x7e,0xc2)
          code.push(0x48,0x89,0x10)
          moveRegister(0,slots[i],false,true)
          code.push(0x48,0x89,0x01)
        })
        for(const {value} of call.args){
          if(value.kind==='address'&&'array' in value.target)borrowElement(value.target,false)
        }
        for (const slot of temporary) {
          moveRegister(0, slot, false, true)
          callImport('msvcrt.dll', 'free')
        }
        releaseSlots(owned)
        // The return value is saved at next..next+1 across nested conversions.
        if (call.dllWriteBack) emitBlock(call.dllWriteBack, undefined, next + 2)
        if (call.resultType === 'real' || call.resultType === 'long') {
          code.push(0xb9)
          int32(8)
          runtime.call('alloc')
          moveRegister(1, next, false, true)
          code.push(0x48, 0x89, 0x10)
        } else stackOperand(next, 0x48, 0x8b)
        return
      }
      if (call.operation === 'bridge') {
        const { dll, op, tags } = call.bridge!
        const base = slots.length ? slots[slots.length - 1] + 2 : scratch
        // 先保留实参的求值顺序和生命期，再打包为 Arg[] 和分配器回调。
        const hooks = base + slots.length * 4
        highSlot = Math.max(highSlot, hooks + 6)
        call.args.forEach(({ type, value }, i) => {
          const pointer = value.kind === 'widget' || value.kind === 'callback' || value.kind === 'arrayPointer' || value.kind === 'address'
          if (!pointer && isManaged(type)) owned.push(slots[i])
          if (pointer || isManaged(type)) stackOperand(slots[i], 0x48, 0x8b)
          else stackOperand(slots[i], 0x8b)
          stackOperand(base + i * 4, 0x48, 0x89)
          code.push(0xb8)
          int32(tags[i])
          stackOperand(base + i * 4 + 2, 0x48, 0x89)
        })
        if (slots.length) {
          code.push(0xb8)
          int32(slots.length)
          stackOperand(base + 3, 0x89)
        }
        for (const [i, name] of (['alloc', 'release', 'resizeArray'] as const).entries()) {
          runtime.address(name)
          stackOperand(hooks + 2 * i, 0x48, 0x89)
        }
        code.push(0xb9)
        int32(op)
        code.push(0x48, 0x8d, 0x94, 0x24)
        int32(localBase + base * 4)
        code.push(0x4c, 0x8d, 0x84, 0x24)
        int32(localBase + hooks * 4)
        callImport(dll, 'yc_invoke')
        for (const { value } of call.args) {
          if (value.kind === 'address' && 'array' in value.target) borrowElement(value.target, false)
        }
        releaseKeepingResult(owned, base)
        return
      }
      for (const [index, arg] of call.args.entries()) {
        const wide = isManaged(arg.type) || arg.value.kind === 'address' || arg.value.kind === 'widget'
        if (!borrow && isManaged(arg.type)) owned.push(slots[index])
        moveRegister(index, slots[index], false, wide)
        scratch += wide ? 2 : 1
      }
      runtime.call(call.operation)
      for (const { value } of call.args) {
        if (value.kind === 'address' && 'array' in value.target) borrowElement(value.target, false)
      }
      releaseKeepingResult(owned, scratch)
    }

    function selectControl(id: number): void {
      code.push(0x48, 0x8b, 0x8c, 0x24)
      int32(formHandle)
      code.push(0xba)
      int32(id)
    }

    function emitInteger(value: NativeValue, freeOffset: number): void {
      // 到文本 的右操作数可能含调用，保留左侧的浮点临时值。
      emitValue(value, (freeOffset - localBase) / 4)
    }

    function emitValue(value: NativeValue, scratch: number): void {
      switch (value.kind) {
        case 'sequence':
          emitBlock(value.statements,undefined,scratch)
          emitValue(value.result,scratch)
          break
        case 'widget':
          if(value.form){
            const slot=formSlots.get(value.form)
            if(slot===undefined)throw new Error('窗口句柄未分配 '+value.form)
            code.push(0x48,0x8b,0x0d)
            staticRefs.push({offset:code.length,slot});int32(0)
            code.push(0xba);int32(value.control)
          }else selectControl(value.control)
          if (value.control < 0) code.push(0x48, 0x89, 0xc8)
          else callImport('USER32.dll', 'GetDlgItem')
          break
        case 'procedureAddress':
          code.push(0xb9);int32(8)
          runtime.call('alloc')
          relative(value.symbol, 0x48, 0x8d, 0x15) // lea rdx, [rip + entry]
          code.push(0x48, 0x89, 0x10)              // mov [rax], rdx
          break
        case 'callback':
          if (value.slot !== undefined) stackOperand(value.slot,0x48,0x8b)
          else if(value.foreign && program.window){
            // Win64 callback has no hidden form argument. Shift the incoming
            // registers right and tail-call the procedure with its own HWND.
            const thunk=Symbol(),after=Symbol()
            relative(after,0xe9)
            mark(thunk)
            if(value.foreign.args>=3)code.push(0x4d,0x89,0xc1)
            if(value.foreign.args>=2)code.push(0x49,0x89,0xd0)
            if(value.foreign.args>=1)code.push(0x48,0x89,0xca)
            const slot=value.foreign.form?formSlots.get(value.foreign.form):undefined
            if(slot!==undefined){
              code.push(0x48,0x8b,0x0d)
              staticRefs.push({offset:code.length,slot});int32(0)
            }else code.push(0x31,0xc9)
            relative(value.symbol,0xe9)
            mark(after)
            relative(thunk,0x48,0x8d,0x05)
          }else relative(value.symbol, 0x48, 0x8d, 0x05)
          break
        case 'arrayPointer':
          if(value.populate)emitValue(value.populate,scratch)
          if (value.literal) {
            // Recreate literal arguments on each call, even when the callee mutated them.
            const slots=evaluateArgs(value.literal.items,scratch)
            code.push(0xba); int32(slots.length)
            code.push(0x45,0x31,0xc0)
            resizeArray(value.array,value.literal.location)
            variableOperand(value.array,0x8d,true)
            code.push(0x48,0x8b,0x09)
            const managed=isManaged(value.array.type)
            for(const [i,slot] of slots.entries()){
              if(managed)code.push(0x48)
              stackOperand(slot,0x8b)
              if(managed)code.push(0x48)
              code.push(0x89,0x81);int32(i*(managed?8:4))
            }
          }
          variableOperand(value.array, 0x8d)
          break
        case 'arrayDepth':
          variableOperand(value.array,0x8d,true)
          code.push(0x8b,0x41,24)
          break
        case 'arrayWidth':
          variableOperand(value.array,0x8d,true)
          code.push(0x8b,0x41,20)
          break
        case 'arrayCount':
          if(value.array.length){
            code.push(0xb8)
            int32(value.array.length)
            break
          }
          variableOperand(value.array, 0x8d, true)
          code.push(0x8b, 0x41, 8)
          break
        case 'address':
          if ('array' in value.target) {
            elementAddress(value.target, scratch)
            borrowElement(value.target, true)
          }
          else {
            if(value.initialValue){
              emitValue(value.initialValue,scratch)
              if(isManaged(value.target.type)){
                variableOperand(value.target,0x8b,true)
                variableOperand(value.target,0x89)
                runtime.call('release')
              }else variableOperand(value.target,0x89)
            }
            variableOperand(value.target, 0x8d)
          }
          break
        case 'element':
          elementAddress(value.target, scratch)
          if (isManaged(value.target.array.type)) {
            code.push(0x48, 0x8b, 0x08)
            runtime.call('retain')
          } else code.push(0x8b, 0x00)
          break
        case 'string':
          loadManaged(value.value, value.binary)
          break
        case 'runtime':
          if (longBinary(value, scratch)) {
            if (value.operation === 'wideMath') boxLong()
          } else if (value.operation === 'narrowInt' && value.args[0].type === 'long') {
            emitLong(value.args[0].value, scratch)
            code.push(0x89, 0xc0) // truncate to eax
          } else callRuntime(value, scratch)
          break
        case 'control':
          selectControl(value.control)
          runtime.call('readControl')
          break
        case 'literal':
          code.push(0xb8)
          int32(value.value)
          break
        case 'load':
          variableOperand(value.source, 0x8b)
          if (rawLocal(value.source)) {
            boxLong()
            break
          }
          if (isManaged(value.source.type)) {
            code.push(0x48, 0x89, 0xc1)
            runtime.call(value.source.addressedBuffer?'copyText':value.source.addressedWide?(value.source.single?'loadSingle':'copyWide'):'retain')
          }
          break
        case 'call':
          callUser(value, scratch)
          if (direct(value)?.result) boxLong()
          break
        case 'unary':
          emitValue(value.operand, scratch)
          if (value.operator === '-') code.push(0xf7, 0xd8) // neg eax
          else code.push(0x83, 0xf0, 1) // xor eax, 1
          break
        case 'divide': {
          emitValue(value.left, scratch)
          if (emitImmediate(value, (...bytes) => code.push(...bytes), int32)) break
          highSlot = Math.max(highSlot, scratch + 1)
          stackOperand(scratch, 0x89)
          emitValue(value.right, scratch + 1)
          requireNonZero(value.location + '：整除或求余数的除数不能为 0')
          // Handle -1 separately to keep INT_MIN / -1 wrapping with 32-bit IDIV.
          const normal = Symbol(), done = Symbol()
          code.push(0x89, 0xc1)
          stackOperand(scratch, 0x8b)
          code.push(0x83, 0xf9, 0xff)
          relative(normal, 0x0f, 0x85)
          if (value.operator === '%') code.push(0x31, 0xc0)
          else code.push(0xf7, 0xd8)
          relative(done, 0xe9)
          mark(normal)
          code.push(0x99, 0xf7, 0xf9)
          if (value.operator === '%') code.push(0x89, 0xd0)
          mark(done)
          break
        }
        case 'select': {
          const end = Symbol()
          emitValue(value.index,scratch)
          for (const [i,option] of value.options.entries()) {
            const next = Symbol()
            code.push(0x3d); int32(i+1)
            relative(next,0x0f,0x85)
            emitValue(option,scratch)
            relative(end,0xe9)
            mark(next)
          }
          runtimeError(value.location+'：多项选择索引越界')
          mark(end)
          break
        }
        case 'choose': {
          const no = Symbol(), end = Symbol()
          emitValue(value.condition,scratch)
          code.push(0x85,0xc0)
          relative(no,0x0f,0x84)
          emitValue(value.yes,scratch)
          relative(end,0xe9)
          mark(no)
          emitValue(value.no,scratch)
          mark(end)
          break
        }
        case 'binary': {
          emitValue(value.left, scratch)
          if (emitImmediate(value, (...bytes) => code.push(...bytes), int32)) break
          if ((value.operator === '+' || value.operator === '-') && value.right.kind === 'load' &&
              value.right.source.type === 'int' && (value.right.source.integerBytes??4)===4 && !value.right.source.indirect) {
            variableOperand(value.right.source, value.operator === '+' ? 0x03 : 0x2b)
            break
          }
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

    function branchIfZero(value: NativeValue, target: Label, scratch = fn.localCount): void {
      if (value.kind === 'literal') {
        if (!value.value) relative(target, 0xe9)
        return
      }
      const cc = compareBranch(value, false, v => emitValue(v, scratch),
        n => { code.push(0x3d); int32(n) }, s => variableOperand(s, 0x3b))
      if (cc !== undefined) {
        relative(target, 0x0f, cc)
        return
      }
      emitValue(value, scratch)
      code.push(0x85, 0xc0)
      relative(target, 0x0f, 0x84)
    }

    function emitTrace(values: Extract<NativeStatement, { kind: 'trace' }>['values'], prefix = '* '): void {
      // Evaluate all arguments before writing the enclosing trace line.
      const slots = evaluateArgs(values, fn.localCount)
      if (!values.length) {
        loadString('* \n', 'rcx')
        callImport('msvcrt.dll', 'printf')
      }
      for (const [index, arg] of values.entries()) {
        if (arg.type === 'long' || arg.type === 'real') {
          moveRegister(0, slots[index], false, true)
          code.push(0xba)
          int32(Number(arg.type === 'real'))
          runtime.call('wideText')
          moveRegister(0, slots[index], false, true)
          stackOperand(slots[index], 0x48, 0x89)
          runtime.call('release')
        }
        if (arg.type === 'text' || arg.type === 'long' || arg.type === 'real') {
          if (!index) {
            loadString(prefix, 'rcx')
            callImport('msvcrt.dll', 'printf')
          }
          moveRegister(0, slots[index], false, true)
          if (arg.type === 'text' && prefix !== '* ') {
            // Keep user text within one debugger protocol line.
            const empty = Symbol()
            code.push(0x48, 0x85, 0xc9)
            relative(empty, 0x0f, 0x84)
            loadString('\r\n', 'rdx')
            callImport('msvcrt.dll', 'strcspn')
            code.push(0x89, 0xc2)
            moveRegister(2, slots[index], false, true)
            loadString('%.*s', 'rcx')
            callImport('msvcrt.dll', 'printf')
            mark(empty)
          } else runtime.call('print')
          loadString(index + 1 === values.length ? '\n' : '  ', 'rcx')
          callImport('msvcrt.dll', 'printf')
          continue
        }
        stackOperand(slots[index], 0x8b)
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
        const format = (index === 0 ? prefix : '') + (arg.type === 'int' ? '%d' : '%s')
          + (index + 1 === values.length ? '\n' : '  ')
        loadString(format, 'rcx')
        callImport('msvcrt.dll', 'printf')
      }
      releaseSlots(slots.filter((_, i) => isManaged(values[i].type)))
      code.push(0x31, 0xc9) // xor ecx, ecx; fflush(NULL)
      callImport('msvcrt.dll', 'fflush')
    }

    // Read an owned or borrowed numeric box. Keep the original pointer
    // in RCX so callers can release an owned result after extracting it.
    function payloadFromRax(): void {
      const empty = Symbol()
      code.push(0x48, 0x89, 0xc1, 0x31, 0xc0, 0x48, 0x85, 0xc9)
      relative(empty, 0x0f, 0x84)
      code.push(0x83, 0x79, 0xfc, 8)
      relative(empty, 0x0f, 0x85)
      code.push(0x48, 0x8b, 0x01)
      mark(empty)
    }

    // RAX carries signed 64-bit values internally. Only materialize an owned
    // box for a consumer that still uses the managed ABI.
    function boxLong(): void {
      code.push(0x48, 0x89, 0xc1)
      runtime.call('boxBits')
    }

    function emitLong(value: NativeValue, scratch: number): void {
      if (value.kind === 'load') {
        variableOperand(value.source, 0x8b)
        if (!rawLocal(value.source)) payloadFromRax()
        return
      }
      if (value.kind === 'element') {
        elementAddress(value.target, scratch)
        code.push(0x48, 0x8b, 0x00)
        payloadFromRax()
        return
      }
      if (value.kind === 'literal') {
        code.push(0x48, 0xc7, 0xc0); int32(value.value)
        return
      }
      if (value.kind === 'string' && value.binary && value.value.length === 8) {
        code.push(0x48, 0xb8, ...Buffer.from(value.value, 'latin1'))
        return
      }
      if (value.kind === 'call' && direct(value)?.result) {
        callUser(value, scratch)
        return
      }
      if (value.kind === 'runtime' && !value.scan) {
        switch (value.operation) {
          case 'toLong':
            emitValue(value.args[0].value, scratch)
            code.push(0x48, 0x63, 0xc0)
            return
          case 'swap64':
            emitLong(value.args[0].value, scratch)
            code.push(0x48, 0x0f, 0xc8)
            return
          case 'timestampCounter':
            code.push(0x0f, 0x31, 0x48, 0xc1, 0xe2, 32, 0x48, 0x09, 0xd0)
            return
          case 'perfCount':
          case 'perfFrequency':
            highSlot = Math.max(highSlot, scratch + 2)
            code.push(0x48, 0x8d, 0x8c, 0x24); int32(localBase + scratch * 4)
            callImport('kernel32.dll', value.operation === 'perfCount' ? 'QueryPerformanceCounter' : 'QueryPerformanceFrequency')
            stackOperand(scratch, 0x48, 0x8b)
            return
          case 'wideMath':
            if (longBinary(value, scratch)) return
        }
      }
      // Foreign/managed result: extract once, then drop the owned reference.
      emitValue(value, scratch)
      highSlot = Math.max(highSlot, scratch + 2)
      payloadFromRax()
      stackOperand(scratch, 0x48, 0x89)
      runtime.call('release')
      stackOperand(scratch, 0x48, 0x8b)
    }

    function longBinary(value: RuntimeCall, scratch: number): boolean {
      if (value.scan || (value.operation !== 'wideMath' && value.operation !== 'wideCompare')) return false
      const [left, right, op, real] = value.args
      if (real.value.kind !== 'literal' || real.value.value || op.value.kind !== 'literal') return false
      const n = op.value.value
      highSlot = Math.max(highSlot, scratch + 2)
      emitLong(left.value, scratch)
      stackOperand(scratch, 0x48, 0x89)
      emitLong(right.value, scratch + 2)
      code.push(0x48, 0x89, 0xc1)
      stackOperand(scratch, 0x48, 0x8b)
      if (value.operation === 'wideCompare') {
        code.push(0x48, 0x39, 0xc8, 0x0f, [0x94,0x95,0x9c,0x9e,0x9f,0x9d][n], 0xc0, 0x0f, 0xb6, 0xc0)
      } else if (n < 2) code.push(0x48, n ? 0x29 : 0x01, 0xc8)
      else if (n === 2) code.push(0x48, 0x0f, 0xaf, 0xc1)
      else {
        const valid = Symbol(), divide = Symbol(), done = Symbol()
        code.push(0x48, 0x85, 0xc9)
        relative(valid, 0x0f, 0x85)
        runtimeError('长整数型除数不能为 0')
        mark(valid)
        code.push(0x48, 0x83, 0xf9, 0xff)
        relative(divide, 0x0f, 0x85)
        // INT64_MIN / -1 wraps instead of raising a processor exception.
        if (n === 3) code.push(0x48, 0xf7, 0xd8)
        else code.push(0x31, 0xc0)
        relative(done, 0xe9)
        mark(divide)
        code.push(0x48, 0x99, 0x48, 0xf7, 0xf9)
        if (n === 4) code.push(0x48, 0x89, 0xd0)
        mark(done)
      }
      return true
    }

    function emitRawWide(value: NativeValue, type: 'long' | 'real', out: number, cursor: { next: number }): void {
      const storeRax = (slot: number) => stackOperand(slot, 0x48, 0x89)
      const alloc = (slots: number) => {
        const slot = cursor.next
        cursor.next += slots
        highSlot = Math.max(highSlot, cursor.next)
        return slot
      }
      if (value.kind === 'string') {
        loadManaged(value.value, true)
        code.push(0x48, 0x8b, 0x00) // mov rax, [rax]
        storeRax(out)
        return
      }
      if (value.kind === 'load') {
        variableOperand(value.source, 0x8b)
        if (!rawLocal(value.source)) payloadFromRax()
        storeRax(out)
        return
      }
      if (value.kind === 'element') {
        const idx = alloc(6)
        elementAddress(value.target, idx)
        code.push(0x48, 0x8b, 0x00) // mov rax, [element]
        payloadFromRax()
        storeRax(out)
        return
      }
      if (value.kind === 'runtime') {
        if (value.operation === 'toLong' || value.operation === 'toReal') {
          const arg = value.args[0].value
          if (arg.kind === 'literal') {
            code.push(0xb8); int32(arg.value)
          } else if (arg.kind === 'load') variableOperand(arg.source, 0x8b)
          else throw new Error('宽数值更新包含不支持的整数操作数')
          if (value.operation === 'toLong') code.push(0x48, 0x63, 0xc0) // movsxd rax, eax
          else code.push(0xf2, 0x0f, 0x2a, 0xc0, 0x66, 0x48, 0x0f, 0x7e, 0xc0) // cvtsi2sd; movq
          storeRax(out)
          return
        }
        if (value.operation === 'longToReal') {
          const temp = alloc(2)
          emitRawWide(value.args[0].value, 'long', temp, cursor)
          stackOperand(temp, 0x48, 0x8b)
          code.push(0xf2, 0x48, 0x0f, 0x2a, 0xc0, 0x66, 0x48, 0x0f, 0x7e, 0xc0) // cvtsi2sd xmm0, rax; movq rax, xmm0
          storeRax(out)
          return
        }
        if (value.operation === 'wideMath' && value.args.length >= 4) {
          const opArg = value.args[2].value, realArg = value.args[3].value
          if (opArg.kind !== 'literal' || realArg.kind !== 'literal') throw new Error('宽数值更新包含不支持的操作数')
          const op = opArg.value, isReal = realArg.value === 1
          const left = alloc(2), right = alloc(2)
          emitRawWide(value.args[0].value, type, left, cursor)
          emitRawWide(value.args[1].value, type, right, cursor)
          if (isReal) {
            code.push(0xf2, 0x0f, 0x10, 0x84, 0x24); int32(localBase + left * 4) // movsd xmm0, [left]
            code.push(0xf2, 0x0f, 0x10, 0x8c, 0x24); int32(localBase + right * 4) // movsd xmm1, [right]
            code.push(0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][op], 0xc1) // add/sub/mul/div xmm0, xmm1
            code.push(0xf2, 0x0f, 0x11, 0x84, 0x24); int32(localBase + out * 4) // movsd [out], xmm0
          } else {
            stackOperand(left, 0x48, 0x8b) // mov rax, [left]
            code.push(0x48, 0x8b, 0x8c, 0x24); int32(localBase + right * 4) // mov rcx, [right]
            if (op === 0) code.push(0x48, 0x01, 0xc8) // add rax, rcx
            else if (op === 1) code.push(0x48, 0x29, 0xc8) // sub rax, rcx
            else code.push(0x48, 0x0f, 0xaf, 0xc1) // imul rax, rcx
            storeRax(out)
          }
          return
        }
      }
      throw new Error('宽数值更新包含不支持的操作数')
    }

    function emitApplyWideOp(op: number, isReal: boolean, rhs: number): void {
      if (isReal) {
        code.push(0xf2, 0x0f, 0x10, 0x00) // movsd xmm0, [rax]
        code.push(0xf2, 0x0f, 0x10, 0x8c, 0x24)
        int32(localBase + rhs * 4) // movsd xmm1, [rhs]
        code.push(0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][op], 0xc1) // add/sub/mul/div xmm0, xmm1
        code.push(0xf2, 0x0f, 0x11, 0x00) // movsd [rax], xmm0
      } else {
        code.push(0x48, 0x89, 0xc2) // mov rdx, rax
        stackOperand(rhs, 0x48, 0x8b) // mov rax, [rhs]
        if (op === 0) code.push(0x48, 0x01, 0x02) // add [rdx], rax
        else if (op === 1) code.push(0x48, 0x29, 0x02) // sub [rdx], rax
        else code.push(0x48, 0x8b, 0x0a, 0x48, 0x0f, 0xaf, 0xc8, 0x48, 0x89, 0x0a) // mov rcx,[rdx]; imul rcx,rax; mov [rdx],rcx
      }
    }

    function emitStoreElementGeneric(statement: Extract<NativeStatement, { kind: 'storeElement' }>, scratchBase: number): void {
      elementAddress(statement.target, scratchBase)
      borrowElement(statement.target, true)
      highSlot = Math.max(highSlot, scratchBase + 2)
      stackOperand(scratchBase, 0x48, 0x89)
      emitValue(storedValue(statement.target.array, statement.value), scratchBase + 2)
      borrowElement(statement.target, false)
      if (statement.target.array.type === 'int' && statement.target.array.integerBytes === 1) code.push(0x0f, 0xb6, 0xc0)
      if (statement.target.array.type === 'int' && statement.target.array.integerBytes === 2) code.push(0x0f, 0xbf, 0xc0)
      moveRegister(1, scratchBase, false, true)
      if (isManaged(statement.target.array.type)) {
        code.push(0x48, 0x8b, 0x0a, 0x48, 0x89, 0x02)
        runtime.call('release')
      } else code.push(0x89, 0x02)
    }

    function emitWideUpdate(update: WideUpdate, scratch: number): void {
      const { target, op, isReal, right, statement } = update
      const rhs = scratch
      const cursor = { next: scratch + 2 }
      highSlot = Math.max(highSlot, scratch + 2)
      emitRawWide(right.value, target.type as 'long' | 'real', rhs, cursor)
      const slow = Symbol(), done = Symbol()
      variableOperand(target, 0x8b) // mov rax, [boxSlot]
      code.push(0x48, 0x85, 0xc0) // test rax, rax
      relative(slow, 0x0f, 0x84)
      code.push(0x83, 0x78, 0xf8, 0x01) // cmp dword [rax-8], 1
      relative(slow, 0x0f, 0x85)
      emitApplyWideOp(op, isReal, rhs)
      relative(done, 0xe9)
      mark(slow)
      emitValue(statement.value, scratch)
      if (isManaged(target.type) && statement.value.kind !== 'literal') {
        variableOperand(target, 0x8b, true)
        variableOperand(target, 0x89)
        runtime.call('release')
      } else {
        if (target.integerBytes === 1) code.push(0x0f, 0xb6, 0xc0)
        if (target.integerBytes === 2) code.push(0x0f, 0xbf, 0xc0)
        variableOperand(target, 0x89)
      }
      mark(done)
    }

    function emitWideElementUpdate(update: WideElementUpdate, scratch: number): void {
      const { target, op, isReal, right, statement } = update
      const addrSlot = scratch, rhs = scratch + 2
      const cursor = { next: scratch + 4 }
      highSlot = Math.max(highSlot, scratch + 4)
      const idxScratch = cursor.next
      cursor.next += 6
      highSlot = Math.max(highSlot, cursor.next)
      elementAddress(target, idxScratch)
      stackOperand(addrSlot, 0x48, 0x89) // save element address
      emitRawWide(right.value, target.array.type as 'long' | 'real', rhs, cursor)
      const slow = Symbol(), done = Symbol()
      stackOperand(addrSlot, 0x48, 0x8b) // rax = element address
      code.push(0x48, 0x8b, 0x00) // rax = [element] box pointer
      code.push(0x48, 0x85, 0xc0) // test rax, rax
      relative(slow, 0x0f, 0x84)
      code.push(0x83, 0x78, 0xf8, 0x01) // cmp dword [rax-8], 1
      relative(slow, 0x0f, 0x85)
      emitApplyWideOp(op, isReal, rhs)
      relative(done, 0xe9)
      mark(slow)
      emitStoreElementGeneric(statement, scratch)
      mark(done)
    }

    function forWideUpdate(stmt: Extract<NativeStatement, { kind: 'for' }>): WideUpdate | undefined {
      if (stmt.record) return
      if (stmt.step.kind !== 'literal' || (stmt.step.value !== 1 && stmt.step.value !== -1)) return
      if (stmt.body.length !== 1 || stmt.body[0].kind !== 'store') return
      const update = matchWideUpdate(stmt.body[0])
      if (!update) return
      const target = update.target
      if (target.storage === stmt.counter.storage && target.slot === stmt.counter.slot) return
      const value = update.right.value
      if (value.kind === 'string') return value.binary && Buffer.byteLength(value.value, 'latin1') === 8 ? update : undefined
      if (value.kind === 'runtime' && !value.scan && value.args.length === 1) {
        if (value.operation !== (target.type === 'long' ? 'toLong' : 'toReal')) return
        const arg = value.args[0].value
        if (arg.kind === 'literal') return update
        if (arg.kind === 'load' && arg.source.storage === stmt.counter.storage && arg.source.slot === stmt.counter.slot) return update
      }
      return undefined
    }

    function emitForWideUpdate(stmt: Extract<NativeStatement, { kind: 'for' }>, update: WideUpdate, fallback: Label, done: Label): void {
      const { target, op, isReal, right } = update
      const positive = stmt.step.kind === 'literal' && stmt.step.value > 0
      if (rawLocal(target)) variableOperand(target, 0x8d)
      else {
        variableOperand(target, 0x8b)
        code.push(0x48, 0x85, 0xc0); relative(fallback, 0x0f, 0x84)
        code.push(0x83, 0x78, 0xf8, 0x01); relative(fallback, 0x0f, 0x85)
      }
      code.push(0x49, 0x89, 0xc1) // mov r9, rax
      if (isReal) code.push(0xf2, 0x41, 0x0f, 0x10, 0x01) // movsd xmm0, [r9]
      else code.push(0x4d, 0x8b, 0x01) // mov r8, [r9]
      stackOperand(stmt.limitSlot, 0x8b); code.push(0x41, 0x89, 0xc3) // mov r11d, eax
      variableOperand(stmt.counter, 0x8b); code.push(0x41, 0x89, 0xc2) // mov r10d, eax
      let rhsCounter = false
      const value = right.value
      if (value.kind === 'runtime' && value.args.length === 1) {
        const arg = value.args[0].value
        if (arg.kind === 'load') rhsCounter = true
        else if (arg.kind === 'literal') {
          code.push(0xb8); int32(arg.value)
          if (isReal) code.push(0xf2, 0x0f, 0x2a, 0xc8) // cvtsi2sd xmm1, eax
          else code.push(0x48, 0x63, 0xc8) // movsxd rcx, eax
        }
      } else if (value.kind === 'string') {
        loadManaged(value.value, true)
        if (isReal) code.push(0xf2, 0x0f, 0x10, 0x08) // movsd xmm1, [rax]
        else code.push(0x48, 0x8b, 0x08) // mov rcx, [rax]
      }
      const loop = Symbol(), end = Symbol(), overflow = Symbol()
      code.push(0x45, 0x39, 0xda) // cmp r10d, r11d
      relative(end, 0x0f, positive ? 0x8f : 0x8c) // jg / jl
      mark(loop)
      if (isReal) {
        if (rhsCounter) code.push(0xf2, 0x41, 0x0f, 0x2a, 0xca) // cvtsi2sd xmm1, r10d
        code.push(0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][op], 0xc1) // add/sub/mul/div xmm0, xmm1
      } else if (rhsCounter) {
        code.push(0x49, 0x63, 0xc2) // movsxd rax, r10d
        if (op === 0) code.push(0x49, 0x01, 0xc0) // add r8, rax
        else if (op === 1) code.push(0x49, 0x29, 0xc0) // sub r8, rax
        else code.push(0x4c, 0x0f, 0xaf, 0xc0) // imul r8, rax
      } else {
        if (op === 0) code.push(0x49, 0x01, 0xc8) // add r8, rcx
        else if (op === 1) code.push(0x49, 0x29, 0xc8) // sub r8, rcx
        else code.push(0x4c, 0x0f, 0xaf, 0xc1) // imul r8, rcx
      }
      if (positive) code.push(0x41, 0x83, 0xc2, 0x01) // add r10d, 1
      else code.push(0x41, 0x83, 0xea, 0x01) // sub r10d, 1
      relative(overflow, 0x0f, 0x80) // jo
      code.push(0x45, 0x39, 0xda) // cmp r10d, r11d
      relative(loop, 0x0f, positive ? 0x8e : 0x8d) // jle / jge
      relative(end, 0xe9)
      mark(overflow)
      if (positive) code.push(0x41, 0x83, 0xea, 0x01)
      else code.push(0x41, 0x83, 0xc2, 0x01)
      mark(end)
      if (isReal) code.push(0xf2, 0x41, 0x0f, 0x11, 0x01) // movsd [r9], xmm0
      else code.push(0x4d, 0x89, 0x01) // mov [r9], r8
      code.push(0x44, 0x89, 0xd0) // mov eax, r10d
      variableOperand(stmt.counter, 0x89)
      relative(done, 0xe9)
    }

    function emitBlock(body: NativeStatement[], loop?: { next: Label; end: Label },scratchBase=fn.localCount): void {
      for (const stmt of body) {
        switch (stmt.kind) {
          case 'defaultReference': {
            const provided = Symbol()
            variableOperand(stmt.omitted, 0x8b)
            code.push(0x85, 0xc0)
            relative(provided, 0x0f, 0x84)
            stackOperand(stmt.fallback, 0x48, 0x8d)
            stackOperand(stmt.slot, 0x48, 0x89)
            mark(provided)
            break
          }
          case 'clear':
            variableOperand({ storage: 'local', slot: stmt.slot }, 0x8d, true)
            code.push(0x31, 0xd2, 0x41, 0xb8)
            int32(stmt.bytes)
            callImport('msvcrt.dll', 'memset')
            break
          case 'moveInts': {
            const done=Symbol()
            highSlot=Math.max(highSlot,scratchBase+5)
            emitValue(stmt.count,scratchBase)
            code.push(0x85,0xc0)
            relative(done,0x0f,0x84)
            code.push(0x48,0xc1,0xe0,2) // byte count
            stackOperand(scratchBase,0x48,0x89)
            const span=(a:NativeArray,offset:NativeValue)=>{
              emitValue(offset,scratchBase+4)
              variableOperand(a,0x8d,true)
              if(!a.length)code.push(0x48,0x8b,0x09)
              code.push(0x48,0x8d,0x04,0x81) // rax = base + index*4
            }
            span(stmt.dest,stmt.to)
            stackOperand(scratchBase+2,0x48,0x89)
            span(stmt.source,stmt.from)
            code.push(0x48,0x89,0xc2)
            moveRegister(0,scratchBase+2,false,true)
            moveRegister(2,scratchBase,false,true)
            callImport(stmt.direction==='copy'?'ucrtbase.dll':'msvcrt.dll','memmove')
            mark(done);break
          }
          case 'resize':
            highSlot = Math.max(highSlot, scratchBase + 1)
            emitValue(stmt.preserve, scratchBase)
            stackOperand(scratchBase, 0x89)
            emitValue(stmt.count, scratchBase + 1)
            code.push(0x89, 0xc2)
            moveRegister(2, scratchBase, false)
            resizeArray(stmt.array, stmt.location)
            if(stmt.depth){
              variableOperand(stmt.depth,0x8b)
              code.push(0x89,0x41,24)
            }
            if(stmt.width){
              variableOperand(stmt.width,0x8b)
              code.push(0x89,0x41,20)
            }
            break
          case 'append': {
            // 先求完全部实参，再扩一次容量。文本引用随写入移交给数组。
            const slots = evaluateArgs(stmt.array.single ? stmt.values.map(v => ({...v, value: storedValue(stmt.array, v.value)})) : stmt.values, scratchBase)
            const managed = isManaged(stmt.array.type)
            variableOperand(stmt.array, 0x8d, true)
            code.push(0x8b, 0x51, 8, 0x81, 0xc2)
            int32(slots.length)
            const grow = Symbol(), ready = Symbol()
            code.push(0x83, 0x79, 16, 0)
            relative(grow, 0x0f, 0x85)
            code.push(0x3b, 0x51, 12)
            relative(grow, 0x0f, 0x8f) // fixed (-1) or insufficient capacity
            // The following stores initialize every appended slot.
            code.push(0x89, 0x51, 8, 0x48, 0xc7, 0x41, 20)
            int32(0)
            relative(ready, 0xe9)
            mark(grow)
            code.push(0x41, 0xb8)
            int32(1)
            resizeArray(stmt.array, stmt.location)
            mark(ready)
            variableOperand(stmt.array, 0x8d, true)
            code.push(0x8b, 0x51, 8, 0x48, 0x8b, 0x09)
            code.push(0x48, 0x8d, 0x0c, managed ? 0xd1 : 0x91) // rcx 指向最后一个成员之后
            for (const [index, slot] of slots.entries()) {
              if (managed) code.push(0x48)
              stackOperand(slot, 0x8b)
              if (managed) code.push(0x48)
              code.push(0x89, 0x81)
              int32((index - slots.length) * (managed ? 8 : 4))
            }
            break
          }
          case 'storeElement': {
            const update = matchWideElementUpdate(stmt)
            if (update) emitWideElementUpdate(update, scratchBase)
            else emitStoreElementGeneric(stmt, scratchBase)
            break
          }
          case 'setProgress':
            highSlot = Math.max(highSlot, scratchBase + 1)
            emitValue(stmt.value, scratchBase)
            stackOperand(scratchBase, 0x89)
            selectControl(stmt.control)
            callImport('USER32.dll', 'GetDlgItem')
            code.push(0x48, 0x89, 0xc1, 0xba)
            int32(0x402) // PBM_SETPOS
            moveRegister(2, scratchBase, false)
            code.push(0x45, 0x31, 0xc9)
            callImport('USER32.dll', 'SendMessageW')
            break
          case 'setText': {
            if (stmt.text.kind === 'managed') {
              emitValue(stmt.text.value, scratchBase)
              code.push(0x49, 0x89, 0xc0)
              selectControl(stmt.control)
              runtime.call('writeControl')
              break
            }
            const buffer = localBase + Math.ceil(scratchBase / 2) * 8
            // emitControlText 会递归发射整数表达式，读取递归结束后的最大值。
            const required = emitControlText(asm, stmt.control, stmt.text.expression, buffer, formHandle, emitInteger)
            textBytes = Math.max(textBytes, required)
            break
          }
          case 'runtimeError':runtimeError(stmt.message);break
          case 'invalidSwap':
            runtimeError(stmt.location+'：整数不包含本地暂存的文本引用')
            break
          case 'store': {
            if (rawLocal(stmt.target)) {
              emitLong(stmt.value, scratchBase)
              variableOperand(stmt.target, 0x89)
              break
            }
            const fill = matchRefill(stmt)
            if (fill) {
              emitValue(fill.size, scratchBase)
              code.push(0x89, 0xc2, 0x41, 0xb8) // edx = length, r8d = byte
              int32(fill.byte)
              variableOperand(stmt.target, 0x8b, true)
              runtime.call('refill')
              variableOperand(stmt.target, 0x89)
              break
            }
            const update = matchWideUpdate(stmt)
            if (update) {
              emitWideUpdate(update, scratchBase)
              break
            }
            emitValue(storedValue(stmt.target, stmt.value), scratchBase)
            if (stmt.target.addressedWide && stmt.value.kind !== 'literal') {
              code.push(0x48,0x89,0xc2)
              variableOperand(stmt.target,0x8d,true)
              runtime.call(stmt.target.single?'storeSingle':'storeWide')
              break
            }
            if (isManaged(stmt.target.type) && stmt.value.kind !== 'literal') {
              variableOperand(stmt.target, 0x8b, true)
              variableOperand(stmt.target, 0x89)
              runtime.call('release')
              if (stmt.target.addressedBuffer) {
                variableOperand(stmt.target, 0x8d, true)
                runtime.call('normalizeBuffer')
              }
              break
            }
            // Legacy byte/short locals occupy a DWORD but narrow on assignment.
            if (stmt.target.integerBytes === 1) code.push(0x0f,0xb6,0xc0)
            if (stmt.target.integerBytes === 2) code.push(0x0f,0xbf,0xc0)
            variableOperand(stmt.target, 0x89)
            break
          }
          case 'call':
          case 'runtime':
            if (stmt.kind === 'call') callUser(stmt, scratchBase)
            else callRuntime(stmt, scratchBase)
            if (isManaged(stmt.resultType) && !(stmt.kind === 'call' && direct(stmt)?.result)) {
              code.push(0x48, 0x89, 0xc1)
              runtime.call('release')
            }
            break
          case 'trace':
            if (!stmt.probe) emitTrace(stmt.values, stmt.prefix)
            else {
              const point = stmt.probe
              const { node, tick } = point.layout
              const cursor: NativeSlot = { storage: 'local', type: 'text', slot: fn.localCount }
              highSlot = Math.max(highSlot, fn.localCount + 2)
              emitDebugProbe(point, {
                position: text => {
                  loadString(text, 'rcx')
                  moveRegister(0, node.slot + 2, true, true)
                },
                frames: () => {
                  const loop = Symbol(), done = Symbol()
                  variableOperand(node, 0x8d)
                  mark(loop)
                  code.push(0x48, 0x85, 0xc0)
                  relative(done, 0x0f, 0x84)
                  variableOperand(cursor, 0x89)
                  code.push(0x48, 0x8b, 0x50, 8)
                  loadString('%s', 'rcx')
                  callImport('msvcrt.dll', 'printf')
                  variableOperand(cursor, 0x8b)
                  code.push(0x48, 0x8b, 0x00)
                  relative(loop, 0xe9)
                  mark(done)
                },
                pause: target => {
                  const skip = Symbol()
                  callImport('kernel32.dll', 'GetTickCount')
                  variableOperand(tick, 0x3b)
                  relative(skip, 0x0f, 0x84)
                  variableOperand(tick, 0x89)
                  loadWide('YCIDE_PAUSE_FILE', 'rax')
                  code.push(0x48, 0x89, 0xc1)
                  callImport('msvcrt.dll', '_wgetenv')
                  code.push(0x48, 0x85, 0xc0)
                  relative(skip, 0x0f, 0x84)
                  code.push(0x48, 0x89, 0xc1, 0x31, 0xd2)
                  callImport('msvcrt.dll', '_waccess')
                  code.push(0x85, 0xc0)
                  relative(target, 0x0f, 0x84)
                  mark(skip)
                },
                wide: true, emit: (...bytes) => code.push(...bytes), mark,
                jump: (key, cc) => cc === undefined ? relative(key, 0xe9) : relative(key, 0x0f, cc),
                loadLimit: () => variableOperand(point.limit, 0x8b),
                saveLimit: () => variableOperand(point.limit, 0x89),
                print: format => { loadString(format, 'rcx'); callImport('msvcrt.dll', 'printf') },
                readCommand: () => {
                  code.push(0x31, 0xc9)
                  callImport('msvcrt.dll', 'fflush')
                  variableOperand(node, 0x8d, true)
                  callImport('yc-debug-v1.dll', 'yc_inspect')
                },
              })
            }
            break
          case 'inlineBytes': for (const byte of stmt.bytes) code.push(byte); break
          case 'return':
            if (longs.result) emitLong(stmt.value, fn.localCount)
            else emitValue(stmt.value, fn.localCount)
            relative(epilogue, 0xe9)
            break
          case 'if': {
            const otherwise = Symbol()
            const end = Symbol()
            const swap = !fn.debugLayout && checkedSwap(stmt)
            if (swap) {
              highSlot = Math.max(highSlot,scratchBase+2)
              elementAddress(swap.left,scratchBase)
              stackOperand(scratchBase,0x48,0x89)
              elementAddress(swap.right,scratchBase+2)
              moveRegister(0,scratchBase,false,true) // RCX = left, RAX = right
              code.push(0x8b,0x11,0x3b,0x10)
              relative(otherwise,0x0f,swap.skip)
              moveRegister(1,swap.tmp.slot,true)
              // R8D = right value. Write left then right, keeping the old left in EDX.
              code.push(0x44,0x8b,0x00,0x44,0x89,0x01,0x89,0x10)
              emitBlock(stmt.yes.slice(3),loop,scratchBase)
            } else {
              branchIfZero(stmt.condition, otherwise, scratchBase)
              emitBlock(stmt.yes, loop, scratchBase)
            }
            if (stmt.no.length) relative(end, 0xe9)
            mark(otherwise)
            emitBlock(stmt.no, loop, scratchBase)
            mark(end)
            break
          }
          case 'while':
          case 'do': {
            const head = Symbol()
            const test = Symbol()
            const end = Symbol()
            if (emitReduction(stmt, {
              emit: (...bytes) => code.push(...bytes), variableOperand, int32, relative, mark, afterSlow: end,
              constant(bits, reg) {
                code.push(0x48, 0xb8, ...Buffer.from(bits, 'latin1'), 0x66, 0x48, 0x0f, 0x6e, 0xc0 + reg * 8)
              },
              spill(target, reg) {
                const slot = scratchBase + reg * 2
                highSlot = Math.max(highSlot, slot + 2)
                code.push(0xf2, 0x0f, 0x11, 0x84 + reg * 8, 0x24)
                int32(localBase + slot * 4)
                return () => {
                  moveRegister(0, slot, false, true)
                  runtime.call('boxBits')
                  variableOperand(target, 0x8b, true)
                  variableOperand(target, 0x89)
                  runtime.call('release')
                }
              },
            })) break
            if (stmt.kind === 'while') relative(test, 0xe9)
            mark(head)
            emitBlock(stmt.body, { next: test, end }, scratchBase)
            mark(test)
            const cc = compareBranch(stmt.condition, true, v => emitValue(v, scratchBase),
              n => { code.push(0x3d); int32(n) }, s => variableOperand(s, 0x3b))
            if (cc !== undefined) relative(head, 0x0f, cc)
            else if (stmt.condition.kind === 'literal') {
              if (stmt.condition.value) relative(head, 0xe9)
            } else {
              emitValue(stmt.condition, scratchBase)
              code.push(0x85, 0xc0)
              relative(head, 0x0f, 0x85)
            }
            mark(end)
            break
          }
          case 'for': {
            const lowered = !fn.debugLayout && lowerCountedLoop(stmt)
            if (lowered) {
              const fallback = () => emitBlock(lowered, undefined, scratchBase)
              if (!emitLinearLoop(stmt, {
                emit:(...bytes)=>code.push(...bytes),int32,mark,relative,variableOperand,
              },fallback)) fallback()
              break
            }
            const test = Symbol()
            const descending = Symbol()
            const enter = Symbol()
            const next = Symbol()
            const end = Symbol()
            // 先按源代码顺序计算边界，再写循环变量，内层循环使用独立槽。
            highSlot = Math.max(highSlot, fn.localCount + 1)
            emitValue(stmt.start, fn.localCount)
            stackOperand(fn.localCount, 0x89)
            emitValue(stmt.limit, fn.localCount + 1)
            stackOperand(stmt.limitSlot, 0x89)
            emitValue(stmt.step, fn.localCount + 1)
            if (stmt.step.kind !== 'literal') requireNonZero(stmt.location + '：变量循环的递增值不能为 0')
            stackOperand(stmt.stepSlot, 0x89)
            stackOperand(fn.localCount, 0x8b)
            variableOperand(stmt.counter, 0x89)
            const update = forWideUpdate(stmt)
            let fastDone: symbol | undefined
            if (update) {
              const fallback = Symbol()
              fastDone = Symbol()
              emitForWideUpdate(stmt, update, fallback, fastDone)
              mark(fallback)
            }
            mark(test)
            stackOperand(stmt.stepSlot, 0x8b)
            code.push(0x85, 0xc0)
            relative(descending, 0x0f, 0x88) // js
            variableOperand(stmt.counter, 0x8b)
            stackOperand(stmt.limitSlot, 0x3b)
            relative(end, 0x0f, 0x8f) // jg
            relative(enter, 0xe9)
            mark(descending)
            variableOperand(stmt.counter, 0x8b)
            stackOperand(stmt.limitSlot, 0x3b)
            relative(end, 0x0f, 0x8c) // jl
            mark(enter)
            if (stmt.record) variableOperand(stmt.record, 0x89)
            emitBlock(stmt.body, { next, end })
            mark(next)
            variableOperand(stmt.counter, 0x8b)
            stackOperand(stmt.stepSlot, 0x03)
            relative(end, 0x0f, 0x80) // jo，跨过整数上下界时结束，不能回绕后继续循环
            variableOperand(stmt.counter, 0x89)
            relative(test, 0xe9)
            mark(end)
            if (fastDone) mark(fastDone)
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

    const debug = fn.debugLayout
    if (debug) {
      variableOperand(debug.top, 0x8b)
      variableOperand(debug.node, 0x89)
      loadString('', 'rcx')
      moveRegister(0, debug.node.slot + 2, true, true)
      // Load the IAT entry without calling the getter during frame setup.
      for (const dll of new Set(debug.slots.map(s => s.bridge))) if (dll) {
        code.push(0x48, 0x8b, 0x05)
        imports.push({ offset: code.length, dll, name: 'yc_invoke' })
        int32(0)
      }
      debug.slots.forEach(({ tag, source }, i) => {
        loadString(source && rawLocal(source) ? 'L' + tag.slice(1) : tag, 'rcx')
        moveRegister(0, debug.node.slot + 4 + 4 * i, true, true)
        if (source) variableOperand(source, 0x8d)
        else { code.push(0x48, 0x8d, 0x84, 0x24); int32(formHandle) }
        stackOperand(debug.node.slot + 6 + 4 * i, 0x48, 0x89)
      })
      code.push(0x31, 0xc0)
      stackOperand(debug.node.slot + 4 + debug.slots.length * 4, 0x48, 0x89)
      variableOperand(debug.node, 0x8d)
      variableOperand(debug.top, 0x89)
    }
    if (fn.finalizers?.length || !emitRegisterLoop(fn.body, {
      emit: (...bytes) => code.push(...bytes), variableOperand, int32, relative, mark
    }, emitImmediate)) emitBlock(fn.body)
    mark(epilogue)
    releaseLocals()
    if (debug) {
      code.push(0x49, 0x89, 0xc3) // preserve return value in r11
      variableOperand(debug.node, 0x8b)
      variableOperand(debug.top, 0x89)
      code.push(0x4c, 0x89, 0xd8)
    }
    const stackBytes = Math.ceil((Math.max(textBytes, localBase + highSlot * 4) + 8) / 16) * 16 - 8
    if (stackBytes > 0xffff*8) fail(fn.location, '子程序「' + fn.name + '」的栈帧超过当前展开信息的大小限制', 'x64.stack')
    for (const { offset, position } of incoming) patchInt32(offset, stackBytes + 8 + position * 8)
    code.push(0x48, 0x81, 0xc4) // add rsp, imm32; ret
    int32(stackBytes)
    code.push(0xc3)
    frame(start, stackBytes)
  }

  runtime.emitUsed()
  const bytes = Buffer.from(code)
  for (const { offset, label } of fixups) {
    const address = labels.get(label)
    if (address === undefined) throw new Error(`找不到原生跳转目标「${String(label)}」`)
    bytes.writeInt32LE(address - (offset + 4), offset)
  }
  return { bytes, frames, exports, imports, strings, staticRefs, staticBytes: staticCount * 4, subsystem: program.window ? 2 : 3 }
}
