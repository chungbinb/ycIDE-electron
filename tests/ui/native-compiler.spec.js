const { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

test('IDE 自动使用内置原生插件编译并运行 Windows x64 控制台工程', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64');
  const root = resolve(__dirname, '..', '..');
  const scratch = mkdtempSync(join(tmpdir(), 'ycide-native-ui-'));
  const projectDir = join(scratch, 'project');
  let app;
  try {
    mkdirSync(projectDir);
    const fixture = join(root, 'tests', 'fixtures', 'native-compiler');
    for (const file of ['最小控制台.epp', '启动.eyc', '计算.eyc']) {
      copyFileSync(join(fixture, file), join(projectDir, file));
    }
    const epp = join(projectDir, '最小控制台.epp');
    writeFileSync(epp, readFileSync(epp, 'utf8').replace(/^Compiler=.*\r?\n/m, ''));
    app = await electron.launch({
      args: [root, `--user-data-dir=${join(scratch, 'profile')}`, epp],
      cwd: root,
      env: { ...process.env, CI: '1' },
    });
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    expect(await win.evaluate(() => window.api.compilerEnv.getWarmupState())).toMatchObject({ phase: 'ready' });
    const state = await win.evaluate(() => window.api.plugins.setEnabled('ycide.compiler-zig', false));
    expect(state.plugins.find(plugin => plugin.id === 'ycide.compiler-zig')?.status).toBe('disabled');

    const invocation = win.locator('.eyc-subrefcolor').filter({ hasText: /^取结果$/ }).last();
    await expect(invocation).toBeVisible();
    await expect(win.locator('.eyc-cmd-invalid').filter({ hasText: /^取结果$/ })).toHaveCount(0);
    await win.evaluate(() => {
      const stopOutput = window.api.on('compiler:output', message => {
        if (message?.text === '* 42') {
          window.nativeCompilerTrace = message.text;
          stopOutput();
        }
      });
      const stop = window.api.on('compiler:processExit', code => {
        window.nativeCompilerExitCode = code;
        stop();
      });
    });
    await win.locator('.toolbar-btn-run').click();
    await expect.poll(() => win.evaluate(() => window.nativeCompilerExitCode)).toBe(0);
    await expect.poll(() => win.evaluate(() => window.nativeCompilerTrace)).toBe('* 42');
    expect(existsSync(join(projectDir, 'build', 'native', 'windows-x64', '最小控制台.exe'))).toBe(true);
  } finally {
    try {
      await app?.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});
