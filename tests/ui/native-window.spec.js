const { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

test('IDE 用显式选择的原生后端构建并运行 Win32 窗口工程', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64');
  const root = resolve(__dirname, '..', '..');
  const scratch = mkdtempSync(join(tmpdir(), 'ycide-native-window-ui-'));
  const projectDir = join(scratch, 'project');
  let app;
  let win;
  try {
    mkdirSync(projectDir);
    for (const file of ['原生窗口.epp', '_启动窗口.efw', '_启动窗口.eyc']) {
      copyFileSync(join(root, 'tests', 'fixtures', 'native-window', file), join(projectDir, file));
    }
    app = await electron.launch({
      args: [root, `--user-data-dir=${join(scratch, 'profile')}`, join(projectDir, '原生窗口.epp')],
      cwd: root,
      env: { ...process.env, CI: '1' },
    });
    win = await app.firstWindow();
    await expect(win.locator('.vd-form-canvas')).toBeVisible();
    await win.evaluate(() => {
      const stop = window.api.on('compiler:output', message => {
        if (message?.text === '* 17') {
          window.nativeWindowStarted = true;
          stop();
        }
      });
    });
    await win.locator('.toolbar-btn-run').click();
    await expect.poll(() => win.evaluate(() => window.nativeWindowStarted)).toBe(true);
    expect(existsSync(join(projectDir, 'build', 'native', 'windows-x64', '原生窗口.exe'))).toBe(true);
    expect(await win.evaluate(() => window.api.compiler.isRunning())).toBe(true);
  } finally {
    try {
      await win?.evaluate(() => window.api.compiler.stop()).catch(() => undefined);
      await app?.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});
