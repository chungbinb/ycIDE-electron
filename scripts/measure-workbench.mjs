// 先 npm run build，再 node scripts/measure-workbench.mjs <本次报告目录名>。
// 每次启动使用独立临时工程及用户配置，不复用开发者的会话。
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir, cpus, release } from 'node:os'
import { strict as assert } from 'node:assert'
import { rm } from 'node:fs/promises'

import { isolatedEnv } from './distribution/desktop.mjs'

// 可选第三个参数为本机验收包的 ycIDE.exe。旧版与候选版均从各自的解压目录启动。
const executablePath = process.argv[3] ? resolve(process.argv[3]) : undefined
const name = process.argv[2] || 'workbench-' + Date.now()
assert.match(name, /^[A-Za-z0-9_-]+$/)
const output = resolve('.local-build-cache', name)
mkdirSync(output, { recursive: true })
const report = { os: process.platform + ' ' + release(), cpu: cpus()[0].model, samples: [], interactions: [] }
const record = () => writeFileSync(join(output, 'workbench.json'), JSON.stringify(report, null, 2))
function stats(samples) {
  const list = [...samples].sort((a, b) => a - b)
  const percentile = (p) => Math.round(list[Math.ceil(list.length * p) - 1] * 10) / 10
  return { median: percentile(0.5), p95: percentile(0.95), worst: percentile(1) }
}

function fixture(dir, count) {
  const project = join(dir, '工作台.epp')
  const files = Array.from({ length: count }, (_, index) => '程序集' + (index + 1) + '.eyc')
  for (const [i, file] of files.entries()) {
    writeFileSync(
      join(dir, file),
      [
        '.版本 2',
        '.程序集 程序集' + (i + 1),
        '.子程序 子程序' + (i + 1),
        ...Array.from({ length: 32 }, (_, n) => '调试输出 (' + n + ')'),
      ].join('\n')
    )
  }
  writeFileSync(
    project,
    [
      'ProjectName=工作台',
      'OutputType=WindowsConsole',
      'Platform=x64',
      ...files.map((file, i) => 'File=EYC|' + file + '|' + (i === 0 ? 1 : 0)),
    ].join('\n')
  )
  writeFileSync(
    join(dir, '.ycide-session.json'),
    JSON.stringify({ openTabs: files.map((f) => join(dir, f)) })
  )
  return project
}

async function run(project, callback) {
  const dir = mkdtempSync(join(tmpdir(), 'ycide-工作台-'))
  let app
  try {
    const epp = project(dir)
    const args = executablePath
      ? [
          '--ycide-verify-distribution',
          '--user-data-dir=' + join(dir, 'profile'),
          '--disable-background-networking',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
        ]
      : [process.cwd(), '--user-data-dir=' + join(dir, 'profile')]
    const launch = executablePath
      ? { executablePath, cwd: dirname(executablePath), env: isolatedEnv(dir) }
      : { env: { ...process.env, CI: '1' } }
    if (epp) args.push(epp)
    const start = performance.now()
    app = await electron.launch({ args, ...launch })
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(15000)
    await callback(app, page, start)
    assert.deepEqual(errors, [])
  } finally {
    if (app) {
      const closed = app.waitForEvent('close', { timeout: 10000 })
      await app
        .evaluate(({ app }) => {
          setTimeout(() => app.exit(0), 0)
        })
        .catch(() => {})
      await closed
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
  }
}

const frame = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  )
const memory = (app) =>
  app.evaluate(({ app, BrowserWindow }) => ({
    windows: BrowserWindow.getAllWindows().length,
    rendererMB: Math.round(
      app
        .getAppMetrics()
        .filter((p) => p.type === 'Tab')
        .reduce((sum, p) => sum + p.memory.workingSetSize, 0) / 1024
    ),
  }))
