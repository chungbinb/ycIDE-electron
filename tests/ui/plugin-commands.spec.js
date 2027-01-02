/**
 * 插件化阶段 0 端到端验证（真启动 IDE）：菜单与快捷键改由内置插件清单生成后，
 * 标题栏菜单、菜单命令、全局快捷键都能正常工作。
 *
 * 只做不改动用户配置的操作（不切换主题、不打开项目）。
 */
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { launchIsolatedApp } = require('./helpers/launch-app');

test.describe('插件贡献的菜单与快捷键', () => {
  test('插件入口只切换侧栏，搜索并点选插件后复用详情标签', async () => {
    const { app } = await launchIsolatedApp();
    try {
      const win = await app.firstWindow();
      await win.getByTitle('支持库', { exact: true }).first().click();
      const library = win.locator('#sidebar-panel-library');
      await expect(library).toBeVisible();
      const dialog = win.getByRole('region', { name: '插件管理' });
      const workbench = dialog.locator('[data-plugin-id="ycide.workbench"]');
      await win.getByRole('button', { name: '插件', exact: true }).click();
      await expect(workbench).toBeVisible();
      await expect(library).not.toBeVisible();
      await expect(win.locator('.editor-tab')).toHaveCount(0);
      const search = dialog.getByRole('searchbox');
      await search.fill('ycide.build');
      await expect(workbench).toHaveCount(0);
      await dialog.locator('[data-plugin-id="ycide.build"]').click();
      const detail = win.getByRole('region', { name: '插件详情' });
      await expect(detail).toContainText('build:compile');
      await search.press('Escape');
      await workbench.click();
      await expect(detail).toContainText('ycide.workbench');
      await expect(win.locator('.editor-tab')).toHaveCount(1);
      await win.locator('.editor-tab-close').click();
      await expect(detail).toHaveCount(0);
      await expect(workbench).toBeVisible();
      await win.getByTitle('支持库', { exact: true }).first().click();
      await expect(win.getByText('插件功能正在开发中。')).toHaveCount(0);
      await win.getByRole('menuitem', { name: '工具(T)', exact: true }).click();
      await win.getByRole('menuitem', { name: /插件管理/ }).click();
      await expect(workbench).toBeVisible();
    } finally {
      await app.close();
    }
  });

  test('菜单由插件清单生成：顶层菜单齐全、未打开项目文件时保存类命令置灰、菜单命令与快捷键可执行', async () => {
    const { app } = await launchIsolatedApp();
    try {
      const win = await app.firstWindow();
      await win.waitForLoadState('domcontentloaded');
      await expect(win.locator('.titlebar')).toBeVisible();

      // 顶层菜单：来自 workbench / project / build / debug 四个内置插件，按 order 排列
      const menubar = win.locator('nav.titlebar-menu > .titlebar-menu-item > button');
      await expect(menubar).toHaveText(['文件(F)', '编辑(E)', '查看(V)', '插入(I)', '编译(B)', '调试(D)', '工具(T)', '窗口(W)', '帮助(H)']);

      // 没有工程时也能用布局命令找回面板。
      await win.getByRole('menuitem', { name: '窗口(W)', exact: true }).click();
      const layout = win.locator('.titlebar-dropdown').getByRole('menuitem', { name: /^布局与面板/ });
      await expect(layout).toContainText('Ctrl+Shift+L');
      await layout.click();
      await expect(win.getByRole('dialog', { name: '布局与面板' })).toBeVisible();
      await win.keyboard.press('Escape');
      await expect(win.getByRole('dialog', { name: '布局与面板' })).toHaveCount(0);

      // 文件菜单：分组、快捷键显示文字、enablement（未打开项目文件 → 保存置灰）
      await win.getByRole('menuitem', { name: '文件(F)', exact: true }).click();
      const dropdown = win.locator('.titlebar-dropdown');
      await expect(dropdown.getByRole('menuitem', { name: /新建文件\(F\)/ })).toContainText('Ctrl+Alt+N');
      await expect(dropdown.getByRole('menuitem', { name: /^保存\(S\)/ })).toBeDisabled();
      await expect(dropdown.getByRole('menuitem', { name: /最近打开/ })).toBeVisible();
      await expect(dropdown.locator(':scope > .titlebar-dropdown-divider')).toHaveCount(4);
      await win.getByRole('menuitem', { name: '文件(F)', exact: true }).click();
      await expect(win.locator('.titlebar-dropdown')).toHaveCount(0);

      // 菜单命令：工具 → 系统设置（在独立弹出窗口中打开）
      await win.getByRole('menuitem', { name: '工具(T)', exact: true }).click();
      const settingsWindowPromise = app.waitForEvent('window');
      await win.getByRole('menuitem', { name: /系统设置/ }).click();
      const settingsWindow = await settingsWindowPromise;
      await expect(settingsWindow.locator('.settings-dialog')).toBeVisible();
      await settingsWindow.locator('.settings-close').click();

      // 菜单命令：帮助 → 关于
      await win.getByRole('menuitem', { name: '帮助(H)', exact: true }).click();
      await win.getByRole('menuitem', { name: /关于/ }).click();
      await expect(win.locator('.about-dialog')).toBeVisible();
      await win.keyboard.press('Escape');
      await expect(win.locator('.about-dialog')).toHaveCount(0);

      // 内置彩色主题包（数据插件）贡献的主题出现在 查看 → 主题 子菜单里
      await win.getByRole('menuitem', { name: '查看(V)', exact: true }).click();
      await win.locator('.titlebar-dropdown').getByRole('menuitem', { name: /^主题/ }).hover();
      await expect(win.locator('.titlebar-submenu')).toContainText('抹茶绿');
      await expect(win.locator('.titlebar-submenu')).toContainText('深海蓝-渐变');
      await win.getByRole('menuitem', { name: '查看(V)', exact: true }).click();

      // 全局快捷键：Ctrl+Alt+N → file:newFile，新建未命名文本标签
      await win.locator('.titlebar-title').click();
      await win.keyboard.press('Control+Alt+N');
      await expect(win.locator('.editor-tab', { hasText: '未命名' })).toHaveCount(1);
    } finally {
      await app.close();
    }
  });

  test('用户插件：在独立的插件宿主进程里运行，菜单、快捷键、消息、调用内置命令都打通', async () => {
    const { app } = await launchIsolatedApp({
      YCIDE_EXTRA_PLUGIN_DIRS: path.resolve(__dirname, '..', 'fixtures', 'plugins'),
    });
    try {
      const win = await app.firstWindow();
      await win.waitForLoadState('domcontentloaded');
      await expect(win.locator('.titlebar')).toBeVisible();

      // 示例插件的菜单项并入「工具」菜单（插件状态由主进程异步下发，菜单随之刷新）
      await win.getByRole('menuitem', { name: '工具(T)', exact: true }).click();
      const greet = win.locator('.titlebar-dropdown').getByRole('menuitem', { name: /打招呼（示例插件）/ });
      await expect(greet).toContainText('Ctrl+Alt+H');
      await greet.click();
      await expect(win.getByText('[插件 demo.hello] 你好，易语言开发者！（第 1 次，来自示例插件）')).toBeVisible();

      // 插件贡献的快捷键
      await win.locator('.titlebar-title').click();
      await win.keyboard.press('Control+Alt+H');
      await expect(win.getByText('[插件 demo.hello] 你好，易语言开发者！（第 2 次，来自示例插件）')).toBeVisible();

      // 插件调用内置命令：插件进程 → 主进程 → 渲染进程执行 help:about
      await win.getByRole('menuitem', { name: '工具(T)', exact: true }).click();
      await win.locator('.titlebar-dropdown').getByRole('menuitem', { name: /通过插件打开关于/ }).click();
      await expect(win.locator('.about-dialog')).toBeVisible();
    } finally {
      await app.close();
    }
  });
});
