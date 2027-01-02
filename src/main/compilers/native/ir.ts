export type NativeType = 'int' | 'bool' | 'text' | 'bytes' | 'object' | 'long' | 'real'
export const typeName = { int: '整数型', bool: '逻辑型', text: '文本型', bytes: '字节集', object: '支持库对象', long: '长整数型', real: '双精度小数型' }
export function isManaged(type: NativeType | undefined): boolean {
  return type === 'long' || type === 'real' || type === 'object' || type === 'text' || type === 'bytes'
}
/** 栈和静态区按 4 字节编号。文本、字节集各占两个槽，保存一个 64 位指针。 */
export function slotCount(type: NativeType): number {
  return isManaged(type) ? 2 : 1
}
// 动态数组描述符由数据指针、成员数、容量和元素地址借用计数组成。
// 列数和第三维长度分别位于偏移 20、24，结尾保留 4 字节对齐。
export const ARRAY_SLOTS = 8
export function storageSlots(type: NativeType, length?: number): number {
  return length === 0 ? ARRAY_SLOTS : slotCount(type) * (length ?? 1)
}
export interface DebugLayout {
  top: NativeSlot
  tick: NativeSlot
  node: NativeSlot
  slots: { tag: string; source?: NativeSlot; bridge?: string }[]
}
export interface DebugProbe {
  layout: DebugLayout
  name: string
  file: string
  line: number
  stop: boolean
  limit: NativeSlot
}
export interface TypedValue {
  objectName?: string
  type: NativeType
  value: NativeValue
}

export interface NativeParameter {
  integerBytes?: 1 | 2
  single?: boolean
  menu?: boolean
  procedure?: boolean
  textHandler?: boolean
  generic?: boolean
  objectName?: string
  recordName?: string
  name: string
  type: NativeType
  location: string
  byRef: boolean
  optional: boolean
  array: boolean
}

export interface NativeCall {
  single?: boolean
  prepareRow?: NativeStatement[]
  writeRow?: NativeStatement[]
  ownerHandle?: NativeValue
  form?: string
  callbackSlot?: number
  kind: 'call'
  name: string
  args: TypedValue[]
  resultType?: NativeType
  location: string
}

export type RuntimeOperation =
  | 'textReal' | 'shiftLeft' | 'shiftRight' | 'joinWord' | 'joinByte'
  | 'setByte' | 'webViewVersion' | 'spaces' | 'trimText' | 'bitAnd' | 'bitOr' | 'bitXor'
  | 'writeStandard' | 'uppercase' | 'lowercase'
  | 'exitProcess' | 'closeForm' | 'directory' | 'tick' | 'arrayDataPointer' | 'automationPointer' | 'slotPointer' | 'bufferSlot' | 'singlePointer' | 'bufferPointer' | 'numberPointer' | 'perfCount' | 'perfFrequency' | 'cpuName' | 'cpuVendor' | 'cpuFeature' | 'swap16' | 'swap32' | 'swap64' | 'timestampCounter' | 'removeFile'
  | 'wideText' | 'realToLong' | 'longToReal' | 'narrowInt' | 'toLong' | 'toReal' | 'roundSingle' | 'wideMath' | 'wideCompare' | 'tableIndex' | 'matrixSize'
  | 'cnConvert' | 'xpStyle' | 'iconvOpen' | 'iconvRun' | 'iconvClose' | 'iconvConvert' | 'byteAt'
  | 'concat' | 'equal' | 'byteLength' | 'blank' | 'integerBytes' | 'textBytes' | 'decode'
  | 'byteMid' | 'byteRight' | 'readByte' | 'readShort' | 'readInt' | 'readLong' | 'textLong'
  | 'length' | 'codePoint' | 'character' | 'mid' | 'right' | 'find'
  | 'integerText' | 'booleanText' | 'readFile' | 'writeFile' | 'exists'

export interface RuntimeCall {
  scan?: { begin: RuntimeCall; condition: NativeValue; accept: RuntimeCall; next: RuntimeCall }
  kind: 'runtime'
  operation: RuntimeOperation | 'bridge' | 'dll'
  byteBuffer?: 'input'|'output'
  dll?: import('./dll').DllCommand
  dllPrepare?: NativeStatement[]
  dllWriteBack?: NativeStatement[]
  dllRecords?: Map<number, { indexed?: boolean; instance?: boolean; copyBack?: boolean; size: number; fields: { offset: number; width: number; slot: NativeSlot }[] }>
  bridge?: { dll: string; op: number; tags: number[] }
  args: TypedValue[]
  resultType: NativeType
}

