import type { Assembler32 } from './i386Assembler'

// ABI metadata for the two original x86 support objects. The declarations
// in lib/{sqlite3,sqlitedb}/impl/windows.cpp now use WINAPI. New objects
// must be reviewed separately and must not inherit these legacy bindings.
const legacySqlite:Record<string,string>={
  'yc-sqlite3-v1.dll':'4233a47063bdf7e7ddf9ea4debe5ac50436bde6d37a2ff4ed45aa8fe3c07acfc',
  'yc-sqlitedb-v1.dll':'c67290e18fb66ffaebb9506be7485e85ed0bf79012d8d17a2c797c4328ecd822',
}
export function legacyDatabase(name:string){
  return Object.prototype.hasOwnProperty.call(legacySqlite,name)
}
export function sqliteApiSymbol(name:string,hash:string){
  if(legacySqlite[name]!==hash)throw Error('SQLite 运行库 ABI 已更改，请更新链接清单')
  return 0x43030 // ycsql::api, first two fields are dll and ok
}

// Argument sizes in stack words, in declaration order. A double or int64
// consumes two words. Keep the returned EDX:EAX pair for last_insert_rowid.
const methods:[string,number][]=[
  ['open_v2',4],['close_v2',1],['exec',5],['prepare16_v2',5],
  ['busy_timeout',2],['errcode',1],['errmsg16',1],['last_insert_rowid',1],
  ['finalize',1],['step',1],['column_count',1],['column_type',2],
  ['column_name16',2],['column_text16',2],['column_blob',2],
  ['column_bytes',2],['column_bytes16',2],['bind_parameter_count',1],
  ['bind_parameter_name',2],['bind_text16',5],['bind_blob',5],
  ['bind_double',4],['bind_int64',4],
]

// Initialize the statically linked C++ API object with native cdecl wrappers
// for the system stdcall exports. No additional DLL or compiler is needed.
export function initializeSqlite(a:Assembler32,name:string,definitions:(()=>void)[]){
  const table=a.temp(()=>a.symbol(name,'$sqliteApi'))
  for(const [i,[fn,count]] of methods.entries()){
    const id=Symbol(fn)
    a.store(table,a.pointer(id),8+i*4)
    definitions.push(()=>{
      a.begin(id)
      a.api('winsqlite3.dll','sqlite3_'+fn,Array.from({length:count},(_,i)=>a.arg(i)))
      a.end()
    })
  }
}
