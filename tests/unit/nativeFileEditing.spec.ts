import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

function execute(arch: 'x86' | 'x64', staticLink: boolean, initial: Buffer, body: string) {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-file-edit-'))
  try {
    const file = join(projectDir, '数据.bin')
    writeFileSync(file, initial)
    writeFileSync(join(projectDir, 'p.epp'), 'Version=1\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|main.eyc|1\n')
    writeFileSync(join(projectDir, 'main.eyc'), `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 号, 整数型
${body}
关闭文件 (号)
返回 (0)
`)
    const result = buildNativeProject({ projectDir, arch, mode: 'compile',
      target: staticLink ? { outputType: 'Project', staticLink: true } : undefined })
    expect(result.error).toBeUndefined()
    const pe = readFileSync(result.outputFile)
    expect(pe.readUInt16LE(pe.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
    const proc = spawnSync(result.outputFile, [], {
      cwd: projectDir, windowsHide: true, encoding: 'utf8', timeout: 10000,
    })
    expect(proc.error).toBeUndefined()
    expect(proc.status, proc.stdout + proc.stderr).toBe(0)
    return { output: proc.stdout, contents: readFileSync(file) }
  } finally {
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}

describe.skipIf(process.platform !== 'win32').each(['x86', 'x64'] as const)('%s 文件编辑', arch => {
  for (const staticLink of [false, true]) {
    const build = staticLink ? '静态' : '动态'
    it(build + '在中间插入多段中文和一个换行，按字节定位且保留原文', () => {
      const result = execute(arch, staticLink, Buffer.from('ABCDE'), `
号 = 打开文件 (“数据.bin”, #读写, )
移动读写位置 (号, #文件首, 1)
标准输出 (, 插入文本行 (号, “中”, “文”, 42))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))
标准输出 (, 插入文本 (号, “甲”, “乙”))
标准输出 (, 取读写位置 (号))`)
      expect(result.output).toBe('真10|14真16')
      expect(result.contents).toEqual(Buffer.from('A中文42\n甲乙BCDE'))
    })

    it(build + '在首尾插入和删除，删除后位置保持在起点', () => {
      const result = execute(arch, staticLink, Buffer.from('ABCDE'), `
号 = 打开文件 (“数据.bin”, #改读, )
标准输出 (, 删除数据 (号, 2))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))
标准输出 (, 插入文本 (号, “X”))
移动读写位置 (号, #文件尾, -1)
标准输出 (, 删除数据 (号, 1))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))
标准输出 (, 插入字节集 (号, {0, 255}))
标准输出 (, 取读写位置 (号))`)
      expect(result.output).toBe('真0|3真真3|3真5')
      expect(result.contents).toEqual(Buffer.from([88, 67, 68, 0, 255]))
    })

    it(build + '跨块插入含零字节的多段数据并删除，保留全部未编辑字节', () => {
      const initial = Buffer.alloc(2 * 1024 * 1024 + 11)
      for (let i = 0; i < initial.length; i++) initial[i] = (i ^ (i >>> 8) ^ (i >>> 16)) & 255
      const offset = 256 * 1024 - 3
      const removed = 256 * 1024 + 3
      const inserted = Buffer.from([255, 0, 1, 0, 2])
      const expected = Buffer.concat([initial.subarray(0, offset), inserted, initial.subarray(offset + removed)])
      const result = execute(arch, staticLink, initial, `
号 = 打开文件 (“数据.bin”, #读写, )
移动读写位置 (号, #文件首, ${offset})
标准输出 (, 插入字节集 (号, {255, 0}, {1, 0, 2}))
标准输出 (, 取读写位置 (号))
标准输出 (, 删除数据 (号, ${removed}))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))`)
      const position = offset + inserted.length
      expect(result.output).toBe(`真${position}真${position}|${expected.length}`)
      expect(result.contents.equals(expected)).toBe(true)
    })

    it(build + '默认读写模式下删除最多到文件尾，拒绝无效长度和越界位置', () => {
      const result = execute(arch, staticLink, Buffer.from('ABCDE'), `
号 = 打开文件 (“数据.bin”, , )
移动读写位置 (号, #文件首, 2)
标准输出 (, 删除数据 (号, -1))
标准输出 (, 删除数据 (号, 0))
标准输出 (, 删除数据 (号, 50))
标准输出 (, 删除数据 (号, 1))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))
移动读写位置 (号, #文件尾, 1)
标准输出 (, 删除数据 (号, 1))
标准输出 (, 插入文本 (号, “X”))
标准输出 (, 取读写位置 (号))`)
      expect(result.output).toBe('假假真真2|2假假3')
      expect(result.contents).toEqual(Buffer.from('AB'))
    })

    it(build + '空内存文件也支持插入和删除', () => {
      const result = execute(arch, staticLink, Buffer.alloc(0), `
号 = 打开内存文件 ()
标准输出 (, 插入文本 (号, “ABCD”))
移动读写位置 (号, #文件首, 1)
标准输出 (, 插入文本行 (号, “X”))
标准输出 (, 删除数据 (号, 2))
标准输出 (, 取读写位置 (号), “|”, 取文件长度 (号))
移到文件首 (号)
标准输出 (, 读入文本 (号, ))`)
      expect(result.output.replace(/\r\n/g, '\n')).toBe('真真真3|4AX\nD')
    })

    it(build + '只读或只写时拒绝编辑，文件内容和位置保持不变', () => {
      const initial = Buffer.from('ABCDE')
      const modes = ['重写', '读入', '写出', '改写']
      const result = execute(arch, staticLink, initial, modes.map(mode => `
号 = 打开文件 (“数据.bin”, #${mode}, )
${mode === '重写' ? '写出文本 (号, “ABCDE”)' : ''}
标准输出 (, 移动读写位置 (号, #文件首, 1))
标准输出 (, 插入字节集 (号, {0, 1}))
标准输出 (, 插入文本 (号, “X”))
标准输出 (, 插入文本行 (号, “Y”))
标准输出 (, 删除数据 (号, 1))
标准输出 (, 取读写位置 (号))`).join('\n关闭文件 (号)\n'))
      expect(result.output).toBe('真假假假假1'.repeat(modes.length))
      expect(result.contents).toEqual(initial)
    })
  }
})
