export const ADDRESS_RETURN_COMMANDS = new Set(['取变量地址', '取变量数据地址', '申请内存', '取指针地址'])

export function addressAssignmentError(type: string, x86: boolean, target?: string): string | undefined {
  if (!type || type === '指针型' || type === '长整数型' || (x86 && type === '整数型')) return
  const required = x86 ? 'x86 的 32 位地址需要整数型或长整数型' : 'x64 的 64 位地址需要长整数型'
  const variable = target ? '，变量“' + target + '”' : ''
  return required + variable + '，不能截断为' + type + '。版本 3 也可使用指针型'
}
