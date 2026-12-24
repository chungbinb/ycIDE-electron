// The legacy pointer ABI is an integer. These helpers use stable local
// buffers on both targets. Arguments passed by reference are snapshots of
// the input value, never automatic write-back to a stack slot.
const buffers = new Map<string,string>([
  ['取指针_通用型','__ycSnapshot (变量, 真)'],
  ['取数据_通用型','__ycSnapshot (数据, 假)'],
  ['取指针_通用型_数组','__ycSnapshotArray (变量, 真)'],
  ['取数据_通用型_数组','__ycSnapshotArray (数据, 假)'],
  ['取变量堆栈地址_字节集','__ycSnapshot (字节集变量, 真)'],
  ['内存_申请内存','__ycAllocate (参_长度)'],
  ['内存_拷贝字节集','__ycBuffer (参_字节集)'],
  ['内存_修改内存','__ycCopyBytes (参_目的地址, 参_字节集, 参_长度)'],
  ['取指针地址_字节集型','__ycBuffer (欲取地址的数据)'],
  ['取指针_字节集型','__ycBuffer (字节集)'],
  ['字节集_取指针','__ycBuffer (字节集)'],
  ['取指针字节集_','__ycBuffer (参数_字节集)'],
  ['取指针_文本型','__ycStringBuffer (文本)'],
  ['取指针文本_','__ycStringBuffer (参数_文本)'],
  ['取指针整数_','__ycIntBuffer (参数_整数)'],
  ['取指针小数_','__ycRealBuffer (参数_小数, 假)'],
  ['取指针双精度_','__ycRealBuffer (参数_双精度小数, 真)'],
  ['指针_到文本','__ycReadString (文本指针, 假)'],
  ['文本_指针到文本W','__ycReadString (Unicode内存指针, 真)'],
  ['文本_文本比较W','__ycCompareWide (待比较文本一, 待比较文本二, 是否区分大小写)'],
  ['指针_到整数','__ycReadInt (整数指针, 0, 4)'],
  ['指针_到字节型_汇编','__ycReadInt (指针, 0, 1)'],
  ['指针_到短整数型_汇编','__ycReadInt (指针, 0, 2)'],
  ['指针_到逻辑型_汇编','__ycReadInt (指针, 0, 4) != 0'],
  ['指针_到小数型_汇编','__ycReadReal (指针, 假)'],
  ['指针_到双精度小数型_汇编','__ycReadReal (指针, 真)'],
  ['指针_到日期时间型_汇编','__ycReadReal (指针, 真)'],
  ['指针_到长整数型_汇编','__ycReadLong (指针)'],
])
for(const [suffix,width] of [['',4],['_short',2],['_byte',1]] as const){
  buffers.set('__get'+suffix,'__ycReadInt (lpAddr, offset, '+width+')')
  buffers.set('__set'+suffix,'__ycWriteInt (lpAddr, offset, '+width+', value)')
}
// Internal legacy routines can feed DLL-owned addresses into these APIs or
// expect a write to mutate a variable. Do not bind those call sites silently.
export function needsBufferContract(name:string){
  return buffers.has(name)||name==='内存_写到内存'||name==='指针到变量'
}

export function adaptBufferMethod(owner:string,name:string,part:string){
  if(owner!=='类_内存')return part
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  switch(name){
    case '读文本':return header+'返回 (到文本 (__ycLocalView (进程ID, 内存地址, 长度, 真)))\n'
    case '读字节集':return header+'返回 (__ycLocalView (进程ID, 内存地址, 长度, 假))\n'
    case '读日期时间':
    case '读双精度小数':return header+`.局部变量 数据块, 字节集
数据块 = __ycLocalView (进程ID, 地址, 8, 假)
.如果真 (取字节集长度 (数据块) != 8)
    返回 (${name==='读日期时间'?'到时间 (0)':'0'})
.如果真结束
返回 (取字节集数据 (数据块, #${name==='读日期时间'?'日期时间型':'双精度小数型'}, 1))
`
    case '搜索':return header+`.局部变量 匹配项, 字节集
.局部变量 序号, 整数型
清除数组 (结果数组)
匹配项 = __ycLocalMatches (进程ID, 搜索内容)
.计次循环首 (取字节集长度 (匹配项) ÷ 4, 序号)
    加入成员 (结果数组, 取字节集数据 (匹配项, #整数型, 序号 * 4 - 3))
.计次循环尾 ()
返回 (取数组成员数 (结果数组))
`
    default:return part
  }
}

export function adaptBuffer(name:string,part:string){
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  if(name==='指针到变量')return header+'变量 = __ycReadLike (指针, 变量)\n'
  if(name==='内存_写到内存')return header+'__ycMove (参_目的地址, 参_源地址, 参_长度)\n'
  const expr=buffers.get(name)
  if(expr)return header+'返回 ('+expr+')\n'
  // Preserve existing DLL-provided buffers on the legacy path. Only use the
  // checked runtime for data created through this adapter.
  if(name==='指针_到字节集')return part.replace(/^(?=_Local_\w+ = API_取空白字节集)/m,
    '.如果真 (__ycBufferValid (字节集指针))\n    返回 (__ycBufferBytes (字节集指针, 数据长度))\n.如果真结束\n')
  return part
}
