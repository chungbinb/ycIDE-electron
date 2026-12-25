import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const examples = new Map<string, string>()
for (const row of readFileSync('docs/支持库运行进度.md', 'utf8').split('\n')) {
  const paths = [...row.matchAll(/\(\.\.\/(examples\/[^)]+\.epp)\)/g)]
  for (const [index, [, path]] of paths.entries()) {
    const id = row.split('|')[3].trim()
    examples.set(index ? id + '-' + (index + 1) : id, path)
  }
}

it('实际生成主示例的 PE 镜像并校验运行库，检查模式不写入示例', () => {
  expect(examples.size).toBe(73)
  for (const [id, path] of examples) {
    if (['wnet', 'cnvpe'].includes(id)) continue
    for (const arch of ['x86','x64']) for (const single of [false,true]) {
      const result = buildNativeProject({ projectDir: dirname(path), projectFile: basename(path), modulesEnabled: true,
        arch, checkOnly: true, target: single ? {outputType:'Project',staticLink:true} : undefined })
      const mode = id + ' ' + arch + (single ? ' 静态' : ' 普通')
      expect(result.error, mode).toBeUndefined()
      expect(result.success, mode).toBe(true)
      expect(result.outputFile, mode).toBe('')
    }
  }
}, 30000)

const windows = process.platform === 'win32' && process.arch === 'x64'
it.skipIf(!windows).each([
  ['eoalib', '宋体  18  真'],
  ['wnet', '本地状态'],
  ['shellex', '42'],
  ['ethread', '真  真  2  真'],
  ['ecalc', '0.5  0.25  6'],
  ['regex', '铅笔￥2.50，钢笔￥18.90'],
  ['edatastructure', '2  3  纸张'],
  ['exmlparser', '书名  数据与算法  42'],
  ['sqlite3', '中文'],
  ['sqlitedb', '中文'],
])('%s 原生程序加载本库并输出预期值', (id, expected) => {
  const path = examples.get(id)!
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-library-'))
  try {
    const sources = new Map<string, string>()
    for (const file of readdirSync(dirname(path))) {
      if (!/\.(eyc|edt|egv|epp|xml)$/i.test(file)) continue
      const original = join(dirname(path), file)
      copyFileSync(original, join(projectDir, file))
      if (id === 'eoalib' && file.endsWith('.eyc')) {
        sources.set(file, `.版本 2
.支持库 eoalib
.程序集 程序集1
.子程序 _启动子程序
.局部变量 文档, 办公组件
.局部变量 样式, 字体
.局部变量 读回, 字体
样式.字体名称 ＝ “宋体”
样式.字体大小 ＝ 18
样式.加粗 ＝ 真
文档.置选择区字体 (样式)
读回 ＝ 文档.取选择区字体 ()
调试输出 (读回.字体名称, 读回.字体大小, 读回.加粗)`)
      }
      if (id === 'wnet' && file.endsWith('.eyc')) {
        sources.set(file, `.版本 2
.支持库 wnet
.程序集 程序集1
.子程序 _启动子程序
.局部变量 本机, 局域网操作
调试输出 (“本地状态”, 本机.取错误信息 ())`)
      }
      if (id === 'shellex' && file.endsWith('.eyc')) {
        sources.set(file, `.版本 2
.支持库 shellex
.程序集 程序集1
.子程序 _启动子程序
调试输出 (执行子程序 (&计算, 41))
.子程序 计算, 整数型
.参数 数, 整数型
返回 (数 ＋ 1)`)
      }
      if (id === 'ethread' && file.endsWith('.eyc')) {
        sources.set(file, `.版本 2
.支持库 ethread
.程序集 程序集1
.子程序 _启动子程序
.局部变量 池, 线程池
.局部变量 信息, 线程池信息
调试输出 (池.初始化 (1, 2), 池.取信息 (信息), 信息.线程池最大容量, 池.销毁 ())`)
      }
      if (id === 'ecalc' && file.endsWith('.eyc')) {
        sources.set(file, `.版本 2
.支持库 ecalc
.程序集 程序集1
.子程序 _启动子程序
.局部变量 计算, 矩阵运算
.局部变量 矩阵, 双精度小数型, , "2,2"
.局部变量 逆阵, 双精度小数型, , "2,2"
.局部变量 原阵, 双精度小数型, , "2,3"
.局部变量 转置, 双精度小数型, , "3,2"
矩阵 [1][1] ＝ 2
矩阵 [2][2] ＝ 4
原阵 [2][3] ＝ 6
逆阵 ＝ 计算.实矩阵逆 (矩阵)
转置 ＝ 计算.矩阵转置 (原阵)
调试输出 (逆阵 [1][1], 逆阵 [2][2], 转置 [3][2])`)
      }
      if (id.startsWith('sqlite') && file.endsWith('.eyc')) {
        // 两个库均有 Sqlite数据库，静态构造和方法必须使用同一个 DLL。
        sources.set(file, readFileSync(original, 'utf8').replace(
          /\.子程序 _启动子程序\r?\n\.局部变量 数据库, Sqlite数据库/,
          '.程序集变量 数据库, Sqlite数据库\n.子程序 _启动子程序'))
      }
    }
    for (const arch of ['x86','x64']) for (const single of [false,true]) {
      const mode = arch + (single ? ' 静态' : ' 普通')
      const result = buildNativeProject({ projectDir, projectFile: basename(path), arch,
        target: single ? {outputType:'Project',staticLink:true} : undefined }, sources)
      expect(result.error, mode).toBeUndefined()
      const files = readdirSync(dirname(result.outputFile))
      const linked = single || id === 'shellex' || (arch==='x86' && id.startsWith('sqlite'))
      expect(files.filter(f => f.endsWith('.dll')), mode).toEqual(linked ? [] : ['yc-' + id + '-v1.dll'])
      if (single) expect(files, mode).toEqual([basename(result.outputFile)])
      const child = spawnSync(result.outputFile, [], { cwd: projectDir, encoding: 'utf8', windowsHide: true, timeout: 5000 })
      expect(child.error, mode).toBeUndefined()
      expect(child.status, mode + ' ' + child.stdout + child.stderr).toBe(0)
      expect(child.stdout, mode).toContain(expected)
    }
  } finally {
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}, 30000)
