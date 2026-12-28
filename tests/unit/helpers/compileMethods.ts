import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { canBuild, type nativeLibrary } from './nativeLibrary'

export function compileMethods(lib: ReturnType<typeof nativeLibrary>, id: string) {
  it.skipIf(!canBuild)(id + ' 逐条生成有类型的调用并联合编译，不执行外部操作', async () => {
    const info = lib.info()
    const calls: string[] = []
    const vars = new Map<string,string>()
    const protocol = JSON.parse(readFileSync(join('lib',id,id+'.compile-protocol.json'),'utf8'))
    const keys = (protocol.controlMethodBindings || []).map((b: {unit:string,member:string}) => b.unit+'.'+b.member)
    const aliases = new Set(info.commands.flatMap(c => c.aliases || []))
    for (const b of protocol.commandBindings || []) if (!aliases.has(b.command)) keys.push(b.command)
    const variable = (t: string, array = false, i = 0) => {
      const name = '示例' + t + (array ? '数组' : '') + i
      vars.set(name, '.局部变量 ' + name + ', ' + t + (array ? ', , "0"' : ''))
      return name
    }
    for (const c of info.commands.filter(c => !c.isHidden && !c.interfaceOnly)) {
      const prefix = c.ownerTypeName ? variable(c.ownerTypeName) + '.' : ''
      const args = c.params.map((p, i) => p.type === '子程序指针' ? '&处理消息' : variable(p.type === '通用型' ? (id === 'eapi' && ['安装字体', '取图片格式', '删除IE工具条按钮'].includes(c.name) ? '文本型' : '整数型') : p.type, !!p.isArray, i))
      expect(keys).toContain((c.ownerTypeName ? c.ownerTypeName + '.' : '') + c.name)
      calls.push(prefix + c.name + ' (' + args.join(', ') + ')')
    }
    expect(calls.length).toBeGreaterThan(0)
    if (id === 'evectoraframe') {
      for (const b of protocol.controlMethodBindings) {
        const c = info.commands.find(c => c.englishName === id + '.' + b.memberEnglishName && !c.isHidden)
        if (!c || c.ownerTypeName === b.unit) continue
        const args = c.params.map((p,i) => variable(p.type, false, i))
        calls.push(variable(b.unit) + '.' + c.name + ' (' + args.join(', ') + ')')
      }
    }
    expect(calls.length).toBe(keys.length)
    const code = lib.source.split('.局部变量')[0]+[...vars.values(), ...calls, ''].join('\n')
      + (['esslayer','opengl','btdownload'].includes(id) ? '\n.子程序 处理消息\n' : '')
    const { result, errors } = await lib.build(code)
    expect(result.success, errors).toBe(true)
  }, 150000)
}
