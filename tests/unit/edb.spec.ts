import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('edb', '本地持久记录集')
compileMethods(lib, 'edb')
it.skipIf(!canBuild)('本地持久记录集通过 IDE 编译运行', async () => {
  expect(await lib.run(lib.source.replace('本地数据.xml', resolve('examples/edb/本地数据.xml')))).toEqual(["12  1","1","7  “本地记录”"])
}, 150000)

it.skipIf(!canBuild)('本地 XML 修改后保存 ADTG 并读回，原文件不变', async () => {
  const path = resolve(lib.temp,'副本.adtg')
  const input = resolve('examples/edb/本地数据.xml')
  const program = lib.source.split('库.置命令超时')[0] + `
库.连接持久文件 ()
行.置连接 (库)
行.打开 (“${input}”, 256)
调试输出 (行.写文本 (“title”, “已修改”))
调试输出 (行.更新 ())
调试输出 (行.保存到ADTG (“${path}”))
行.关闭 ()
调试输出 (行.打开 (“${path}”, 256))
行.读文本 (“title”, 名称)
调试输出 (名称)
行.关闭 ()
`
  expect(await lib.run(program)).toEqual(['1','1','1','1','“已修改”'])
}, 150000)

it.skipIf(!canBuild)('设计器中的非可视连接组件可传入记录集并读取文件', async () => {
  const dir = resolve(lib.temp, 'window')
  mkdirSync(dir)
  const status = resolve(dir, 'status.txt')
  const controls = [['数据库连接','DBConnection'],['记录集','RecordSet']].map(([type,typeId],i) => ({
    id:'ctrl'+i, libraryId:'edb', typeId, type, name:type+'1', text:'', left:12+50*i, top:12,
    width:40,height:32,visible:true,enabled:true,properties:{},
  }))
  writeFileSync(resolve(dir,'窗口测试.epp'),readFileSync('examples/iext/原生窗口/目录和清单.epp','utf8').replace('目录和清单','窗口测试'))
  writeFileSync(resolve(dir,'_启动窗口.efw'),JSON.stringify({name:'_启动窗口',title:'数据库',width:280,height:160,
    sourceFile:'_启动窗口.eyc',properties:{可视:false},controls}))
  writeFileSync(resolve(dir,'_启动窗口.eyc'),`.版本 2
.支持库 edb
.程序集 窗口程序集_启动窗口

.子程序 __启动窗口_创建完毕
.局部变量 名称, 文本型
数据库连接1.连接持久文件 ()
记录集1.置连接 (数据库连接1)
记录集1.打开 (“${resolve('examples/edb/本地数据.xml')}”, 256)
记录集1.读文本 (“title”, 名称)
写到文件 (“${status}”, 到字节集 (名称))
记录集1.关闭 ()
_启动窗口.投递信息 (16, 0, 0)
`)
  const { result, errors } = await lib.compileDirectory(dir)
  expect(result.success, errors).toBe(true)
  const run = spawnSync(result.outputFile!, [], {cwd:dir,windowsHide:true,timeout:10000})
  expect(run.status,run.error?.message).toBe(0)
  expect(readFileSync(status,'utf8')).toBe('本地记录')
},150000)
