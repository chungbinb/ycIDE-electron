import './SettingsDialog.css'
import { useEffect, useRef, useState, useCallback } from 'react'
import { DEFAULT_IDE_SETTINGS, MAX_FROSTED_BLUR, MIN_FOREGROUND_OPACITY, MIN_WINDOW_OPACITY, type IDESettings } from '../../../../shared/settings'
import { collectAIModels, collectProviderKeySlots } from '../../../../shared/plugin/aiContributions'
import { modelOptionsFor } from '../CommunityAccount/models'
import { collectCompilers } from '../../../../shared/plugin/compilerContributions'
import { collectRenderers, renderersForSurface } from '../../../../shared/plugin/rendererContributions'
import { useEnabledManifests } from '../../workbench/commands'

interface SettingsDialogProps {
  settings: IDESettings
  onClose: () => void
  onSave: (settings: IDESettings) => void
  onChange: (settings: IDESettings) => void
}

const UI_FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '微软雅黑', value: '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif' },
  { label: '等线', value: '"DengXian", "Microsoft YaHei UI", "Segoe UI", sans-serif' },
  { label: '宋体', value: '"SimSun", "Microsoft YaHei UI", sans-serif' },
  { label: 'Segoe UI', value: '"Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif' },
]

const EDITOR_FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Cascadia Code', value: '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace' },
  { label: 'Consolas', value: 'Consolas, "Cascadia Code", "JetBrains Mono", "Courier New", monospace' },
  { label: 'Fira Code', value: '"Fira Code", "Cascadia Code", Consolas, "Courier New", monospace' },
]

const UI_FONT_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24]
const TITLEBAR_FONT_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24]
const EDITOR_FONT_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30]
const EDITOR_LINE_HEIGHT_OPTIONS = [14, 16, 18, 20, 22, 24, 26, 28, 30, 34, 38, 42, 48, 54]
const AI_FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '微软雅黑', value: '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif' },
  { label: '等线', value: '"DengXian", "Microsoft YaHei UI", "Segoe UI", sans-serif' },
  { label: 'Cascadia Code', value: '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace' },
  { label: 'Consolas', value: 'Consolas, "Cascadia Code", "JetBrains Mono", "Courier New", monospace' },
]
const AI_FONT_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24]
const BACKGROUND_FIT_OPTIONS: Array<{ label: string; value: IDESettings['backgroundImageFit'] }> = [
  { label: '填充（裁切铺满）', value: 'cover' },
  { label: '适应（完整显示）', value: 'contain' },
  { label: '拉伸', value: 'stretch' },
  { label: '平铺', value: 'tile' },
  { label: '居中（原始大小）', value: 'center' },
]
const ANDROID_EMULATOR_OPTIONS: Array<{ label: string; value: IDESettings['androidEmulatorKind'] }> = [
  { label: '雷电模拟器', value: 'ldplayer' },
  { label: 'Android Studio Emulator', value: 'android-studio' },
  { label: '自定义', value: 'custom' },
]

