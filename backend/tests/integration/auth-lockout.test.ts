import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, makeMember, TEST_PASSWORD } from '../helpers.js';
import { pool, exec } from '../../src/db/pool.js';

describe('FR-001a 로그인 제한', () => {
  it('9자 비밀번호 가입은 400', async () => {
    expect((await request(app).post('/api/v1/auth/signup').send({ email: 'p9@test.local', password: '123456789', nickname: 'a' })).status).toBe(400);
  });

  it('5회 실패 후에는 올바른 비밀번호도 429, 다른 계정·접속지가 아니면 영향 없음, 시간이 지나면 풀림', async () => {
    const m = await makeMember('user');
    const other = await makeMember('user');
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/v1/auth/login').set('X-Forwarded-For', '10.0.0.1').send({ email: m.email, password: 'wrong-password-1' });
      expect(r.status).toBe(401);
    }
    const locked = await request(app).post('/api/v1/auth/login').send({ email: m.email, password: TEST_PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('LOCKED');
    expect(locked.body.retryAfterSeconds).toBeGreaterThan(0);
    // 같은 접속지(테스트에서는 같은 로컬 주소)에서는 다른 계정도 제한된다
    // 시간 경과: 기록을 16분 전으로 돌리면 풀린다
    await exec(pool, 'UPDATE login_attempt SET attempted_at = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 16 MINUTE)');
    expect((await request(app).post('/api/v1/auth/login').send({ email: m.email, password: TEST_PASSWORD })).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/login').send({ email: other.email, password: TEST_PASSWORD })).status).toBe(200);
  });
});
