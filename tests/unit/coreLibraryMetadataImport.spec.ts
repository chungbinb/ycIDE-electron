import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'
import { parseHelpFile, updateCoreCommandManifest } from '../../scripts/krnln/import-library-metadata.mjs'
import { getYcmdCommands, invalidateYcmdRegistryCache } from '../../src/main/ycmd-registry'

describe('core help metadata import', () => {
  it('uses the localized name to disambiguate global and object commands and restores repeatable params', () => {
    const help = [
      '--- 命令类别：文件读写 ---',
      '调用格式：〈逻辑型〉 写出数据 （整数型 文件号，通用型 欲写出数据，... ） - 系统核心支持库->文件读写',
      '英文名称：write',
      '将一系列数据写出到文件。',
      '命令参数表中最后一个参数可以被重复添加。',
      '参数<1>的名称为“文件号”，类型为“整数型（int）”。',
      '参数<2>的名称为“欲写出数据”，类型为“通用型（all）”。',
      '--- 库定义数据类型列表 ---',
      '数据类型名称：窗口    英文名称：window',
      '调用格式：〈无返回值〉 对象．写出 （通用型 欲写出数据，... ） - 系统核心支持库->窗口',
      '英文名称：write',
      '向窗口写出数据。',
      '参数<1>的名称为“欲写出数据”，类型为“通用型（all）”。',
    ].join('\n')
    const entries = parseHelpFile(help)
    const manifest = {
      commands: [
        {
          commandId: 'krnln.write',
          displayName: '写出数据',
          summary: '旧说明',
          params: [{ name: '旧参数', type: '通用型', optional: false }],
        },
        {
          commandId: 'krnln.localHelper',
          displayName: '本地辅助命令',
          summary: '手工维护的说明',
          params: [],
        },
      ],
    }

    const result = updateCoreCommandManifest(manifest, entries)

    expect(manifest.commands[0].summary).toBe('将一系列数据写出到文件。\n命令参数表中最后一个参数可以被重复添加。')
    expect(manifest.commands[0].params).toEqual([
      { name: '文件号', type: '整数型', optional: false, description: '。' },
      { name: '欲写出数据', type: '通用型', optional: false, repeatable: true, description: '。' },
    ])
    expect(manifest.commands[1].summary).toBe('手工维护的说明')
    expect(result.updatedCount).toBe(1)
    expect(result.unresolvedCommandIds).toEqual(['krnln.localHelper'])
  })

  it('preserves commands when the help contains ambiguous object overloads', () => {
    const entries = parseHelpFile([
      '--- 命令类别：其他 ---',
      '调用格式：〈逻辑型〉 对象．选择项目 （整数型 索引） - 系统核心支持库->列表框',
      '英文名称：select',
      '按索引选择项目。',
      '参数<1>的名称为“索引”，类型为“整数型（int）”。',
      '调用格式：〈逻辑型〉 对象．选择 （文本型 文本） - 系统核心支持库->组合框',
      '英文名称：select',
      '按文本选择项目。',
      '参数<1>的名称为“文本”，类型为“文本型（text）”。',
    ].join('\n'))
    const manifest = {
      commands: [{
        commandId: 'krnln.select',
        displayName: '选择记录集',
        summary: '需要人工区分的旧说明',
        params: [],
      }],
    }

    const result = updateCoreCommandManifest(manifest, entries)

    expect(manifest.commands[0].summary).toBe('需要人工区分的旧说明')
    expect(result.updatedCount).toBe(0)
    expect(result.unresolvedCommandIds).toEqual(['krnln.select'])
  })

  it('uses an exact existing summary to retain the intended member overload', () => {
    const entries = parseHelpFile([
      '--- 命令类别：数据库操作 ---',
      '调用格式：〈无返回值〉 对象．到首记录 （） - 系统核心支持库->数据库',
      '英文名称：GoTop',
      '将数据源中的当前记录指针移动到第一条记录上。',
      '调用格式：〈无返回值〉 对象．到首记录 （整数型 记录集句柄） - 系统核心支持库->数据库',
      '英文名称：GoTop',
      '将指定记录集的当前记录指针移动到第一条记录上。',
      '参数<1>的名称为“记录集句柄”，类型为“整数型（int）”。',
    ].join('\n'))
    const manifest = {
      commands: [{
        commandId: 'krnln.GoTop',
        displayName: '到首条',
        summary: '将指定记录集的当前记录指针移动到第一条记录上。',
        params: [{ name: '记录集句柄', type: '整数型', optional: false }],
      }],
    }

    const result = updateCoreCommandManifest(manifest, entries)

    expect(manifest.commands[0].params).toEqual([
      { name: '记录集句柄', type: '整数型', optional: false, description: '。' },
    ])
    expect(result.updatedCount).toBe(1)
    expect(result.unresolvedCommandIds).toEqual([])
  })

  it('aligns the real core write command with its global help entry', () => {
    const repoRoot = resolve(__dirname, '../..')
    const helpText = readFileSync(join(repoRoot, 'lib/krnln/系统核心支持库帮助说明文件.txt'), 'utf8')
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'lib/krnln/krnln.commands.ycmd.json'), 'utf8'))
    const helpEntries = parseHelpFile(helpText)

    updateCoreCommandManifest(manifest, helpEntries)

    const write = manifest.commands.find((command: { commandId: string }) => command.commandId === 'krnln.write')
    expect(write.displayName).toBe('写出数据')
    expect(write.summary).toContain('本命令为中级命令。')
    expect(write.summary).not.toContain('本命令为初级对象成员命令。')
    expect(write.params[1]).toMatchObject({ name: '欲写出的数据', repeatable: true })

    invalidateYcmdRegistryCache()
    const registeredWrite = getYcmdCommands(join(repoRoot, 'lib'), 'windows')
      .find(command => command.englishName === 'krnln.write')
    expect(registeredWrite?.description).toBe(write.summary)
    expect(registeredWrite?.nativeSymbol).toBe('krnln_write')
  })
})
