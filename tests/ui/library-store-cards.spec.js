const { launchIsolatedApp } = require('./helpers/launch-app')
const { test, expect } = require('@playwright/test')
const { createLibraryStoreFixtures, createLibraryInfoFixture } = require('./helpers/library-store-fixtures')

async function openLibraryPanel(window) {
  const button = window.getByRole('button', { name: '支持库管理', exact: true })
  await expect(button.locator('svg')).toBeVisible()
  await button.click()
  await expect(window.getByText('支持库管理')).toBeVisible()
}

test.describe('library store cards', () => {
  test('shows platform tags for windows-only and all-platform cards', async () => {
    const { app: electronApp } = await launchIsolatedApp()

    try {
      const fixtures = createLibraryStoreFixtures()
      const details = createLibraryInfoFixture()
      // 先等主窗口出现（主进程此时已注册完 IPC 处理函数），再替换为测试桩；
      // 抢在注册前替换会让主进程注册时报「重复注册」而中断启动
      const window = await electronApp.firstWindow()
      await electronApp.evaluate(async ({ ipcMain }, { cards, infoMap }) => {
        let currentCards = cards
        ipcMain.removeHandler('library:getStoreCards')
        ipcMain.handle('library:getStoreCards', async () => currentCards)
        ipcMain.removeHandler('library:getInfo')
        ipcMain.handle('library:getInfo', async (_event, id) => infoMap[id] ?? null)
        ipcMain.removeHandler('library:applySelection')
        ipcMain.handle('library:applySelection', async (_event, selectedNames) => {
          currentCards = currentCards.map(card => ({ ...card, isLoaded: selectedNames.includes(card.id) }))
          return { loadedCount: selectedNames.length, unloadedCount: 0, failed: [] }
        })
      }, { cards: [{ ...fixtures.windowsOnly, isInstalled: true }, fixtures.allPlatform], infoMap: details })

      await window.waitForLoadState('domcontentloaded')

      await openLibraryPanel(window)

      const windowsOnlyCard = window.locator('.lib-card', {
        has: window.locator('.lib-card-subtitle', { hasText: 'windows-only' }),
      })
      await expect(windowsOnlyCard).toBeVisible()
      await expect(windowsOnlyCard.locator('.lib-platform-tag')).toHaveCount(1)
      await expect(windowsOnlyCard.locator('.lib-platform-tag', { hasText: 'Windows' })).toBeVisible()

      const allPlatformCard = window.locator('.lib-card', {
        has: window.locator('.lib-card-subtitle', { hasText: 'all-platform' }),
      })
      await expect(allPlatformCard).toBeVisible()
      await expect(allPlatformCard.locator('.lib-platform-tag', { hasText: 'Windows' })).toBeVisible()
      await expect(allPlatformCard.locator('.lib-platform-tag', { hasText: 'macOS' })).toBeVisible()
      await expect(allPlatformCard.locator('.lib-platform-tag', { hasText: 'Linux' })).toBeVisible()
      await windowsOnlyCard.getByRole('checkbox').check()
      await expect(window.locator('.editor-tab')).toHaveCount(0)
      await windowsOnlyCard.getByRole('button').click()
      const detail = window.getByRole('region', { name: '支持库详情' })
      await expect(detail).toContainText('library store fixture')
      await expect(detail).toContainText('Windows Only Library')
      await allPlatformCard.getByRole('button').click()
      await expect(detail).toContainText('All Platform Library')
      await expect(window.locator('.editor-tab')).toHaveCount(1)
      await expect(windowsOnlyCard.getByRole('checkbox')).toBeChecked()
      const search = window.getByRole('searchbox', { name: '搜索支持库' })
      await search.fill('windows-only')
      await expect(allPlatformCard).not.toBeVisible()
      await search.press('Escape')
      await expect(allPlatformCard).toBeVisible()
      await window.locator('.editor-tab-close').click()
      await expect(detail).not.toBeVisible()
      await expect(windowsOnlyCard).toBeVisible()
    } finally {
      await electronApp.close()
    }
  })
})
