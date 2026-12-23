// Adapter handles refer to COM interfaces in the current apartment. Never
// dispatch an arbitrary vtable index or convert a 64-bit interface to int.
const methods=new Map<string,string>([
  ['COM_连接命名空间','返回 (__ycNamespace (名字空间))'],
  ['取变体型指针','返回 (__ycVariantBuffer (变体型))'],
  ['取对象指针','返回 (__ycCapture (对象数据))'],
  ['COM_AddRef','返回 (__ycRef (this_, 真))'],
  ['COM_Release','返回 (__ycRef (this_, 假))'],
  ['SafeRelease',`.局部变量 计数, 整数型
计数 = __ycRef (pObj, 假)
pObj = 0
返回 (计数)`],
  ['COM_QueryInterface','返回 (__ycQuery (this_, refiid_, pvoid_))'],
  ['CallObject','返回 (__ycUnknown (对象指针, 方法索引, 附加参数1, 附加参数2))'],
  ['COM_调用COM方法','返回 (__ycUnknown (pThis, Index - 1, arg1, arg2))'],
])

export function localInterface(name:string){
  return methods.has(name)
}
export function adaptComRefs(name:string,part:string){
  const method=methods.get(name)
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  return method&&header?header+method+'\n':part
}
