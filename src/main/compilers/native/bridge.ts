import catalog from '../../../../resources/native/catalog.json'
import { nativeType } from './declarations'
import { fail } from './diagnostic'
import type { NativeType, RuntimeCall, TypedValue } from './ir'

export interface Method {
  paramNames?: (string|null)[]
  name: string
  op: number
  event?: string
  aliases?: string[]
  owner: string
  params: [string, number, number, number][]
  array: boolean
  table: boolean
  coreHost?: boolean
  variadic?: boolean
  ret: string
}
export interface Library {
  notifications?: Record<string,{name:string;alias?:string;op:number;mode:number;id:number;type?:string;params?:{name:string;type:string}[]}[]>
  surfaces?: Record<string,number>
  enums?: string[]
  external?: boolean
  dll: string
  sha256: string
  constructors: Record<string, number>
  methods: Method[]
  units?: { name: string; className: string; style: number; click?: boolean }[]
  properties?: { owner: string; name: string; type: string; read: number; write: number }[]
  constants?: [string, string, string][]
}
const builtins = catalog as unknown as Record<string, Library>
export let adapters = builtins
// Compilation and code emission are synchronous. Restore even on failed or nested builds.
export function withAdapters<T>(extra: Record<string, Library>, build: () => T): T {
  const previous = adapters
  adapters = { ...builtins, ...extra }
  try { return build() } finally { adapters = previous }
}
export const tag = { int: 1, bool: 2, text: 3, bytes: 4, object: 5, long: 6, real: 7 }
export function bridgeType(name: string): NativeType {
  if (['字节型', '短整数型', '无返回值'].includes(name)) return 'int'
  return nativeType(name) ?? 'object'
}
export function findOwner(name: string, enabled: ReadonlySet<string>, location: string): Library | undefined {
  const candidates = Object.entries(adapters).filter(([, lib]) => Object.prototype.hasOwnProperty.call(lib.constructors, name))
  const selected = candidates.filter(([id]) => enabled.has(id))
  if (!selected.length && candidates.some(([id]) => id === 'krnln')) return adapters.krnln
  if (selected.length > 1 || (!selected.length && candidates.length > 1)) {
    fail(location, '「' + name + '」存在同名类型，请仅声明一个支持库：' + candidates.map(([id]) => id).join('、'))
  }
  return selected[0]?.[1] ?? candidates[0]?.[1]
}
export function invoke(lib: Library, op: number, args: TypedValue[], resultType: NativeType, tags: number[]): RuntimeCall {
  return { kind: 'runtime', operation: 'bridge', bridge: { dll: lib.dll, op, tags }, resultType, args }
}
