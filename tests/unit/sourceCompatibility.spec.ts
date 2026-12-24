import { expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sourceCompatibility, stageCompatibilityAssets } from '../../src/main/eproject/sourceCompatibility'

it('isolates optional source compatibility and stages only known skin assets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yc-module-'))
  try {
    const target = join(dir, 'build')
    mkdirSync(target)
    stageCompatibilityAssets(dir, target, false)
    const entry = '例子/GushPreferences/gushPreferences.e'
    const marker = join(dir, '.yc-source-module.json')
    const mark = (entry: string) => writeFileSync(marker, JSON.stringify({ module: '易容大师', entry }))
    mark(entry)
    expect(() => stageCompatibilityAssets(dir, target, false)).toThrow('启用模块引用表插件')
    mark('__proto__')
    expect(() => stageCompatibilityAssets(dir, target, true)).toThrow('未知')
    mark(entry)
    expect(() => stageCompatibilityAssets(dir, undefined, true, 'x64', true)).toThrow('易容大师')
    expect(() => stageCompatibilityAssets(dir, target, true)).toThrow('资源目录')
    mkdirSync(join(dir, '皮肤/gushPreferences'), {recursive: true})
    const skin = '皮肤/gushPreferences/gushPreferences.esk'
    writeFileSync(join(dir, skin), 'test')
    stageCompatibilityAssets(dir, target, true)
    expect(readFileSync(join(target, skin), 'utf8')).toBe('test')
    writeFileSync(join(dir, 'eSkin_ec.e'), 'untrusted')
    expect(sourceCompatibility(join(dir, entry))).toBeUndefined()
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})
