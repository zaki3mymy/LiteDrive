import { defineConfig, devices } from '@playwright/test'

const PORT = 8082
const BASE_URL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    locale: 'ja-JP',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'ja-JP' } }],
  webServer: {
    // 開発サーバーを使わないのは、依存更新による不具合が本番ビルドだけで起きる場合も検出するため
    command: `vite build --config e2e/vite.config.js && vite preview --config e2e/vite.config.js --port ${PORT} --strictPort`,
    url: BASE_URL,
    timeout: 120_000
  }
})
