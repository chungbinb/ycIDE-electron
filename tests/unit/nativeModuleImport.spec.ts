import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, truncateSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { importEProjectFile } from '../../src/main/eproject/importService'
import { wizardProjectFiles } from '../../src/main/eproject/ycProjectWriter'
import { parseNativeProjectSnapshot } from '../../src/main/eproject/sections'
import { MAX_MODULE_BYTES, moduleReference } from '../../src/main/modules'
import { moduleRecordSection, orderModule, orderProject, orderReference, u32 } from '../fixtures/moduleRecord'

let root: string
let eFilePath: string
let ec: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yc-import-'))
  eFilePath = join(root, '样例.e')
  mkdirSync(join(root, 'lib'))
  ec = join(root, 'lib', '订单.ec')
})
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))

function importSample(project: Buffer, enabled = true) {
  writeFileSync(eFilePath, project)
  const result = importEProjectFile({ eFilePath }, enabled)
  if (result.status !== 'success') throw Error(JSON.stringify(result))
  const read = (file: string) => readFileSync(join(result.projectDir, file), 'utf8')
  return { ...result, read, epp: read('样例.epp') }
}

it.each([false, true])('导入后编译运行模块命令，保留正确类型名称（工程自有同名类型 %s）', local => {
  writeFileSync(ec, orderModule)
  // 同目录下的另一个文件不能抢先覆盖 lib 下的指定模块。
  writeFileSync(join(root, '订单.ec'), '另一个版本')
  const { projectDir, read, epp } = importSample(orderProject(local))
  const ref = moduleReference(ec, orderModule)
  expect(epp).toContain('Module=' + ref)
  expect(readFileSync(join(projectDir, ref))).toEqual(orderModule)
  expect(readdirSync(projectDir).filter(name => name.endsWith('.eyc'))).toEqual(['主程序集.eyc'])
  expect(read('主程序集.eyc')).toContain('.程序集变量 当前记录, 订单记录')
  expect(read('主程序集.eyc')).toContain('返回 (读订单号 ())')
  if (local) expect(read('自定义数据类型.edt')).toContain('.成员 工程独有字段')
  else expect(epp).not.toContain('File=EDT')
  for (const arch of ['x86', 'x64']) {
    const result = buildNativeProject({ projectDir, arch, modulesEnabled: true, mode: 'compile' })
    expect(result.success, result.error).toBe(true)
    const image = readFileSync(result.outputFile)
    expect(image.readUInt16LE(image.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
    if (process.platform === 'win32' && process.arch === 'x64') {
      const child = spawnSync(result.outputFile, [], { cwd: projectDir, timeout: 5000 })
      expect(child.error).toBeUndefined()
      expect(child.status).toBe(73)
    }
  }
})

it('重复引用只复制一次，复用目标目录时校验已存在的文件', () => {
  writeFileSync(ec, orderModule)
  const records = moduleRecordSection([orderReference, orderReference])
  const { projectDir, epp } = importSample(orderProject(false, records))
  expect(epp.match(/^Module=/gm)).toHaveLength(1)
  const files = readdirSync(join(projectDir, 'modules'))
  expect(files).toHaveLength(1)
  const reuse = () => importEProjectFile({ eFilePath, conflictAction: 'reuse' }, true)
  expect(reuse()).toMatchObject({ status: 'success' })
  expect(readFileSync(join(projectDir, '样例.epp'), 'utf8')).toBe(epp)
  const dest = join(projectDir, 'modules', files[0])
  writeFileSync(dest, '已有文件')
  expect(reuse()).toMatchObject({ status: 'success', warnings: expect.arrayContaining([expect.stringContaining('同名模块内容已改变')]) })
  expect(readFileSync(dest, 'utf8')).toBe('已有文件')
  expect(readFileSync(join(projectDir, '样例.epp'), 'utf8')).not.toContain('Module=')
})

it.each([
  ['缺失', '未找到引用的模块'],
  ['大小不符', '大小与工程记录不符'],
  ['超过限制', '32 MB'],
  ['模块内容损坏', '无法引用模块'],
  ['记录损坏', '易模块记录段不完整'],
  ['插件停用', '插件未启用'],
])('%s 时提示原因并保留内嵌声明', (scenario, reason) => {
  if (scenario !== '缺失') writeFileSync(ec, orderModule)
  if (scenario === '大小不符') truncateSync(ec, 8)
  if (scenario === '超过限制') truncateSync(ec, MAX_MODULE_BYTES + 1)
  if (scenario === '模块内容损坏') writeFileSync(ec, Buffer.alloc(orderModule.length))
  const records = scenario === '记录损坏' ? u32(1) : undefined
  const { projectDir, epp, warnings, read } = importSample(orderProject(false, records), scenario !== '插件停用')
  expect(warnings.join('\n')).toContain(reason)
  expect(epp).not.toContain('Module=')
  expect(existsSync(join(projectDir, 'modules'))).toBe(false)
  expect(read('自定义数据类型.edt')).toContain('.数据类型 订单记录')
  expect(read('__HIDDEN_TEMP_MOD__.eyc')).toContain('.子程序 读订单号')
})

it.each([1, 2])('部分模块缺失时，已加载模块的同名接口不能剥离缺失模块的声明（v%i）', version => {
  writeFileSync(ec, orderModule)
  const records = moduleRecordSection([
    { ...orderReference, version, ranges: version === 1 ? [] : [[0x41000002, 1]] },
    { ...orderReference, path: '其他.ec' },
  ])
  const { epp, read, warnings } = importSample(orderProject(false, records))
  expect(epp.match(/^Module=/gm)).toHaveLength(1)
  expect(warnings.join('\n')).toContain('其他.ec')
  expect(read('自定义数据类型.edt')).toContain('.数据类型 订单记录')
  expect(read('__HIDDEN_TEMP_MOD__.eyc')).toContain('.子程序 读订单号')
})

it('虚拟模板不解析外部模块', () => {
  const records = moduleRecordSection([{ ...orderReference, path: ec }])
  writeFileSync(ec, orderModule)
  const files = wizardProjectFiles(parseNativeProjectSnapshot(orderProject(false, records)))
  expect(files['模板工程.epp']).not.toContain('Module=')
  expect(files['自定义数据类型.edt']).toContain('订单记录')
})
