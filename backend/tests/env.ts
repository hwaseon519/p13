/** 테스트 전용 환경 변수. 팀 DB가 아닌 docker-compose.test.yml의 MariaDB만 가리킨다. */
export const testEnv: Record<string, string> = {
  NODE_ENV: 'test',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3307',
  DB_USER: 'harucourse',
  DB_PASSWORD: process.env.TEST_DB_PASSWORD ?? 'test-only',
  DB_NAME: process.env.TEST_DB_NAME ?? 'harucourse_test',
  JWT_SECRET: 'test-only-jwt-secret-0123456789',
  ALLOWED_ORIGINS: 'http://localhost:9513',
  COOKIE_SECURE: 'false', // .env(운영)의 값이 새어 들어와 HTTP 테스트에서 쿠키가 막히지 않도록
  SCHEDULER_ENABLED: 'false',
  SIMULATOR_CONTROL: 'true',
  AI_PROVIDER: 'rule',
};
