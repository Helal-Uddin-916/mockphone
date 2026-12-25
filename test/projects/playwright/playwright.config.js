// Playwright starts the shop with MockPhone by itself.
import { defineConfig } from '@playwright/test';

const { PORT, MOCKPHONE_BROWSER } = process.env;
export default defineConfig({
  workers: 1,
  timeout: 20_000,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, ...(MOCKPHONE_BROWSER ? { launchOptions: { executablePath: MOCKPHONE_BROWSER } } : { channel: 'chrome' }) },
  webServer: { command: 'npx mockphone node server.js', url: `http://localhost:${PORT}` },
});
