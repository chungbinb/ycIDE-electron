const { execFile } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { promisify } = require('node:util');
const { test, expect, _electron: electron } = require('@playwright/test');
const electronExecutable = require('electron');

const root = resolve(__dirname, '..', '..');

function makeProject(directory, name) {
  mkdirSync(directory);
  const projectFile = join(directory, `${name}.epp`);
  writeFileSync(projectFile, [
    `ProjectName=${name}`, 'OutputType=WindowsConsole', 'Platform=windows',
    'File=EYC|程序.eyc|1',
  ].join('\n'));
  writeFileSync(join(directory, '程序.eyc'), '.版本 2\n.程序集 程序集1\n.子程序 _启动子程序\n');
  return projectFile;
}

test('启动默认列出最近项目，点击打开后可切换到自动恢复', async () => {
  test.setTimeout(60000);
  const scratch = mkdtempSync(join(tmpdir(), 'ycide-startup-'));
  const profile = '--user-data-dir=' + join(scratch, 'profile');
  let app;
  async function launch(...paths) {
    await app?.close();
    app = await electron.launch({ args: [root, profile, ...paths], cwd: root, env: { ...process.env, CI: '1' } });
    const win = await app.firstWindow();
    await win.locator('.titlebar').waitFor();
    return win;
  }
  try {
    const project = makeProject(join(scratch, '工程'), '示例项目');
    const first = await launch(project);
    await expect(first.locator('.editor-tab-label').first()).toContainText('程序');
    const home = await launch();
    const recent = home.locator('.skin-welcome .recent-open').filter({ hasText: '示例项目' });
    await expect(recent).toHaveAttribute('title', project);
    await expect(home.locator('.editor-tab-label')).toHaveCount(0);
    await recent.click();
    await expect(home.locator('.editor-tab-label').first()).toContainText('程序');
    const dialog = app.waitForEvent('window');
    await home.getByRole('menuitem', { name: '工具(T)', exact: true }).click();
    await home.getByRole('menuitem', { name: '系统设置(S)', exact: true }).click();
    const settings = await dialog;
    const mode = settings.getByLabel('启动 IDE 时');
    await expect(mode).toHaveValue('recent');
    await mode.selectOption('restore');
    await settings.locator('.settings-btn-primary').click();
    await expect.poll(() => home.evaluate(async () => (await window.api.settings.get()).restoreLastProject)).toBe(true);
    const restored = await launch();
    await expect(restored.locator('.editor-tab-label').first()).toContainText('程序');
    const other = makeProject(join(scratch, '其他'), '指定项目');
    const explicit = await launch(other);
    await expect.poll(() => explicit.evaluate(() => localStorage.getItem('ycide.lastProject.epp.v1'))).toBe(other);
  } finally {
    await app?.close();
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('启动参数、运行中的第二次启动和系统文件拖放共用打开入口', async () => {
  test.skip(process.platform !== 'win32');
  const scratch = mkdtempSync(join(tmpdir(), 'ycide-external-open-'));
  const profile = `--user-data-dir=${join(scratch, 'profile')}`;
  let app;
  try {
    const startupProject = makeProject(join(scratch, '启动项目'), '启动项目');
    const droppedProject = makeProject(join(scratch, '拖入 项目'), '拖入项目');
    const source = join(scratch, '双击 源码.EYC');
    writeFileSync(source, '.版本 2\n.程序集 单独源码\n');

    app = await electron.launch({
      args: [root, profile, startupProject],
      cwd: root,
      env: { ...process.env, CI: '1' },
    });
    const win = await app.firstWindow();
    const currentProject = () => win.evaluate(() => localStorage.getItem('ycide.lastProject.epp.v1'));
    await expect.poll(currentProject).toBe(startupProject);

    await promisify(execFile)(electronExecutable, [root, profile, source], {
      cwd: root,
      windowsHide: true,
      timeout: 10000,
    });
    await expect(win.locator('.editor-tab-label').getByText('单独源码', { exact: true })).toBeVisible();

    const devtools = await win.context().newCDPSession(win);
    const drag = { x: 400, y: 250, data: { items: [], files: [droppedProject], dragOperationsMask: 1 } };
    try {
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await devtools.send('Input.dispatchDragEvent', { type, ...drag });
      }
    } finally {
      await devtools.detach();
    }
    await expect.poll(currentProject).toBe(droppedProject);
  } finally {
    try {
      await app?.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});
