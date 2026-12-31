import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('espeechengine', '生成语音')

describe('第 12 项 文本语音转换', () => {
  it('登记全部 15 个公开方法和识别事件', () => {
    const { commands, windowUnits } = lib.info()
    expect(commands.filter(c => !c.interfaceOnly && !c.isHidden)).toHaveLength(15)
    expect(windowUnits[0]).toMatchObject({ name: '语音识别', nonVisual: true, events: [{ name: '识别到语音' }] })
  })

  it.skipIf(!canBuild)('验证三种输入的 PCM 输出、离线语音识别及错误路径，不录音', () => {
    lib.probe(['-lole32', '-loleaut32', '-luser32'])
  }, 140000)

  it.skipIf(!canBuild)('IDE 编译合成示例并验证 WAV 内容或引擎不可用分支', async () => {
    const lines = await lib.run()
    if (lines[0] === '“未找到可用的语音引擎”') return
    expect(Number(lines[0])).toBeGreaterThan(0)
    expect(lines[1]).toMatch(/\.wav”$/)
    const wave = readFileSync(lines[1].slice(1, -1))
    expect(wave.subarray(0, 4).toString()).toBe('RIFF')
    expect(wave.length).toBeGreaterThan(1000)
  }, 120000)

  it.skipIf(!canBuild)('编译窗口示例，手动传入模拟文本验证事件处理，不使用音频设备', async () => {
    const dir = join(lib.temp, 'window')
    copyTreeSync(resolve(__dirname, '../../examples/espeechengine/窗口示例'), dir, { recursive: true })
    const form = join(dir, '_启动窗口.efw')
    writeFileSync(form, JSON.stringify({ ...JSON.parse(readFileSync(form, 'utf8')), properties: { 可视: false } }))
    const code = join(dir, '_启动窗口.eyc')
    writeFileSync(code, readFileSync(code, 'utf8').replace('.子程序 _朗读_被单击', [
      '_识别器_识别到语音 (“模拟识别结果”)', '_反馈_反馈事件 (2, 0)',
      '写到文件 (“结果.txt”, 到字节集 (结果.内容 ＋ “/” ＋ 反馈.标题))',
      '_启动窗口.投递信息 (16, 0, 0)', '', '.子程序 _朗读_被单击',
    ].join('\n')))
    const { result, errors } = await lib.compileDirectory(dir)
    expect(result.success, errors).toBe(true)
    execFileSync(result.outputFile!, [], { cwd: dir, timeout: 15000, windowsHide: true })
    expect(readFileSync(join(dir, '结果.txt'), 'utf8')).toBe('模拟识别结果/朗读结束')
  }, 120000)

  it.skipIf(!canBuild)('识别事件和常用词数组可编译，非法参数不会启动麦克风', async () => {
    const program = `.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 识别, 语音识别
.局部变量 词表, 文本型, , "0"
词表 ＝ { “你好”, “再见” }
调试输出 (识别.创建 (-1, #文本语音常量.程序作用域))
调试输出 (识别.加入常用 (词表))
调试输出 (识别.加入常用 ({ “文档”, “示例” }))
调试输出 (识别.训练 ())
调试输出 (识别.释放 ())

.子程序 _识别_识别到语音
.参数 结果, 文本型
调试输出 (结果)
`
    expect(await lib.run(program)).toEqual(['0', '0', '0', '0', '0'])
    const fail = await lib.build(program.replace('.参数 结果, 文本型', '.参数 结果, 整数型'))
    expect(fail.errors).toContain('需要一个文本型参数')
  }, 120000)

  it.skipIf(!canBuild)('重新初始化语音库，使用返回的文本数组选择声音，拒绝空文本', async () => {
    const output = await lib.run(`.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 测试语音, 机读文本
.局部变量 声音, 文本型, , "0"
调试输出 (测试语音.重新创建并初始化 ())
.如果真 (测试语音.是否可用 () ＝ 假)
    返回 ()
.如果真结束
声音 ＝ 测试语音.列举语音库 ()
.如果真 (取数组成员数 (声音) ＞ 0)
    调试输出 (测试语音.设置语音库 (声音 [1]))
.如果真结束
调试输出 (测试语音.设置声音大小 (0), 测试语音.设置语速 (1))
调试输出 (测试语音.文本到语音 (0, “”))
`)
    if (output[0] === '0') expect(output).toEqual(['0'])
    else expect(output).toEqual(['1', '1', '1  1', '0'])
  }, 120000)
})
