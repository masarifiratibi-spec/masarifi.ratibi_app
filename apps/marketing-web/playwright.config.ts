import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4371';

export default defineConfig({
  testDir: './tests',
  workers: 2,
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4371',
    url: baseURL,
  },
  use: { baseURL, reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
});
