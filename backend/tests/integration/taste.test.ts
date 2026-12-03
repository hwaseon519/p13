import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, loginAs } from '../helpers.js';
import { grantConsent, weightOf } from '../helpers-a.js';
import { pool, one } from '../../src/db/pool.js';

const answers = { answers: [{ category: 'food', code: 'korean' }, { category: 'activity', code: 'walk' }] };

describe('취향 진단 T047 (FR-013)', () => {
  it('동의한 회원은 저장한다. 다시 진단하면 덮어쓴다', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    expect((await u.agent.post('/api/v1/me/taste-diagnosis').send(answers)).status).toBe(204);
    expect(await weightOf(u.memberId, 'korean')).toBe(1.5);
    expect(await weightOf(u.memberId, 'walk')).toBe(1.5);
    expect((await one(pool, `SELECT pref_category c FROM user_pref_weight WHERE member_id = ? AND pref_code = 'walk'`, [u.memberId]))!.c).toBe('activity');
    await pool.query('UPDATE user_pref_weight SET weight = 0.5 WHERE member_id = ?', [u.memberId]);
    expect((await u.agent.post('/api/v1/me/taste-diagnosis').send(answers)).status).toBe(204);
    expect(await weightOf(u.memberId, 'korean')).toBe(1.5);
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM user_pref_weight WHERE member_id = ?', [u.memberId]))!.n)).toBe(2);
  });

  it('동의가 없는 회원은 저장하지 않고 204', async () => {
    const u = await loginAs('user');
    expect((await u.agent.post('/api/v1/me/taste-diagnosis').send(answers)).status).toBe(204);
    expect(await weightOf(u.memberId, 'korean')).toBeNull();
  });

  it('비회원은 저장하지 않고 204', async () => {
    const before = Number((await one(pool, 'SELECT COUNT(*) n FROM user_pref_weight'))!.n);
    expect((await request(app).post('/api/v1/me/taste-diagnosis').send(answers)).status).toBe(204);
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM user_pref_weight'))!.n)).toBe(before);
  });

  it('알 수 없는 코드와 형식 오류는 400', async () => {
    expect((await request(app).post('/api/v1/me/taste-diagnosis').send({ answers: [{ category: 'food', code: 'walk' }] })).status).toBe(400);
    expect((await request(app).post('/api/v1/me/taste-diagnosis').send({ answers: [{ category: 'x', code: 'korean' }] })).status).toBe(400);
    expect((await request(app).post('/api/v1/me/taste-diagnosis').send({})).status).toBe(400);
  });
});
