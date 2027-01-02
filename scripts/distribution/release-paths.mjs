import { createRequire } from 'node:module'

// 与 electron-builder 共用一份主题名单。发行目录可能来自装有用户主题的旧版本。
const themes = createRequire(import.meta.url)('../../package.json').build.extraFiles.find(
  item => item.to === 'themes'
).filter
if (!Array.isArray(themes) || !themes.length) throw Error('缺少随包主题名单')

const personal = new Set([
  'skins', 'userdata', 'local storage', 'session storage', 'indexeddb', 'preferences',
  'plugin-storage', 'plugin-state.json', 'plugin-secrets.json', 'plugin-publishers.json',
  'theme-config.json', 'ide-settings.json', 'main-window-state.json', 'workbench-windows.json',
  'authorized-roots.json', 'mcp-endpoint.json', '.ycide-session.json'
])

export function isPersonalPath(path) {
  const root = path.split('/', 1)[0].toLowerCase()
  if (root === 'themes' && path.includes('/')) return !themes.includes(path.slice(7))
  return personal.has(root)
}