async function sample(action, page) {
  const times = []
  for (let i = 0; i < 20; i++) {
    const start = performance.now()
    await action(i)
    await frame(page)
    times.push(performance.now() - start)
  }
  return stats(times)
}
const screenshot = (page, id) => page.screenshot({ path: join(output, id + '.png'), animations: 'disabled' })
async function measure(app, page, count) {
  await page.evaluate(() => document.fonts.ready)
  const before = await memory(app)
  const visible = await page.locator('.eyc-table-editor:visible').count()
  assert.equal(visible, 1)
  const result = {
    count,
    visible,
    before,
    view: await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
  }
  const line = page.locator('.eyc-code-line:visible').first()
  await line.click()
  const input = line.locator('.eyc-inline-input')
  await input.waitFor()
  await input.focus()
  await input.selectText()
  await page.keyboard.insertText('局部值 ＝ ')
  const value = await input.inputValue()
  assert.ok(value.includes('局部值'))
  result.typing = await sample(() => page.keyboard.insertText('1'), page)
  assert.equal(await input.inputValue(), value + '1'.repeat(20))
  await input.press('Escape')
  if (count > 1) {
    result.tabs = await sample(
      (i) =>
        page
          .locator('.editor-tab')
          .nth((i + 1) % count)
          .evaluate((el) => el.click()),
      page
    )
    assert.equal(await page.locator('.editor-tab.active').count(), 1)
  }
  const bar = page.getByRole('separator', { name: '调整侧栏宽度' })
  const box = await bar.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 20)
  await page.mouse.down()
  result.resize = await sample((i) => page.mouse.move(box.x + 4 * (i % 10), box.y + 20), page)
  await page.mouse.up()
  await page.waitForTimeout(500)
  result.after = await memory(app)
  assert.equal(result.after.windows, 1)
  report.interactions.push(result)
  console.log('操作毫秒', result)
}
for (let round = 0; round < 5; round++)
  for (const count of [1, 5, 20]) {
    await run(
      (dir) => fixture(dir, count),
      async (app, page, start) => {
        await page.waitForFunction(
          (n) =>
            document.querySelectorAll('.editor-tab').length === n && document.querySelector('.eyc-code-line'),
          count
        )
        await frame(page)
        const ms = Math.round(performance.now() - start)
        console.log('新进程启动', round + 1, count, ms)
        report.samples.push({ round, count, ms })
        if (round === 4) {
          if (count === 5) await screenshot(page, 'editor')
          await measure(app, page, count)
        }
        record()
      }
    )
  }
