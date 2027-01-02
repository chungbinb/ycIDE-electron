import soda from './skins/ycide.angels/soda.png?inline'
import trio from './skins/ycide.angels/trio.png?inline'
import heart from './skins/ycide.angels/heart.png?inline'
import coast from './skins/ycide.liquid/coast.png?inline'
/// <reference types="vite/client" />
import studioPreview from './skins/ycide.studio/preview.png?inline'
import studio from './skins/ycide.studio/definition.json'
import { collection } from './skinCollection'
import { menuIds, defaultSkinId, validateSkin, type SkinBundle, type SkinDefinition } from './skin'
import { moveView, patchGroup } from './workbench/tree'
import { presetLayout } from './workbench/profile'
import manifest from './skins/ycide.classic/manifest.json'
import layout from './skins/ycide.classic/layout.json'
import theme from './skins/ycide.classic/theme.json'
import style from './skins/ycide.classic/style.json'
import menus from './skins/ycide.classic/menus.json'
import toolbars from './skins/ycide.classic/toolbars.json'
import editor from './skins/ycide.classic/editor.json'
import windows from './skins/ycide.classic/windows.json'
import welcome from './skins/ycide.classic/welcome.json'
import preview from './skins/ycide.classic/preview.png?inline'

import homePreview from './skins/ycide.default/preview.png?inline'
import panelsPreview from './skins/ycide.panels/preview.png?inline'
import aiPreview from './skins/ycide.ai/preview.png?inline'
import focusPreview from './skins/ycide.focus/preview.png?inline'
import dualPreview from './skins/ycide.dual/preview.png?inline'

const previews = { panels: panelsPreview, ai: aiPreview, focus: focusPreview, dual: dualPreview }
// 与本地导入共用同一份校验器，声明随应用编译，恢复默认时不依赖用户目录。
export function builtinSkins(version: string): SkinBundle[] {
  const home = {
    manifest: {
      format: 1,
      id: defaultSkinId,
      name: 'ycIDE 默认',
      author: 'ycIDE',
      license: 'ycIDE 项目许可',
      version: '1.0.0',
      minHost: '0.1.10',
      entry: 'layout.json',
      description: '保留现有配色和个人布局。左侧活动栏可切换面板，右侧可打开 AI 助手。',
    },
    layout: presetLayout(),
  }
  function builtin(raw: unknown, images: Record<string, string> = {}): SkinBundle {
    return { definition: validateSkin(raw, version, new Set(Object.keys(images))), images, builtin: true }
  }
  function preset(
    id: keyof typeof previews,
    name: string,
    description: string,
    base: string,
    accent: string,
    options: Partial<SkinDefinition>
  ) {
    return builtin(
      {
        manifest: { ...home.manifest, id: 'ycide.' + id, name, description },
        theme: {
          base,
          colors: {
            '--accent': accent,
            '--border-focus': accent,
            '--statusbar-bg': accent,
            '--statusbar-text': '#ffffff',
          },
        },
        ...options,
      },
      { 'preview.png': previews[id] }
    )
  }
  const panels = presetLayout()
  panels.tree = moveView(panels.tree, 'property', { target: 'documents', edge: 'right' })
  panels.outputTab = 'debug'
  const focus = presetLayout()
  focus.tree = patchGroup(patchGroup(focus.tree, 'project', { collapsed: true }), 'output', {
    collapsed: true,
  })
  const ai = presetLayout()
  ai.tree = patchGroup(ai.tree, 'output', { collapsed: true })
  const dual = presetLayout(false, true)
  dual.tree = patchGroup(dual.tree, 'output', { collapsed: true })
  return [
    builtin(home, { 'preview.png': homePreview }),
    builtin(
      { manifest, layout, theme, style, menus, toolbars, editor, windows, welcome },
      { 'preview.png': preview }
    ),
    preset(
      'panels',
      '经典多面板',
      '工程在左、属性在右。用第二排工具设置断点，底部查看调试与调用栈。',
      '默认浅色',
      '#354b86',
      {
        layout: panels,
        welcome: { kind: 'portal', heading: 'ycIDE · 经典多面板', sections: ['recent', 'notes', 'help'] },
        windows: { title: 'separate', prefer: 'project' },
        style: { density: 'compact', font: 'yahei', radius: 2 },
        toolbars: {
          rows: [
            [
              'file:newProject',
              'file:openProject',
              'file:save',
              'file:saveAll',
              '|',
              'edit:undo',
              'edit:redo',
              'edit:find',
              '|',
              'view:project',
              'view:property',
              'view:output',
              '|',
              'targets',
            ],
            [
              'build:compile',
              '|',
              'debug:run',
              'debug:stop',
              'pause',
              'debug:stepOver',
              'debug:stepInto',
              'debug:stepOut',
              'debug:toggleBreakpoint',
            ],
          ],
        },
      }
    ),
    preset(
      'focus',
      '极简专注',
      '保留菜单与文档。按 Alt+V 找回工具，按 Alt+W 恢复默认界面，Ctrl+S 保存。',
      '默认深色',
      '#246a63',
      {
        welcome: { kind: 'simple' },
        layout: { ...focus, toolbar: 'hidden', showActivity: false, status: false },
        windows: {},
        menus: { order: [...menuIds], prefixKeys: true },
        editor: { minimap: false, summary: false },
        theme: {
          base: '默认深色',
          colors: {
            '--accent': '#47c9aa',
            '--titlebar-bg': '#182a2c',
            '--bg-primary': '#162527',
            '--bg-secondary': '#182a2c',
            '--bg-tertiary': '#243638',
          },
        },
      }
    ),
    preset(
      'ai',
      'AI 编程',
      '右侧对话，编辑区查看修改。通过修改卡片对比并保留或撤销，发送前请检查上下文。',
      '默认深色',
      '#68449d',
      {
        layout: { ...ai, aiOpen: true, aiWidth: 440 },
        editor: { minimap: false, inlineReview: true },
        windows: { prefer: 'project' },
        toolbars: {
          rows: [
            [
              'file:openProject',
              'file:saveAll',
              '|',
              'edit:undo',
              'edit:redo',
              'edit:find',
              '|',
              'git:open',
              'view:ai',
              'view:output',
              '|',
              'debug:run',
              'debug:stop',
              'targets',
            ],
          ],
        },
      }
    ),
    preset(
      'dual',
      '双屏工作台',
      '工程靠右。用工具栏分离当前文档后拖至副屏；单屏可从窗口菜单召回。',
      '默认浅色',
      '#006d78',
      {
        layout: { ...dual, documents: 'mdi', toolbar: 'bottom' },
        windows: { mdi: 'framed', detached: 'accent', showTabs: true, prefer: 'project' },
        toolbars: {
          rows: [
            [
              'window:detach',
              'window:recall',
              'window:list',
              '|',
              'window:columns',
              'window:rows',
              'window:cascade',
              '|',
              'file:saveAll',
              'view:output',
              'view:ai',
              '|',
              'debug:run',
              'debug:stop',
              'targets',
            ],
          ],
        },
      }
    ),
    ...collection().map(({ definition, preview }) =>
      builtin(definition, {
        'preview.png': preview,
        ...(definition.manifest.id === 'ycide.angels'
          ? { 'images/soda.png': soda, 'images/trio.png': trio, 'icons/heart.png': heart }
          : {}),
        ...(definition.manifest.id === 'ycide.liquid' ? { 'images/coast.png': coast } : {}),
      })
    ),
    builtin(studio, { 'preview.png': studioPreview }),
  ]
}
