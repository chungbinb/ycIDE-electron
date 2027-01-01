/**
 * 成员属性点击提示的端到端验证（真启动 IDE）。
 *
 * 场景：工程 .eyc 里写 `_启动窗口.底图 ＝ #图1`，打开后点击赋值左值 `_启动窗口.底图`
 * → 提示面板（输出面板「提示」标签）按易语言样式显示成员属性详情：
 *   成员属性“底图”所在数据类型为“窗口”，英文名称为“backImage”，类型为“图片”。
 *   本属性指定显示在窗口背景上的图片。
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { test, expect, _electron: electron } = require('@playwright/test');

const appRoot = path.resolve(__dirname, '..', '..');
let projDir = '';

test.beforeAll(async () => {
  projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ycide-member-hint-'));
  fs.writeFileSync(path.join(projDir, 'windows窗口程序.epp'), 'ProjectName=memberhint\nOutputType=WindowsApp\nPlatform=x64\nFile=EFW|_启动窗口.efw|0\nFile=EYC|_启动窗口.eyc|0\n', 'utf-8');
  fs.writeFileSync(path.join(projDir, '_启动窗口.efw'), JSON.stringify({ name: '_启动窗口', formWidth: 320, formHeight: 240, formTitle: 'hint', properties: {}, controls: [] }), 'utf-8');
  fs.writeFileSync(path.join(projDir, '_启动窗口.eyc'), ['.版本 2', '', '.子程序 __启动窗口_创建完毕', '    _启动窗口.底图 ＝ #图1', '    _启动窗口.底图方式 ＝ 3', ''].join('\n'), 'utf-8');
});

test.afterAll(async () => {
  try { await fs.promises.rm(projDir, { recursive: true, force: true }); } catch { /* 占用中 */ }
});

test('点击赋值左值成员属性 → 提示面板显示成员属性详情', async () => {
  const app = await electron.launch({ args: [appRoot, '--user-data-dir=' + path.join(projDir, 'profile')], cwd: appRoot, env: { ...process.env, CI: '1' } });
  try {
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.locator('.titlebar').waitFor();

    await app.evaluate(async ({ dialog, BrowserWindow }, p) => {
      BrowserWindow.getAllWindows()[0].focus();
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    }, path.join(projDir, 'windows窗口程序.epp'));
    await win.getByRole('menuitem', { name: '文件(F)', exact: true }).click();
    await win.getByRole('menuitem', { name: /打开项目/ }).first().click();
    await win.locator('.vd-form-canvas').first().waitFor({ timeout: 12000 });

    // 打开 _启动窗口.eyc：切到侧栏「项目」页 → 双击「程序集」下的代码文件节点。
    // .eyc 节点带事件子节点渲染为 tree-branch（.efw 是 tree-leaf），branch 含 "_启动窗口" 文本的只有它；
    // tree-item 的 textContent 被 SVG 内嵌样式污染，精确文本匹配不可用。单击分支只展开，双击才打开文件。
    await win.getByTitle('项目管理器', { exact: true }).first().click();
    const codeItem = win.locator('.tree-item.tree-branch', { hasText: '_启动窗口' }).first();
    await expect(codeItem).toBeVisible({ timeout: 8000 });
    await codeItem.dblclick();

    // 表格编辑器出现，赋值左值 token（变量色 Variablescolor）可见
    const assignToken = win.locator('.eyc-code-line .Variablescolor', { hasText: /底图$/ }).first();
    await expect(assignToken).toBeVisible({ timeout: 8000 });
    const detail = win.locator('.cmd-detail');
    const modeToken = win.locator('.eyc-code-line .Variablescolor', { hasText: '底图方式' }).first();
    await assignToken.click();
    await expect(detail).toContainText('成员属性“底图”');
    await modeToken.click();
    await expect(detail).toContainText('成员属性“底图方式”');

    // 让查询在鼠标按下期间返回，确保松开后紧随的 click 不会清空刚出现的提示。
    await assignToken.hover();
    await win.mouse.down();
    try {
      await expect(detail).toContainText('成员属性“底图”');
    } finally {
      await win.mouse.up();
    }
    await win.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(detail).toBeVisible({ timeout: 2000 });
    await expect(detail).toContainText('成员属性“底图”');
    await expect(detail).toContainText('所在数据类型为“窗口”');
    await expect(detail).toContainText('类型为“图片”');

    // 再点「底图方式」（选择整数型）→ 详情追加 pickOptions 选项列表。
    await expect(modeToken).toBeVisible({ timeout: 8000 });
    await modeToken.click();
    await expect(detail).toContainText('成员属性“底图方式”', { timeout: 8000 });
    await expect(detail).toContainText('0.图片居左上');
    await expect(detail).toContainText('3.缩放图片');

    // 连续切换两个成员，后一次点击应覆盖前一次请求的提示，不能被释放鼠标时的 click 清空。
    for (let i = 0; i < 3; i++) {
      await assignToken.click();
      await expect(detail).toContainText('成员属性“底图”', { timeout: 2500 });
      await modeToken.click();
      await expect(detail).toContainText('成员属性“底图方式”', { timeout: 2500 });
    }

    // 取当前工程的真实窗口定义，控制最后两次提示的返回顺序，模拟慢查询。
    const unit = await win.evaluate(async dir => (await window.api.library.getWindowUnits('windows', dir))
      .find(item => item.name === '窗口'), projDir);
    expect(unit).toBeTruthy();
    await app.evaluate(({ ipcMain }, data) => {
      const requests = [];
      let hold = true;
      ipcMain.once('test:secondHint', () => { hold = false; });
      ipcMain.removeHandler('library:getWindowUnits');
      ipcMain.handle('library:getWindowUnits', (_, _target, dir) => {
        requests.push(dir);
        if (hold) {
          return new Promise(resolve => ipcMain.once('test:releaseHint', () => resolve([data])));
        }
        return [{ ...data, properties: data.properties.map(p => ({ ...p, description: '第二次查询' })) }];
      });
      global.hintRequests = requests;
    }, unit);
    await assignToken.click();
    await expect.poll(() => app.evaluate(() => global.hintRequests.length)).toBeGreaterThan(0);
    await app.evaluate(({ ipcMain }) => ipcMain.emit('test:secondHint'));
    await modeToken.click();
    await expect(detail).toContainText('第二次查询');
    await app.evaluate(({ ipcMain }) => ipcMain.emit('test:releaseHint'));
    await win.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(detail).toContainText('成员属性“底图方式”', { timeout: 1000 });
    const directories = await app.evaluate(() => global.hintRequests);
    expect(new Set(directories.map(dir => dir && path.resolve(dir)))).toEqual(new Set([projDir]));
  } catch (error) {
    const win = await app.firstWindow();
    await win.screenshot({path:test.info().outputPath('failure.png')}).catch(() => {});
    throw error;
  } finally {
    // 只清理本用例的临时工程窗口，避免退出确认阻塞测试进程。
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
    await app.close();
  }
});