report.startup = [1, 5, 20].map((count) => ({
  count,
  ...stats(report.samples.filter((s) => s.count === count).map((s) => s.ms)),
}))
record()
// 发行包的真实工程、编译调试单独验证，此处只计时。
if (!executablePath) {
  await run(
    () => null,
    async (_, page) => {
      await page.locator('.editor-empty').waitFor()
      await screenshot(page, 'empty')
    }
  )
  await run(
    (dir) => {
      const project = join(dir, '窗口.epp')
      writeFileSync(
        project,
        'ProjectName=窗口\nOutputType=WindowsApp\nPlatform=x64\nUiProvider=ycide.krnln.win32\nFile=EFW|主窗.efw|1'
      )
      writeFileSync(
        join(dir, '主窗.efw'),
        JSON.stringify({ name: '主窗', controls: [], width: 400, height: 300 })
      )
      return project
    },
    async (_, page) => {
      await page.locator('.vd-form-canvas').waitFor()
      await screenshot(page, 'designer')
    }
  )
  await run(
    (dir) => {
      const project = join(dir, '调试.epp')
      writeFileSync(
        project,
        'ProjectName=调试\nCompiler=ycide.native\nOutputType=WindowsConsole\nPlatform=x64\nFile=EYC|启动.eyc|1\n'
      )
      writeFileSync(
        join(dir, '启动.eyc'),
        '.版本 2\n.程序集 启动\n.子程序 _启动子程序, 整数型\n.局部变量 数, 整数型\n.判断循环首 (数 < 1000000000)\n数 ＝ 数 ＋ 1\n.判断循环尾 ()\n返回 (0)'
      )
      return project
    },
    async (_, page) => {
      await page.locator('.toolbar-btn-run').click()
      try {
        await page.getByRole('button', { name: '暂停', exact: true }).click()
        await page
          .locator('#output-panel-debug')
          .getByText(/_启动子程序/)
          .first()
          .waitFor()
        await screenshot(page, 'debug')
      } finally {
        if (await page.locator('.toolbar-btn-stop').isEnabled())
          await page.locator('.toolbar-btn-stop').click()
      }
    }
  )
  console.log('启动毫秒', report.startup, output)
}
// 默认界面的基线采样结束后，使用新的用户目录单独测 MDI。旧版本没有窗口菜单时跳过。
report.mdi = []
for (const count of [1, 5, 20]) {
  await run(
    (dir) => fixture(dir, count),
    async (app, page) => {
      await page.waitForFunction(
        (n) =>
          document.querySelectorAll('.editor-tab').length === n && document.querySelector('.eyc-code-line'),
        count
      )
      await page.evaluate(() => document.fonts.ready)
      if (!(await page.getByRole('menuitem', { name: '窗口(W)' }).count())) return
      const command = (id) =>
        app.evaluate(({ BrowserWindow }, command) => {
          BrowserWindow.getAllWindows()[0].webContents.send('menu:action', { command, args: [] })
        }, id)
      const before = await memory(app)
      const started = performance.now()
      await command('window:columns')
      await page.waitForFunction(
        (n) => document.querySelectorAll('.mdi-frame .eyc-table-editor').length === n,
        count
      )
      await frame(page)
      const opened = Math.round(performance.now() - started)
      const onScreen = await page.evaluate(() => {
        const viewport = document.querySelector('.document-viewport').getBoundingClientRect()
        const rects = Array.from(document.querySelectorAll('.mdi-frame'), (el) => el.getBoundingClientRect())
        return {
          mounted: rects.length,
          intersecting: rects.filter(
            (r) =>
              r.left < viewport.right &&
              r.right > viewport.left &&
              r.top < viewport.bottom &&
              r.bottom > viewport.top
          ).length,
          fullyVisible: rects.filter(
            (r) =>
              r.left >= viewport.left &&
              r.right <= viewport.right &&
              r.top >= viewport.top &&
              r.bottom <= viewport.bottom
          ).length,
        }
      })
      assert.equal(onScreen.mounted, count)
      assert.ok(onScreen.intersecting > 0)
      const result = { count, ...onScreen, opened, before }
      if (count > 1) {
        result.switch = await sample(
          (i) =>
            page
              .locator('.editor-tab')
              .nth((i + 1) % count)
              .evaluate((el) => el.click()),
          page
        )
        assert.equal(await page.locator('.mdi-frame.is-active').count(), 1)
        assert.equal(
          await page.locator('.mdi-frame.is-active').getAttribute('data-id'),
          await page.locator('.mdi-frame').first().getAttribute('data-id')
        )
      }
      await command('window:cascade')
      await page.waitForFunction(() => document.querySelector('.mdi-frame.is-active')?.offsetLeft === 6)
      await frame(page)
      const caption = page.locator('.mdi-frame.is-active .mdi-caption')
      const box = await caption.boundingBox()
      await page.mouse.move(box.x + 30, box.y + 12)
      await page.mouse.down()
      result.move = await sample((i) => page.mouse.move(box.x + 30 + 3 * (i + 1), box.y + 12 + i), page)
      await page.mouse.up()
      await frame(page)
      assert.ok((await caption.boundingBox()).x > box.x + 40)
      await page.waitForTimeout(500)
      result.after = await memory(app)
      assert.equal(result.after.windows, 1)
      report.mdi.push(result)
      console.log('MDI 毫秒', result)
      record()
    }
  )
}
