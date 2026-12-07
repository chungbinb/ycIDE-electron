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
