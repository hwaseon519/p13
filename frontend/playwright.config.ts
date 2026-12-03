// 실행: 백엔드(테스트 DB)와 프런트엔드를 띄운 뒤 E2E_BASE_URL 을 지정한다. 설치: npm i -D @playwright/test && npx playwright install chromium
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:9599', locale: 'ko-KR', contextOptions: { reducedMotion: 'reduce' } },
  webServer: undefined,
  projects: [
    // 1차 데스크톱 기본
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // 2차 R2-10 (FR-305): 대표 스마트폰 2종 + 최소 너비 360px. 브라우저는 Chromium 하나로 통일한다.
    { name: 'iphone-13', use: { ...devices['iPhone 13'], browserName: 'chromium', defaultBrowserType: 'chromium' } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-360', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } },
  ],
});
