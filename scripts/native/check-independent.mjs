// Node 22.13+ on Windows. The compiler itself may only read/write the isolated
// directory. Only this test runner may launch the resulting sample program.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = process.argv[2]
assert(process.platform === 'win32' && /\.ec$/i.test(file ?? ''), '在 Windows 上指定精易模块 10.3.5 的 .ec 文件')
const compiler = fileURLToPath(new URL('../../out/ycc0/ycc0.cjs', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'ycc0-isolated-'))
try {
  copyFileSync(compiler, join(root,'ycc0.cjs'))
  mkdirSync(join(root,'modules'))
  copyFileSync(file, join(root,'modules','精易模块[v10.3.5].ec'))
  writeFileSync(join(root,'test.epp'), 'OutputType=Console\nPlatform=windows\nFile=EYC|main.eyc|1\nModule=modules/精易模块[v10.3.5].ec\n')
  writeFileSync(join(root,'main.eyc'), `.版本 2
.支持库 regex
.程序集 主程序集
.子程序 _启动子程序
.局部变量 时间, 精易_时间
.局部变量 规则, 正则表达式
时间.年 = 2026
标准输出 (, 时间.年, “|”, 取字节集长度 (#FMTID_AudioSummaryInformation), “|”, 精易模块.运算_求阶乘 (6), “|”, 精易模块.文本_取行数 (“ABC”), “|”, 合并长整数 (-1, 1), “|”, 规则.是否为空 ())`)
  const env = { SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root, PATH: '' }
  for (const arch of ['x86','x64']) for (const single of [false,true]) {
    const compile = spawnSync(process.execPath, [
      '--permission', '--allow-fs-read='+root, '--allow-fs-write='+root,
      'ycc0.cjs','build','test.epp','--arch',arch,'--json',...(single ? ['--static'] : []),
    ], {cwd:root,env,encoding:'utf8',windowsHide:true,timeout:30000})
    assert.ifError(compile.error)
    assert.equal(compile.status,0,compile.stderr+compile.stdout)
    const result=JSON.parse(compile.stdout)
    assert(result.success,result.error)
    const exe=resolve(root,result.outputFile)
    const path=relative(root,exe)
    assert(!path.startsWith('..') && !isAbsolute(path))
    const data=readFileSync(exe)
    assert.equal(data.readUInt16LE(data.readUInt32LE(60)+4),arch==='x86'?0x14c:0x8664)
    if(single)assert.deepEqual(readdirSync(dirname(exe)),['test.exe'])
    const run=spawnSync(exe,[],{cwd:dirname(exe),env,encoding:'utf8',windowsHide:true,timeout:5000})
    assert.ifError(run.error)
    assert.equal(run.status,0,run.stderr)
    assert.equal(run.stdout,'2026|16|720|1|8589934591|真')
    console.log('PASS',arch,single?'static':'normal',run.stdout)
  }
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
