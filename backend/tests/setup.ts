import { beforeAll, afterAll } from 'vitest';
import { resetDb } from './helpers.js';
import { pool } from '../src/db/pool.js';
import { resetAdapters } from '../src/adapters/index.js';

if (!/^harucourse_test/.test(process.env.DB_NAME ?? '')) throw new Error('팀 DB 보호: harucourse_test가 아니면 테스트를 중단합니다');

beforeAll(async () => {
  await resetDb();
  resetAdapters();
});
afterAll(async () => {
  await pool.end();
});
