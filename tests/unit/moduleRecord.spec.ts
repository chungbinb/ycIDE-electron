import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import iconv from 'iconv-lite'
import type { NativeProjectSnapshot } from '../../src/main/eproject/sections'
import type { NativeParsedProject } from '../../src/main/eproject/nativeProject'
import {
  findReferencedModuleFile,
  moduleInterface,
  readNativeModuleReferences,
  stripReferencedModuleDeclarations,
} from '../../src/main/eproject/moduleRecord'

const u32 = (value: number) => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}
const gbk = (value: string) => {
  const bytes = iconv.encode(value, 'gbk')
  return Buffer.concat([u32(bytes.length), bytes])
}
const block = (bytes: Buffer) => Buffer.concat([u32(bytes.length), bytes])

function moduleRecordSection(records: { name: string; path: string; fileSize?: number }[]) {
  return Buffer.concat([
    u32(records.length),
    ...records.flatMap(record => [
      u32(2), // 记录版本
      u32(record.fileSize ?? 0),
      u32(0), u32(0), u32(0),
      gbk(record.name),
      gbk(record.path),
      block(Buffer.alloc(24)),
      block(Buffer.concat([u32(67), u32(2), u32(681), u32(1344), u32(69), u32(2781)])),
    ]),
  ])
}

const snapshot = (name: string, data: Buffer): NativeProjectSnapshot => ({
  sections: [{ key: 0x0c007319, name, optional: false, dataLength: data.length, data: Uint8Array.from(data) }],
  hasProgramSection: false,
  hasResourceSection: false,
})

describe('易模块记录段解析', () => {
  it('读取模块名、原始路径与文件大小', () => {
    const data = moduleRecordSection([
      { name: '精易模块', path: 'E:\\ycIde_Space\\迁移\\精易模块[v10.3.5].ec', fileSize: 3987271 },
    ])
    expect(readNativeModuleReferences(snapshot('易模块记录段', data))).toEqual([
      { name: '精易模块', path: 'E:\\ycIde_Space\\迁移\\精易模块[v10.3.5].ec', fileSize: 3987271 },
    ])
  })

  it('支持多条模块记录并忽略损坏数据', () => {
    const data = moduleRecordSection([
      { name: '模块甲', path: 'E:\\旧\\模块甲.ec', fileSize: 10 },
      { name: '模块乙', path: 'E:\\旧\\模块乙.ec', fileSize: 20 },
    ])
    expect(readNativeModuleReferences(snapshot('易模块记录段', data)).map(item => item.name)).toEqual(['模块甲', '模块乙'])
    expect(readNativeModuleReferences(snapshot('易模块记录段', Buffer.from([1, 0, 0, 0, 2])))).toEqual([])
    expect(readNativeModuleReferences(snapshot('程序段', data))).toEqual([])
  })
})

describe('模块文件定位', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  it('原路径不存在时退回 .e 同目录同名文件', () => {
    dir = mkdtempSync(join(tmpdir(), 'yc-module-record-'))
    const sidecar = join(dir, '精易模块[v10.3.5].ec')
    writeFileSync(sidecar, 'x')
    const found = findReferencedModuleFile(join(dir, '模块测试.e'), {
      name: '精易模块',
      path: 'Z:\\不存在的目录\\精易模块[v10.3.5].ec',
    })
    expect(found).toBe(sidecar)
  })

  it('找不到模块时返回空', () => {
    dir = mkdtempSync(join(tmpdir(), 'yc-module-record-'))
    expect(findReferencedModuleFile(join(dir, '模块测试.e'), {
      name: '不存在的模块',
      path: 'Z:\\不存在的目录\\不存在的模块.ec',
    })).toBeUndefined()
  })
})

describe('剥离模块投射声明', () => {
  it('只保留工程自身程序集，同时保留方法名供链接还原', () => {
    const project: NativeParsedProject = {
      classes: [
        { id: 0x09010000, formId: 0, baseClass: 0, name: '程序集1', comment: '', methods: [1], variables: [] },
        { id: 0x09010b6a, formId: 0, baseClass: 0, name: '__HIDDEN_TEMP_MOD__', comment: '', methods: [3], variables: [] },
        { id: 0x19012f45, formId: 0x52000001, baseClass: 0, name: '窗口程序集_窗口1', comment: '', methods: [4], variables: [] },
        { id: 0x49010b26, formId: 0, baseClass: -1, name: '类_json', comment: '', methods: [2], variables: [] },
      ],
      methods: [
        { id: 1, classId: 0x09010000, flags: 0, returnDataType: 0, name: '_启动子程序', comment: '', variables: [], parameters: [], hasCode: true, codeData: {} as never },
        { id: 2, classId: 0x49010b26, flags: 8, returnDataType: 0, name: '解析', comment: '', variables: [], parameters: [], hasCode: false, codeData: {} as never },
        { id: 3, classId: 0x09010b6a, flags: 128, returnDataType: 0, name: '文本_取出中间文本', comment: '', variables: [], parameters: [], hasCode: false, codeData: {} as never },
        { id: 4, classId: 0x19012f45, flags: 0, returnDataType: 0, name: '_按钮1_被单击', comment: '', variables: [], parameters: [], hasCode: true, codeData: {} as never },
      ],
      forms: [{ id: 0x52000001, classId: 0x19012f45, name: '窗口1', comment: '', elements: [] }],
      globalVariables: [{ id: 0x05011354, flags: 512, name: '普通填表', comment: '', dataType: 0, uBound: [] }],
      structs: [{ id: 0x41010006, flags: 2, name: '精易_表头样式', comment: '', members: [] }],
      dllDeclares: [{ id: 0x0a010b6b, flags: 4, returnDataType: 0, name: 'HeapSize', comment: '', libraryName: 'kernel32.dll', entryPoint: 'HeapSize', parameters: [] }],
      constants: [{ id: 0x18010e14, flags: 4, name: 'WM_NOTIFY', comment: '', valueCode: '78' }],
      supportLibraries: [],
      warnings: [],
    }
    const interfaces = [moduleInterface([
      { name: '类_json', category: '类' },
      { name: '解析', category: '类方法' },
      { name: '文本_取出中间文本', category: '子程序' },
      { name: 'HeapSize', category: 'DLL命令' },
      { name: '普通填表', category: '全局变量' },
      { name: '精易_表头样式', category: '数据类型' },
      { name: 'WM_NOTIFY', category: '常量' },
    ])]
    stripReferencedModuleDeclarations(project, interfaces)
    expect(project.classes.map(item => item.name)).toEqual(['程序集1', '窗口程序集_窗口1'])
    expect(project.forms).toHaveLength(1)
    // 方法表保留，供 createNameResolver 把调用还原为 文本_取出中间文本 等模块命令名
    expect(project.methods).toHaveLength(4)
    expect(project.dllDeclares).toEqual([])
    expect(project.globalVariables).toEqual([])
    expect(project.structs).toEqual([])
    expect(project.constants).toEqual([])
  })
})
