const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { launchIsolatedApp } = require('./helpers/launch-app');

test.describe('ycIDE Electron startup', () => {
  test('launches and shows the main window', async () => {
    const appRoot = path.resolve(__dirname, '..', '..');
    const builtMainEntry = path.join(appRoot, 'out', 'main', 'index.js');
    const builtRendererEntry = path.join(appRoot, 'out', 'renderer', 'index.html');

    expect(fs.existsSync(builtMainEntry)).toBeTruthy();
    expect(fs.existsSync(builtRendererEntry)).toBeTruthy();

    const { app: electronApp, userData } = await launchIsolatedApp();

    try {
      const window = await electronApp.firstWindow();
      await window.waitForLoadState('domcontentloaded');

      await expect(window.locator('.titlebar')).toBeVisible();
      await expect(window.getByText('ycIDE - 易承语言集成开发环境')).toBeVisible();
      for (const selector of ['.titlebar-icon-image', '.editor-mascot', '.statusbar-left img']) {
        const icon = window.locator(selector).first();
        await expect(icon).toBeVisible();
        await expect.poll(() => icon.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
      }
      await expect(window.locator('.sidebar')).toBeVisible();
      await expect(window.getByText('暂无打开的项目')).toBeVisible();
    } finally {
      await electronApp.close();
      fs.rmSync(userData, { recursive: true, force: true });
    }
  });
});