export interface NativeSlot {
  /** Private stable storage for addressable floats (4 bytes), doubles, dates and long integers (8 bytes). */
  addressedWide?: boolean
  /** A retained alias would let later pointer writes mutate a text copy. */
  addressedBuffer?: boolean
  single?: boolean
  menu?: boolean
  storage: 'local' | 'static'
  slot: number
  type?: NativeType
  /** 未指定为标量，0 为动态数组或借入的数组描述符，正数为内联定长数组。 */
  length?: number
  initialLength?: number
  initialWidth?: number
  integerBytes?: number
  columns?: number
  depth?: number
  initialDepth?: number
  objectName?: string
  windowProc?: { symbol?: string }
  objectDll?: string
  indirect?: boolean
}

export type NativeArray = NativeSlot & { length: number; type: NativeType }
export interface NativeElement {
  array: NativeArray
  index: NativeValue
  location: string
}

export type ArithmeticOperator = '+' | '-' | '*'
export type ComparisonOperator = '==' | '!=' | '<' | '<=' | '>' | '>='

export type NativeValue =
  | { kind: 'sequence'; statements: NativeStatement[]; result: NativeValue }
  | { kind: 'select'; index: NativeValue; options: NativeValue[]; location: string }
  | { kind: 'choose'; condition: NativeValue; yes: NativeValue; no: NativeValue }
  | { kind: 'widget'; control: number; form?: string }
  /** 以长整数返回的 Windows ABI 入口。内部 callback 仍可携带隐藏参数。 */
  | { kind: 'procedureAddress'; symbol: string }
  | { kind: 'callback'; symbol: string; slot?: number; foreign?: { form?:string; args:number; stackArgs:number } }
  | { kind: 'control'; control: number }
  | { kind: 'element'; target: NativeElement }
  | { kind: 'arrayPointer'; array: NativeArray; populate?: NativeValue; literal?: {items:TypedValue[];location:string} }
  | { kind: 'arrayCount' | 'arrayWidth' | 'arrayDepth'; array: NativeArray }
  | { kind: 'address'; target: NativeSlot | NativeElement; initialValue?: NativeValue }
  | { kind: 'string'; value: string; binary?: boolean }
  | RuntimeCall
  | { kind: 'literal'; value: number }
  | { kind: 'load'; source: NativeSlot }
  | NativeCall
  | { kind: 'unary'; operator: '-' | '!'; operand: NativeValue }
  | { kind: 'divide'; operator: '/' | '%'; left: NativeValue; right: NativeValue; location: string }
  | { kind: 'binary'; operator: ArithmeticOperator | ComparisonOperator | '&&' | '||'; left: NativeValue; right: NativeValue }

// Preserve the shared real ABI. Narrow through a new value, never mutate a borrowed box.
export function storedValue(target: { single?: boolean }, value: NativeValue): NativeValue {
  if (!target.single || value.kind === 'literal' || (value.kind === 'runtime' && value.operation === 'roundSingle')) return value
  return { kind: 'runtime', operation: 'roundSingle', resultType: 'real', args: [{ type: 'real', value }] }
}

export type RealExpression =
  | { kind: 'constant'; value: number }
  | { kind: 'integer'; value: NativeValue }
  | { kind: 'parse'; control: number }
  | { kind: 'math'; operation: 'sqrt' | 'sin' | 'cos' | 'tan' | 'atan' | 'log' | 'exp'; arg: RealExpression }
  | { kind: 'operation'; operator: '+' | '-' | '*' | '/' | 'pow'; left: RealExpression; right: RealExpression }

export type ControlText =
  | { kind: 'managed'; value: NativeValue }
  | { kind: 'format'; expression: RealExpression }

