import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildSync } from 'esbuild'

const mainPath = path.resolve(process.cwd(), 'src/main/index.ts')
const themeSchemaPath = path.resolve(process.cwd(), 'src/shared/theme.ts')

function readMainSource() {
  return fs.readFileSync(mainPath, 'utf-8')
}

function readThemeSchema() {
  return fs.readFileSync(themeSchemaPath, 'utf-8')
}

test('QUAL-02 D17-02 contract: roundtrip path preserves portability schema and import-commit handshake', async () => {
  const mainSource = readMainSource()
  const schemaSource = readThemeSchema()
  assert.match(mainSource, /ipcMain\.handle\('theme:export'/)
  const handler = mainSource.slice(
    mainSource.indexOf("ipcMain.handle('theme:export'"),
    mainSource.indexOf("ipcMain.handle('theme:import'")
  )
  assert.match(handler, /loadThemeDefinition\(themeId\)/)
  assert.match(handler, /schemaVersion:\s*THEME_PORTABILITY_SCHEMA_VERSION/)
  assert.match(handler, /portableTheme\([\s\S]*themePayloads\[themeId\]/)
  // 对真实转换函数做一次 JSON 往返。主题的基础色与保存色刻意不同，防止导出丢掉个人修改。
  const result = buildSync({
    entryPoints: [themeSchemaPath],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  })
  const api = await import(
    'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
  )
  const base = { name: '示例', colors: { '--text-primary': '#cccccc' } }
  const saved = api.createDefaultThemeTokenPayload({ '--text-primary': '#123456' })
  saved.flowLine.mode = 'multi'
  saved.gradients.base = { type: 'linear-down', enabled: true, secondColors: { '--bg-primary': '#654321' } }
  const payload = {
    schemaVersion: api.THEME_PORTABILITY_SCHEMA_VERSION,
    theme: api.portableTheme(base, saved),
  }
  const decoded = api.validateThemePortabilityImportPayload(JSON.parse(JSON.stringify(payload)))
  assert.equal(decoded.success, true)
  assert.equal(decoded.value.theme.colors['--text-primary'], '#123456')
  assert.deepEqual(decoded.value.theme.gradients, saved.gradients)
  assert.deepEqual(decoded.value.theme.flowLine, saved.flowLine)
  assert.equal(base.colors['--text-primary'], '#cccccc')
  assert.match(mainSource, /ipcMain\.handle\('theme:importCommit'/)
  assert.match(
    mainSource,
    /validateThemePortabilityImportPayload\(\{\s*schemaVersion:\s*THEME_PORTABILITY_SCHEMA_VERSION/
  )
  assert.match(
    schemaSource,
    /export interface ThemePortabilityExportDto[\s\S]*schemaVersion:\s*typeof THEME_PORTABILITY_SCHEMA_VERSION[\s\S]*theme:\s*ThemeDefinition/
  )
})

test('QUAL-02 D17-03 contract: invalid import returns diagnostics and commit rollback restores config atomicity', () => {
  const source = readMainSource()
  assert.match(source, /ipcMain\.handle\('theme:import'[\s\S]*if \(!validation\.success\)[\s\S]*status:\s*'invalid'[\s\S]*diagnostics:\s*validation\.diagnostics/)
  assert.match(source, /const rollbackTheme = loadThemeDefinition\(targetThemeId\)/)
  assert.match(source, /const rollbackConfig = readThemeConfigForWrite\(\)/)
  assert.match(source, /catch \(error\)[\s\S]*writeThemeConfig\(rollbackConfig\)/)
  assert.match(source, /导入提交失败，已回滚/)
})
