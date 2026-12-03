import { testEnv } from './env.js';

/** 테스트 시작 전에 테스트 DB에 마이그레이션을 적용한다. .env(팀 DB)보다 먼저 테스트 값을 지정한다. */
export default async function setup() {
  Object.assign(process.env, testEnv);
  if (!/^harucourse_test/.test(process.env.DB_NAME ?? '')) throw new Error(`테스트는 harucourse_test에서만 실행합니다 (현재 ${process.env.DB_NAME})`);
  const { migrate } = await import('../src/db/migrate.js');
  await migrate(() => undefined);
}