export type NativeStatement =
  | { kind: 'inlineBytes'; bytes: number[]; x86RecordBase?: NativeSlot }
  | { kind: 'runtimeError'; message:string }
  | { kind: 'setProgress'; control: number; value: NativeValue }
  | { kind: 'setText'; control: number; text: ControlText }
  | { kind: 'invalidSwap'; location: string }
  | { kind: 'store'; target: NativeSlot; value: NativeValue }
  | { kind: 'clear'; slot: number; bytes: number }
  | { kind: 'defaultReference'; slot: number; fallback: number; omitted: NativeSlot }
  | { kind: 'storeElement'; target: NativeElement; value: NativeValue }
  // Checked 32-bit scalar spans only. Offsets and count are in elements, zero-based.
  | { kind: 'moveInts'; direction:'copy'|'left'|'right'; dest:NativeArray; source:NativeArray; to:NativeValue; from:NativeValue; count:NativeValue }
  | { kind: 'resize'; array: NativeArray; width?: NativeSlot; depth?: NativeSlot; preserve: NativeValue; count: NativeValue; location: string }
  | { kind: 'append'; array: NativeArray; values: TypedValue[]; location: string }
  | NativeCall
  | RuntimeCall
  | { kind: 'trace'; values: TypedValue[]; prefix?: string; probe?: DebugProbe }
  | { kind: 'if'; condition: NativeValue; yes: NativeStatement[]; no: NativeStatement[] }
  | { kind: 'while' | 'do'; condition: NativeValue; body: NativeStatement[] }
  | {
      kind: 'for'
      location: string
      counter: NativeSlot
      record?: NativeSlot
      start: NativeValue
      limit: NativeValue
      step: NativeValue
      limitSlot: number
      stepSlot: number
      body: NativeStatement[]
    }
  | { kind: 'break' | 'continue' }
  | { kind: 'return'; value: NativeValue }

export interface NativeFunction {
  callbackEntry?: { symbol: string; form?: string }
  debugLayout?: DebugLayout
  initializedScalarFrame?: boolean
  preserveX86Ebx?: boolean
  legacyByteText?: boolean
  name: string
  module: string
  version: import('../../../shared/languageVersion').LanguageVersion
  exportName?: string
  exported: boolean
  location: string
  parameters: NativeParameter[]
  resultType?: NativeType
  maxCallArgs: number
  finalizers?: NativeStatement[]
  managedLocals: NativeSlot[]
  /** 形参占用最前面的槽，随后为清零的局部变量。 */
  localCount: number
  body: NativeStatement[]
}

export interface NativeProgram {
  /** 导入工程（代码页 936）保留易语言取文本中间原语义：起始位置 0 或负数返回空文本。 */
  legacyTextPositions?: boolean
  runtimeInitializers?: string[]
  entry: string
  functions: NativeFunction[]
  staticCount: number
  managedStatics: NativeSlot[]
  window?: NativeWindow
}

export interface NativeMenuItem {
  hidden?: boolean
  name: string
  caption: string
  flags: number
  children: NativeMenuItem[]
}

export interface NativeWindow {
  placement?: 'center' | { x: number; y: number }
  borderless?: boolean
  backgroundMusic?: Buffer
  menu?: NativeMenuItem[]
  menuEvents?: string[]
  sourceFile?: string
  secondary?: NativeWindow[]
  usesLoad?: boolean
  loadsFromEntry?: boolean
  handlers?: Map<string,string>
  name: string
  title: string
  width: number
  height: number
  controls: Array<{
    name: string
    binding?: {source:string;column:string}
    className: string
    originalType?: string
    parentIndex?: number
    markText?: string
    progress?: {style:number;exStyle:number;min:number;max:number;position:number}
    standard?: { type: string; settings: Record<string,unknown> }
    checked?: boolean
    buttonImages?: Buffer
    spriteRotation?: {angle:number; follow:boolean}
    nativeLists?: Map<string,Buffer>
    nativeSlot?: NativeSlot & {type:'object'}
    buttonStyle?: number
    adapter?: { id: string; type: string; dll: string; style: number; click?: boolean }
    librarySettings?: Record<string, unknown>
    initialProps?: [number, number][]
    text: string
    x: number
    y: number
    width: number
    height: number
    visible: boolean
    disabled: boolean
    multiline?: boolean
    font?: import('../../../shared/fontSpec').FontSpec
    align?: number
  }>
}
