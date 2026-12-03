import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb, guestAgent, TEST_PASSWORD } from '../helpers.js';
import { createCourse, insertReservation } from '../helpers-b.js';
import { withdrawMember } from '../../src/modules/auth/withdraw.service.js';

/** 2차 US7 코스 저장·삭제 (R2-7 · FR-271~276 / RG-02, RG-04, RG-06, RG-16) */
const API = '/api/v1';
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});

describe('2차 US7', () => {
  it('저장·저장 취소는 멱등, 저장 목록은 저장한 코스만 최근 저장순', async () => {
    const u = await loginAs('user');
    const a = await createCourse(u.agent, 'T01');
    const b = await createCourse(u.agent, 'T01');
    expect(a.saved).toBe(false);
    expect((await u.agent.put(`${API}/courses/${a.courseCode}/save`)).body.saved).toBe(true);
    const first = await one(pool, 'SELECT saved_at FROM member_course_state WHERE course_code = ?', [a.courseCode]);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await u.agent.put(`${API}/courses/${a.courseCode}/save`)).status).toBe(200);
    const again = await one(pool, 'SELECT saved_at FROM member_course_state WHERE course_code = ?', [a.courseCode]);
    expect(String(again!.saved_at)).toBe(String(first!.saved_at));
    await u.agent.put(`${API}/courses/${b.courseCode}/save`);
    const list = (await u.agent.get(`${API}/courses`).query({ saved: 'true' })).body;
    expect(list.map((x: any) => x.courseCode)).toEqual([b.courseCode, a.courseCode]);
    expect(list[0]).toMatchObject({ saved: true, placeCount: expect.any(Number), totalCost: expect.any(Number) });
    expect((await u.agent.get(`${API}/courses/${a.courseCode}`)).body.saved).toBe(true);
    await u.agent.delete(`${API}/courses/${a.courseCode}/save`);
    await u.agent.delete(`${API}/courses/${a.courseCode}/save`);
    expect((await u.agent.get(`${API}/courses`).query({ saved: 'true' })).body.map((x: any) => x.courseCode)).toEqual([b.courseCode]);
  });

  it('삭제: 목록 제외·상세 404, 코스 행과 평가 집계 대상은 유지', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    expect(c.deletable).toBe(true);
    expect((await u.agent.post(`${API}/courses/${c.courseCode}/delete`)).status).toBe(204);
    expect((await u.agent.get(`${API}/courses`)).body.map((x: any) => x.courseCode)).not.toContain(c.courseCode);
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).status).toBe(404);
    expect(await one(pool, 'SELECT course_id FROM course WHERE course_code = ?', [c.courseCode])).toBeTruthy();
  });

  it('이용 중·예약 남은 코스는 409와 해결 방법, 상세에 사유', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    await insertReservation(c.spots[0].spotId, c.spots[0].place.placeId, u.memberId, 'confirmed');
    const d = (await u.agent.get(`${API}/courses/${c.courseCode}`)).body;
    expect(d.deletable).toBe(false);
    expect(d.deleteBlockedReason).toContain('예약');
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/delete`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('RESERVATION_REMAINS');
    expect(r.body.howTo).toBeTruthy();
    const u2 = await createCourse(u.agent, 'T01');
    await u.agent.post(`${API}/courses/${u2.courseCode}/confirm`);
    expect((await u.agent.post(`${API}/courses/${u2.courseCode}/delete`)).body.code).toBe('COURSE_IN_USE');
  });

  it('타인 코스 403, 비회원 401', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const other = await loginAs('user');
    expect((await other.agent.put(`${API}/courses/${c.courseCode}/save`)).status).toBe(403);
    expect((await other.agent.post(`${API}/courses/${c.courseCode}/delete`)).status).toBe(403);
    expect((await guestAgent().put(`${API}/courses/${c.courseCode}/save`)).status).toBe(401);
  });

  it('회원 탈퇴 시 저장·삭제 상태 행도 지운다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    await u.agent.put(`${API}/courses/${c.courseCode}/save`);
    await withdrawMember(u.memberId, TEST_PASSWORD);
    expect(await query(pool, 'SELECT * FROM member_course_state WHERE member_id = ?', [u.memberId])).toHaveLength(0);
  });
});
