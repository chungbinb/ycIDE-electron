import { expect, it } from 'vitest'
import { prepareI386, staticPath } from '../../src/main/compilers/native/staticCoff'
import { readDllCommands, type DllCommand } from '../../src/main/compilers/native/dll'

it('静态库依赖与修饰符号分别保留，路径不能越过工程目录',()=>{
  const commands=new Map<string,DllCommand>()
  readDllCommands('命令.ell','.DLL命令 求和, 整数型, lib/a.lib, lib/b.lib, @_sum',commands)
  expect(commands.get('求和')).toMatchObject({staticFiles:['lib/a.lib','lib/b.lib'],entry:'@_sum'})
  expect(staticPath('lib\\sub\\a.obj')).toBe(true)
  for(const path of ['lib/../a.lib','C:\\a.lib','lib/x.obj.exe','lib/a.dll'])expect(staticPath(path)).toBe(false)
})

it('仅在 x86 COFF 的 .drectve 节副本中移除旧 CRT 请求',()=>{
  const command='-defaultlib:LIBCMT -defaultlib:OLDNAMES '
  const data=Buffer.alloc(60+command.length*2)
  data.writeUInt16LE(0x14c)
  data.writeUInt16LE(1,2)
  data.write('.drectve',20)
  data.writeUInt32LE(command.length,36)
  data.writeUInt32LE(60,40)
  data.write(command.repeat(2),60)
  expect(prepareI386(data).toString('ascii',60)).toBe(' '.repeat(command.length)+command)
  expect(data.toString('ascii',60)).toBe(command.repeat(2))
  data.write('-other',60)
  expect(()=>prepareI386(data)).toThrow('未支持的链接指令')
  data.writeUInt16LE(0x8664)
  expect(()=>prepareI386(data)).toThrow('x86')
})
