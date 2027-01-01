const fs = require('node:fs');
const path = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

test.describe('ycIDE keyboard navigation regression', () => {
  test('resizers, activity buttons and tablists are keyboard operable', async ({}, info) => {
    const appRoot = path.resolve(__dirname, '..', '..');
    const builtMainEntry = path.join(appRoot, 'out', 'main', 'index.js');
    const builtRendererEntry = path.join(appRoot, 'out', 'renderer', 'index.html');

    expect(fs.existsSync(builtMainEntry)).toBeTruthy();
    expect(fs.existsSync(builtRendererEntry)).toBeTruthy();

    const electronApp = await electron.launch({
      args: [appRoot, '--user-data-dir=' + info.outputPath('profile')],
      cwd: appRoot,
      env: {
        ...process.env,
        CI: '1',
      },
    });

    try {
      const window = await electronApp.firstWindow();
      await window.waitForLoadState('domcontentloaded');

      const sidebarResizer = window.getByRole('separator', { name: '调整侧栏宽度' });
      await expect(sidebarResizer).toBeVisible();
      await sidebarResizer.focus();
      const sidebarBefore = parseInt(await sidebarResizer.getAttribute('aria-valuenow'), 10);
      await window.keyboard.press('ArrowRight');
      const sidebarAfter = parseInt(await sidebarResizer.getAttribute('aria-valuenow'), 10);
      expect(sidebarAfter).toBeGreaterThanOrEqual(sidebarBefore);

      const outputResizer = window.getByRole('separator', { name: '调整输出面板高度' });
      await expect(outputResizer).toBeVisible();
      await outputResizer.focus();
      const outputBefore = parseInt(await outputResizer.getAttribute('aria-valuenow'), 10);
      await window.keyboard.press('ArrowUp');
      const outputAfter = parseInt(await outputResizer.getAttribute('aria-valuenow'), 10);
      expect(outputAfter).toBeGreaterThanOrEqual(outputBefore);

      const activity = window.getByRole('navigation', { name: '主活动栏' });
      for (const name of ['属性', '源代码管理', '项目管理器']) {
        const button = activity.getByRole('button', { name, exact: true });
        await button.press('Enter');
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expect(window.locator('#workbench-side-panel')).toHaveAccessibleName(name);
      }

      const outputTabOutput = window.getByRole('tab', { name: '输出' });
      const outputTabHint = window.getByRole('tab', { name: '提示' });
      await outputTabOutput.focus();
      await window.keyboard.press('ArrowRight');
      await expect(window.getByRole('tab', { name: '终端' })).toBeFocused();
      await window.keyboard.press('ArrowRight');
      await expect(outputTabHint).toHaveAttribute('aria-selected', 'true');
      await window.getByRole('tab', { name: '终端' }).click();
      await expect(window.locator('.output-terminal-xterm textarea')).toBeFocused();
    } finally {
      await electronApp.close();
    }
  });
});
