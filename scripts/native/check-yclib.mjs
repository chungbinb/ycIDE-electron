// Windows smoke test for the two trusted SDK examples. Use Node 24+.
// Do not execute an arbitrary third-party package as a smoke test.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readLibraryFile } from '../../sdk/native/yclib.mjs'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'yc-sdk-check-'))
const cli = join(root, 'ycc0.cjs')
const env = { SystemRoot: process.env.SystemRoot, PATH: '', TEMP: root, TMP: root }
try {
  copyFileSync(join(repo, 'out/ycc0/ycc0.cjs'), cli)
  for (const [id, sample] of [['srcmath', 'source'], ['democalc', 'example']]) {
    for (const arch of ['x86', 'x64']) {
      const project = join(root, id + '-' + arch)
      const consumer = project + '-standalone'
      mkdirSync(project)
      mkdirSync(consumer)
      const lib = join(project, id + '.yclib')
      copyFileSync(join(repo, 'out/native-sdk/packages', id + '.yclib'), lib)
      for (const f of ['示例.epp', '示例.eyc']) copyFileSync(join(repo, 'sdk/native', sample, f), join(project, f))
      const child = spawnSync(process.execPath, [
        '--permission', '--allow-fs-read=' + cli, '--allow-fs-read=' + project, '--allow-fs-write=' + project,
        cli, 'build', '示例.epp', '--json', '--arch', arch, '--library', lib,
      ], { cwd: project, env, windowsHide: true, encoding: 'utf8', timeout: 30000 })
      assert.ifError(child.error)
      assert.equal(child.status, 0, child.stderr + child.stdout)
      const output = dirname(resolve(project, JSON.parse(child.stdout).outputFile))
      const names = readdirSync(output)
      const dll = 'yc-democalc-v1.dll'
      assert.deepEqual(names.sort(), (id === 'srcmath' ? ['示例.exe'] : [dll, '示例.exe']).sort())
      if (id === 'democalc') {
        const { files } = readLibraryFile(lib)
        assert.deepEqual([...files.keys()].sort(), [id + '.commands.ycmd.json', dll, 'yc-democalc-v1-x86.dll'].sort())
        assert.deepEqual(readFileSync(join(output, dll)), files.get(arch === 'x86' ? 'yc-democalc-v1-x86.dll' : dll))
      }
      for (const name of names) {
        const bytes = readFileSync(join(output, name))
        assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(60) + 4), arch === 'x86' ? 0x14c : 0x8664)
        copyFileSync(join(output, name), join(consumer, name))
      }
      rmSync(project, { recursive: true, force: true, maxRetries: 5 })
      const run = spawnSync(join(consumer, '示例.exe'), [], { cwd: consumer, env, windowsHide: true, encoding: 'utf8', timeout: 5000 })
      assert.ifError(run.error)
      assert.equal(run.status, 0, run.stderr)
      if (id === 'srcmath') assert.equal(run.stdout, '42')
      else assert.match(run.stdout, /42\s+42\s+你好，世界[\s\S]*真\s+写回成功/)
      console.log('PASS', id, arch, names.join(', '))
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