function SettingsDialog({ settings, onClose, onSave, onChange }: SettingsDialogProps): React.JSX.Element {
  const [draft, setDraft] = useState<IDESettings>({ ...settings })
  const [baseline] = useState<IDESettings>({ ...settings })
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onChange(baseline)
        onClose()
      }
    }
    // 本组件通过 portal 渲染进 window.open 出来的独立设置窗，但组件逻辑跑在主窗口的 JS 上下文里：
    // 只绑主窗口 window 的话，用户在设置窗里按 Escape 事件根本传不过来（实测关不掉，得切回主窗口按）。
    // 所以同时绑到自身所属 document 的 window 上。
    const ownWindow = rootRef.current?.ownerDocument?.defaultView
    window.addEventListener('keydown', handleKeyDown)
    if (ownWindow && ownWindow !== window) ownWindow.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (ownWindow && ownWindow !== window) ownWindow.removeEventListener('keydown', handleKeyDown)
    }
  }, [baseline, onChange, onClose])

  // 模型列表来自插件贡献的 aiProviders + 用户自定义模型
  const manifests = useEnabledManifests()
  const aiModelOptions = modelOptionsFor(collectAIModels(manifests), draft.aiCustomModels, !!window.api?.account?.supportsAI)
  const providerKeySlots = collectProviderKeySlots(manifests)
  const compilers = collectCompilers(manifests)
  const flowLineRenderers = renderersForSurface('eycTable.flowLines', collectRenderers(manifests))

  const updateDraft = useCallback(<K extends keyof IDESettings>(key: K, value: IDESettings[K]) => {
    setDraft(prev => {
      const next = { ...prev, [key]: value }
      onChange(next)
      return next
    })
  }, [onChange])

  /** 浏览选择 zig 可执行文件（绿色版解压到任意目录，手填路径易错） */
  const pickCompilerPath = useCallback(async () => {
    const picked = await window.api?.file?.openDialog?.()
    if (picked) updateDraft('compilerZigPath', picked)
  }, [updateDraft])

  const pickBackgroundImage = useCallback(async () => {
    const picked = await window.api?.appearance?.pickBackgroundImage?.()
    if (picked) updateDraft('backgroundImagePath', picked)
  }, [updateDraft])

  const handleNumberChange = (key: keyof IDESettings, raw: string): void => {
    const n = parseInt(raw, 10)
    if (!Number.isNaN(n)) updateDraft(key, n as IDESettings[typeof key])
  }

  const handleSubmit = (): void => {
    onSave(draft)
    onClose()
  }

  const handleCancel = (): void => {
    onChange(baseline)
    onClose()
  }

  const handleReset = (): void => {
    const def = { ...DEFAULT_IDE_SETTINGS }
    setDraft(def)
    onChange(def)
  }

  return (
    <div className="settings-dialog" ref={rootRef}>
      <header className="settings-header settings-drag-region">
        <span className="settings-title">系统设置</span>
        <button type="button" className="settings-close" onClick={handleCancel}>×</button>
      </header>
      <div className="settings-body">
        <div className="settings-group">
          <h4 className="settings-group-title">启动</h4>
          <div className="settings-row">
            <span className="settings-label">启动 IDE 时</span>
            <select className="settings-input" aria-label="启动 IDE 时"
              value={draft.restoreLastProject ? 'restore' : 'recent'}
              onChange={e => updateDraft('restoreLastProject', e.target.value === 'restore')}>
              <option value="recent">显示最近打开的项目</option>
              <option value="restore">恢复上次的项目和编辑器标签页</option>
            </select>
            <span className="settings-unit" />
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">新建项目</h4>
          <div className="settings-row">
            <span className="settings-label">默认项目目录</span>
            <input className="settings-input" aria-label="默认项目目录" readOnly
              value={draft.defaultProjectPath} title={draft.defaultProjectPath || '文档目录下的 ycIDE Projects'}
              placeholder="文档目录下的 ycIDE Projects" />
            <div className="settings-row-actions">
              <button type="button" className="settings-browse-btn" onClick={async () => {
                const dir = await window.api?.project?.selectDirectory()
                if (dir) updateDraft('defaultProjectPath', dir)
              }}>浏览…</button>
              <button type="button" className="settings-browse-btn" disabled={!draft.defaultProjectPath}
                onClick={() => updateDraft('defaultProjectPath', '')}>恢复默认</button>
            </div>
          </div>
          <p className="settings-hint">手动新建成功后记住所选目录。内置 AI 和 MCP 外部智能体也会在此目录下创建项目。</p>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">布局</h4>
          <div className="settings-row">
            <span className="settings-label">标题栏菜单字体</span>
            <select
              className="settings-input"
              title="标题栏菜单字体"
              value={draft.titlebarMenuFontFamily}
              onChange={(e) => updateDraft('titlebarMenuFontFamily', e.target.value)}
            >
              {UI_FONT_OPTIONS.map((item) => (
                <option key={item.label} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="settings-label">标题栏菜单字号</span>
            <select
              className="settings-input settings-input-number"
              title="标题栏菜单字号"
              value={draft.titlebarMenuFontSize}
              onChange={(e) => handleNumberChange('titlebarMenuFontSize', e.target.value)}
            >
              {TITLEBAR_FONT_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
            <span className="settings-unit">px</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">工具栏图标大小（高度自动适配）</span>
            <input
              type="number"
              className="settings-input settings-input-number"
              title="工具栏图标大小"
              min={12}
              max={32}
              value={draft.toolbarIconSize}
              onChange={(e) => handleNumberChange('toolbarIconSize', e.target.value)}
            />
            <span className="settings-unit">px</span>
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">背景与透明度</h4>
          <div className="settings-row">
            <span className="settings-label">背景图</span>
            <input
              type="text"
              className="settings-input"
              title={draft.backgroundImagePath || '未设置背景图'}
              value={draft.backgroundImagePath}
              placeholder="未设置"
              readOnly
            />
            <div className="settings-row-actions">
              <button
                type="button"
                className="settings-browse-btn"
                onClick={() => { void pickBackgroundImage() }}
              >浏览…</button>
              <button
                type="button"
                className="settings-browse-btn"
                disabled={!draft.backgroundImagePath}
                onClick={() => updateDraft('backgroundImagePath', '')}
              >清除</button>
            </div>
          </div>
          <div className="settings-row">
            <span className="settings-label">填充方式</span>
            <select
              className="settings-input"
              title="背景图填充方式"
              value={draft.backgroundImageFit}
              disabled={!draft.backgroundImagePath}
              onChange={(e) => updateDraft('backgroundImageFit', e.target.value as IDESettings['backgroundImageFit'])}
            >
              {BACKGROUND_FIT_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">磨砂玻璃</span>
            <label
              className={`settings-switch${draft.backgroundImagePath ? '' : ' settings-switch-disabled'}`}
              aria-label="磨砂玻璃"
              title={draft.backgroundImagePath ? '模糊背景图，呈现磨砂玻璃效果' : '请先设置背景图'}
            >
              <input
                type="checkbox"
                className="settings-switch-input"
                checked={!!draft.backgroundImagePath && draft.backgroundFrostedGlass}
                disabled={!draft.backgroundImagePath}
                onChange={(e) => updateDraft('backgroundFrostedGlass', e.target.checked)}
              />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">磨砂强度</span>
            <input
              type="range"
              className="settings-range"
              title="背景图模糊程度：越大越模糊"
              min={1}
              max={MAX_FROSTED_BLUR}
              value={draft.backgroundFrostedBlur}
              disabled={!draft.backgroundImagePath || !draft.backgroundFrostedGlass}
              onChange={(e) => handleNumberChange('backgroundFrostedBlur', e.target.value)}
            />
            <span className="settings-unit settings-unit-percent">{draft.backgroundFrostedBlur}px</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">前景透明度</span>
            <input
              type="range"
              className="settings-range"
              title="界面前景的不透明度：越低背景图越明显，100% 时不显示背景图"
              min={MIN_FOREGROUND_OPACITY}
              max={100}
              value={draft.backgroundForegroundOpacity}
              disabled={!draft.backgroundImagePath}
              onChange={(e) => handleNumberChange('backgroundForegroundOpacity', e.target.value)}
            />
            <span className="settings-unit settings-unit-percent">{draft.backgroundForegroundOpacity}%</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">整体透明度</span>
            <input
              type="range"
              className="settings-range"
              title="整个窗口的不透明度：越低越能透过窗口看到桌面"
              min={MIN_WINDOW_OPACITY}
              max={100}
              value={draft.windowOpacity}
              onChange={(e) => handleNumberChange('windowOpacity', e.target.value)}
            />
            <span className="settings-unit settings-unit-percent">{draft.windowOpacity}%</span>
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">字体</h4>
          <div className="settings-row">
            <span className="settings-label">界面字体</span>
            <select
              className="settings-input"
              title="界面字体"
              value={draft.fontFamily}
              onChange={(e) => updateDraft('fontFamily', e.target.value)}
            >
              {UI_FONT_OPTIONS.map((item) => (
                <option key={item.label} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="settings-label">界面字号</span>
            <select
              className="settings-input settings-input-number"
              title="界面字号"
              value={draft.fontSize}
              onChange={(e) => handleNumberChange('fontSize', e.target.value)}
            >
              {UI_FONT_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
            <span className="settings-unit">px</span>
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">编辑器</h4>
          <div className="settings-row">
            <span className="settings-label">编辑器字体</span>
            <select
              className="settings-input"
              title="编辑器字体"
              value={draft.editorFontFamily}
              onChange={(e) => updateDraft('editorFontFamily', e.target.value)}
            >
              {EDITOR_FONT_OPTIONS.map((item) => (
                <option key={item.label} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="settings-label">编辑器字号</span>
            <select
              className="settings-input settings-input-number"
              title="编辑器字号"
              value={draft.editorFontSize}
              onChange={(e) => handleNumberChange('editorFontSize', e.target.value)}
            >
              {EDITOR_FONT_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
            <span className="settings-unit">px</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">编辑器行高</span>
            <select
              className="settings-input settings-input-number"
              title="编辑器行高"
              value={draft.editorLineHeight}
              onChange={(e) => handleNumberChange('editorLineHeight', e.target.value)}
            >
              {EDITOR_LINE_HEIGHT_OPTIONS.map((height) => (
                <option key={height} value={height}>{height}</option>
              ))}
            </select>
            <span className="settings-unit">px</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">子程序表头冻结（实验功能）</span>
            <label className="settings-switch" aria-label="子程序表头冻结">
              <input
                type="checkbox"
                className="settings-switch-input"
                checked={draft.editorFreezeSubTableHeader}
                onChange={(e) => updateDraft('editorFreezeSubTableHeader', e.target.checked)}
              />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">代码预览区（缩略图）</span>
            <label className="settings-switch" aria-label="代码预览区">
              <input
                type="checkbox"
                className="settings-switch-input"
                checked={draft.editorShowMinimapPreview}
                onChange={(e) => updateDraft('editorShowMinimapPreview', e.target.checked)}
              />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">变量汇总面板</span>
            <label className="settings-switch" aria-label="变量汇总面板">
              <input
                type="checkbox"
                className="settings-switch-input"
                checked={draft.editorShowVarSummaryPanel}
                onChange={(e) => updateDraft('editorShowVarSummaryPanel', e.target.checked)}
              />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">流程线渲染</span>
            <select
              className="settings-input"
              title="表格编辑器流程线的渲染后端（来自渲染后端插件）"
              value={draft.tableRendererId}
              onChange={(e) => updateDraft('tableRendererId', e.target.value)}
            >
              <option value="">默认（DOM）</option>
              {flowLineRenderers.map(r => (
                <option key={r.id} value={r.id} title={r.description}>{r.displayName}</option>
              ))}
            </select>
            <span className="settings-unit" />
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">可视化设计器</h4>
          <div className="settings-row">
            <span className="settings-label">画布模式</span>
            <select
              className="settings-input"
              title="可视化设计器画布模式"
              value={draft.designerCanvasMode}
              onChange={(e) => updateDraft('designerCanvasMode', e.target.value as IDESettings['designerCanvasMode'])}
            >
              <option value="center">居中显示（中心点缩放，按住空格可平移）</option>
              <option value="topleft">左上角固定（易语言风格，缩放以左上角为基准）</option>
            </select>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">VC6 现代样式</span>
            <label className="settings-switch" aria-label="VC6 现代样式">
              <input
                type="checkbox"
                className="settings-switch-input"
                title="启用后编译出的 Windows 程序使用现代控件主题（comctl32 v6）；关闭则使用经典 Win32 灰样式"
                checked={draft.designerVc6Style}
                onChange={(e) => updateDraft('designerVc6Style', e.target.checked)}
              />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">AI 助手</h4>
          <div className="settings-row">
            <span className="settings-label">AI 助手字体</span>
            <select
              className="settings-input"
              title="AI 助手字体"
              value={draft.aiFontFamily}
              onChange={(e) => updateDraft('aiFontFamily', e.target.value)}
            >
              {AI_FONT_OPTIONS.map((item) => (
                <option key={item.label} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="settings-label">AI 助手字号</span>
            <select
              className="settings-input settings-input-number"
              title="AI 助手字号"
              value={draft.aiFontSize}
              onChange={(e) => handleNumberChange('aiFontSize', e.target.value)}
            >
              {AI_FONT_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
            <span className="settings-unit">px</span>
          </div>
          <div className="settings-row">
            <span className="settings-label">默认模型</span>
            <select
              className="settings-input"
              title="默认模型"
              value={draft.aiModel}
              onChange={(e) => updateDraft('aiModel', e.target.value as IDESettings['aiModel'])}
            >
              {aiModelOptions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">DeepSeek API Key</span>
            <input
              type="password"
              className="settings-input"
              title="仅供自带 Key 的模型直连 DeepSeek，社区模型无需填写"
              value={draft.aiDeepseekApiKey}
              onChange={(e) => updateDraft('aiDeepseekApiKey', e.target.value)}
              placeholder="sk-...（社区模型无需填写）"
              autoComplete="off"
            />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">GLM API Key</span>
            <input
              type="password"
              className="settings-input"
              title="GLM API Key"
              value={draft.aiGlmApiKey}
              onChange={(e) => updateDraft('aiGlmApiKey', e.target.value)}
              placeholder="glm-..."
              autoComplete="off"
            />
            <span className="settings-unit" />
          </div>
          {/* 插件提供的模型提供方：各自一个 API Key */}
          {providerKeySlots.map(slot => (
            <div className="settings-row" key={slot.key}>
              <span className="settings-label">{slot.label} API Key</span>
              <input
                type="password"
                className="settings-input"
                title={`${slot.label} API Key（插件 ${slot.pluginId}${slot.envKey ? `，未填写时读取环境变量 ${slot.envKey}` : ''}）`}
                value={draft.aiProviderApiKeys[slot.key] ?? ''}
                onChange={(e) => updateDraft('aiProviderApiKeys', { ...draft.aiProviderApiKeys, [slot.key]: e.target.value })}
                autoComplete="off"
              />
              <span className="settings-unit" />
            </div>
          ))}
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">编译</h4>
          <div className="settings-row">
            <span className="settings-label">默认编译器</span>
            <select
              className="settings-input"
              title="默认编译器（来自编译器插件；项目文件里的 Compiler= 优先）"
              value={draft.compilerId}
              onChange={(e) => updateDraft('compilerId', e.target.value)}
            >
              <option value="">自动（Windows x64 控制台优先使用内置原生编译器）</option>
              {compilers.map(c => (
                <option key={c.id} value={c.id}>{c.displayName}{c.builtin ? '' : `（插件 ${c.pluginId}）`}</option>
              ))}
            </select>
            <span className="settings-unit" />
          </div>
          {compilers.length === 0 && (
            <p className="settings-hint settings-hint-warning">没有可用的编译器：请在插件管理中启用编译器插件。</p>
          )}
          <div className="settings-row">
            <span className="settings-label">编译器路径</span>
            <input
              type="text"
              className="settings-input"
              title="Zig 编译器路径（zig.exe 或其所在目录）"
              value={draft.compilerZigPath}
              onChange={(e) => updateDraft('compilerZigPath', e.target.value)}
              placeholder="留空自动查找 IDE 目录下 compiler\zig"
              autoComplete="off"
            />
            <button
              type="button"
              className="settings-browse-btn"
              onClick={() => { void pickCompilerPath() }}
            >浏览…</button>
          </div>
          <div className="settings-row">
            <span className="settings-label">优化级别</span>
            <select
              className="settings-input"
              title="编译（生成可执行文件）时的优化级别；运行/调试始终用 O0 保证响应速度"
              value={draft.compilerOptimizeLevel}
              onChange={(e) => updateDraft('compilerOptimizeLevel', e.target.value as IDESettings['compilerOptimizeLevel'])}
            >
              <option value="O0">O0（不优化，编译最快）</option>
              <option value="O1">O1（轻度优化）</option>
              <option value="O2">O2（发布推荐）</option>
              <option value="Os">Os（优化体积）</option>
            </select>
            <span className="settings-unit" />
          </div>
        </div>

        <div className="settings-group">
          <h4 className="settings-group-title">MCP 与智能体编译</h4>
          {([
            ['compilerDefaultStaticLink','编译工具默认静态链接（不影响运行、调试及菜单）'],
            ['mcpSessionEdits','MCP 编辑时可选择本次工程会话内免重复确认'],
            ['mcpSessionCompile','MCP 编译时可选择本次工程会话内免重复确认'],
          ] as const).map(([key,label]) => <label className="settings-row" key={key}>
            <input type="checkbox" checked={draft[key]} onChange={e=>updateDraft(key,e.target.checked)} />
            <span>{label}</span>
          </label>)}
          <p>会话授权适用于连接此服务的全部客户端。保存文件、新建工程、运行和执行命令仍逐次确认。静态链接需编译器和依赖库支持。</p>
        </div>

        <div className="settings-group">
          <h4 className="settings-group-title">Android 运行</h4>
          <div className="settings-row">
            <span className="settings-label">模拟器类型</span>
            <select
              className="settings-input"
              title="Android 模拟器类型"
              value={draft.androidEmulatorKind}
              onChange={(e) => updateDraft('androidEmulatorKind', e.target.value as IDESettings['androidEmulatorKind'])}
            >
              {ANDROID_EMULATOR_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">Android SDK 路径</span>
            <input type="text" className="settings-input" title="Android SDK 路径" value={draft.androidSdkPath} onChange={(e) => updateDraft('androidSdkPath', e.target.value)} placeholder="C:\Users\用户名\AppData\Local\Android\Sdk" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">ADB 路径</span>
            <input type="text" className="settings-input" title="ADB 路径" value={draft.androidAdbPath} onChange={(e) => updateDraft('androidAdbPath', e.target.value)} placeholder="留空则使用 SDK\\platform-tools\\adb.exe 或 PATH" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">Gradle 路径</span>
            <input type="text" className="settings-input" title="Gradle 路径" value={draft.androidGradlePath} onChange={(e) => updateDraft('androidGradlePath', e.target.value)} placeholder="gradle 或 gradle.bat" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">雷电启动程序</span>
            <input type="text" className="settings-input" title="雷电模拟器启动程序路径" value={draft.androidEmulatorExePath} onChange={(e) => updateDraft('androidEmulatorExePath', e.target.value)} placeholder="dnplayer.exe 或 dnconsole.exe" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">启动参数</span>
            <input type="text" className="settings-input" title="模拟器启动参数" value={draft.androidEmulatorLaunchArgs} onChange={(e) => updateDraft('androidEmulatorLaunchArgs', e.target.value)} placeholder="可留空" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">ADB 连接地址</span>
            <input type="text" className="settings-input" title="ADB 连接地址" value={draft.androidAdbConnectAddress} onChange={(e) => updateDraft('androidAdbConnectAddress', e.target.value)} placeholder="127.0.0.1:5555，可留空" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">ADB 设备 ID</span>
            <input type="text" className="settings-input" title="ADB 设备 ID" value={draft.androidAdbDeviceId} onChange={(e) => updateDraft('androidAdbDeviceId', e.target.value)} placeholder="留空则自动选择第一个在线设备" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">包名前缀</span>
            <input type="text" className="settings-input" title="Android 包名前缀" value={draft.androidPackagePrefix} onChange={(e) => updateDraft('androidPackagePrefix', e.target.value)} placeholder="com.ycide.app" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">compileSdk</span>
            <input type="number" className="settings-input settings-input-number" title="compileSdk" min={23} max={99} value={draft.androidCompileSdk} onChange={(e) => handleNumberChange('androidCompileSdk', e.target.value)} />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">AGP 版本</span>
            <input type="text" className="settings-input" title="Android Gradle Plugin 版本" value={draft.androidGradlePluginVersion} onChange={(e) => updateDraft('androidGradlePluginVersion', e.target.value)} placeholder="8.5.2" autoComplete="off" />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">自动启动模拟器</span>
            <label className="settings-switch" aria-label="自动启动 Android 模拟器">
              <input type="checkbox" className="settings-switch-input" checked={draft.androidAutoStartEmulator} onChange={(e) => updateDraft('androidAutoStartEmulator', e.target.checked)} />
              <span className="settings-switch-track" aria-hidden="true" />
            </label>
            <span className="settings-unit" />
          </div>
        </div>
        <div className="settings-group">
          <h4 className="settings-group-title">支持库</h4>
          <div className="settings-row">
            <span className="settings-label">在线索引地址</span>
            <input
              type="url"
              className="settings-input"
              title="在线索引地址"
              value={draft.libraryStoreIndexUrl}
              onChange={(e) => updateDraft('libraryStoreIndexUrl', e.target.value)}
              placeholder="https://ycide.dev/libraries/index.json"
              autoComplete="off"
            />
            <span className="settings-unit" />
          </div>
          <div className="settings-row">
            <span className="settings-label">索引签名公钥</span>
            <textarea
              className="settings-input"
              title="商店索引签名公钥：每行一个（scripts/plugin-pack.mjs keygen 生成的公钥）。填写后，没有有效签名的索引会被拒绝"
              rows={2}
              value={draft.storeIndexPublicKeys.join('\n')}
              onChange={(e) => updateDraft('storeIndexPublicKeys', e.target.value.split(/\r?\n/))}
              placeholder="自建商店时填写，每行一个；留空则不校验索引签名"
              spellCheck={false}
            />
            <span className="settings-unit" />
          </div>
        </div>
      </div>
      <footer className="settings-footer">
        <button type="button" className="settings-btn" onClick={handleReset}>恢复默认</button>
        <button type="button" className="settings-btn" onClick={handleCancel}>取消</button>
        <button type="button" className="settings-btn settings-btn-primary" onClick={handleSubmit}>确定</button>
      </footer>
    </div>
  )
}

export default SettingsDialog
