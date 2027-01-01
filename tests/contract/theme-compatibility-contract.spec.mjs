import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// 主题菜单、源码识别和表格编辑的行为测试在 tests/ui/theme-editor.spec.js。
const appPath = path.resolve(process.cwd(), 'src/renderer/src/App.tsx')
const tableEditorCssPath = path.resolve(process.cwd(), 'src/renderer/src/components/Editor/EycTableEditor.css')

test('QUAL-01 contract: App theme switch path still routes through handleThemeSelect -> applyTheme', () => {
  const source = fs.readFileSync(appPath, 'utf-8')
  assert.match(source, /const handleThemeSelect = useCallback\(async \(themeId: string\)/)
  assert.match(source, /const payload = await applyTheme\(themeId\)/)
  assert.match(source, /onSelectTheme=\{\(themeId\) => \{ void handleThemeSelect\(themeId\) \}\}/)
})

test('QUAL-01 contract: EycTableEditor theme surface remains token-driven for table/focus/selection rendering', () => {
  const source = fs.readFileSync(tableEditorCssPath, 'utf-8')
  assert.match(source, /background: var\(--table-bg, var\(--bg-primary/)
  assert.match(source, /color: var\(--table-text, var\(--text-primary/)
  assert.match(source, /--flow-main-color: var\(--flow-line-main/)
  assert.match(source, /\.eyc-line-selected[\s\S]*var\(--table-selection-bg/)
})
