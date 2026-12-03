// 설정만 둔다. 실행은 별도 환경(테스트 DB 백엔드 기동 후)에서 한다. 설치: npm i -D @playwright/test @axe-core/playwright
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:9599', locale: 'ko-KR' },
  webServer: undefined,
});
