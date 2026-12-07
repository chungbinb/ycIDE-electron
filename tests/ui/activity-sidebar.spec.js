const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

test('主活动栏分别打开项目、支持库和属性面板', async () => {
  const root = resolve(__dirname, '..', '..');
  const profile = mkdtempSync(join(tmpdir(), 'ycide-activity-sidebar-'));
  let app;
  try {
    app = await electron.launch({
      args: [root, `--user-data-dir=${profile}`],
      cwd: root,
      env: { ...process.env, CI: '1' },
    });
    const win = await app.firstWindow();
    const activity = win.getByRole('navigation', { name: '主活动栏' });
    const project = activity.getByRole('button', { name: '项目管理器', exact: true });
    const library = activity.getByRole('button', { name: '支持库', exact: true });
    const property = activity.getByRole('button', { name: '属性', exact: true });
    const sidebar = win.locator('#workbench-side-panel');

    await expect(project).toHaveAttribute('aria-pressed', 'true');
    await expect(sidebar).toHaveAccessibleName('项目管理器');
    await expect(sidebar.getByText('暂无打开的项目')).toBeVisible();
    expect((await activity.boundingBox()).x).toBeLessThan((await sidebar.boundingBox()).x);

    await library.click();
    await expect(library).toHaveAttribute('aria-pressed', 'true');
    await expect(project).toHaveAttribute('aria-pressed', 'false');
    await expect(sidebar).toHaveAccessibleName('支持库');
    await expect(sidebar.locator('#sidebar-panel-library')).toBeVisible();
    await expect(activity.getByRole('button', { name: '插件', exact: true })).not.toHaveClass(/\bactive\b/);

    await property.press('Enter');
    await expect(property).toHaveAttribute('aria-pressed', 'true');
    await expect(sidebar).toHaveAccessibleName('属性');
    await expect(sidebar.getByText('请选择一个控件或窗口以查看属性')).toBeVisible();
    await expect(sidebar.locator('.sidebar-tabs')).toHaveCount(0);

    await activity.getByRole('button', { name: '收缩侧边栏' }).click();
    await expect(sidebar).toHaveCount(0);
    await project.click();
    await expect(sidebar).toHaveAccessibleName('项目管理器');
    await expect(project).toHaveAttribute('aria-pressed', 'true');
  } finally {
    try {
      await app?.close();
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  }
});
