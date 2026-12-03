import { defineConfig } from 'vitest/config';
import { testEnv } from './tests/env.js';

// 통합 테스트는 docker-compose.test.yml의 MariaDB(3307, harucourse_test)에서만 실행한다 (CLAUDE.md).
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
    env: testEnv,
  },
});
