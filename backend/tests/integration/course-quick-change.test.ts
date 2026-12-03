import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { pool, exec, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb, futureDate } from '../helpers.js';
import { createCourse } from '../helpers-b.js';

/** 2차 US5 장소 하나 빠르게 바꾸기 (R2-4 · FR-241~244, R2-8 · FR-283 / RG-15) */
const API = '/api/v1';
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});
afterEach(() => vi.useRealTimers());

describe('2차 US5', () => {
  it('대안 항목에 이동시간 차이, indoorOnly는 실외 제외', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const spot = c.spots[1] ?? c.spots[0];
    const all = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`)).body.items;
    expect(all.length).toBeGreaterThan(0);
    for (const it of all) expect(Number.isInteger(it.travelDiffMinutes)).toBe(true);
    const indoor = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`).query({ indoorOnly: 'true' })).body.items;
    expect(indoor.every((p: any) => p.indoorOutdoor !== 'outdoor')).toBe(true);
    expect(all.some((p: any) => p.indoorOutdoor === 'outdoor')).toBe(true);
  });

  it('상세의 changeable: 확인 코스는 가능, 완료 코스는 사유와 함께 불가', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    expect(c.spots.every((s: any) => s.changeable === true && s.changeBlockedReason === null)).toBe(true);
    await u.agent.post(`${API}/courses/${c.courseCode}/confirm`);
    const done = (await u.agent.post(`${API}/courses/${c.courseCode}/complete`)).body;
    expect(done.spots.every((s: any) => s.changeable === false)).toBe(true);
    expect(done.spots[0].changeBlockedReason).toContain('이용이 끝난');
  });

  it('방문일 당일 이미 지난 구간은 불가, 시작 전 구간은 가능 (1차 guard와 같은 판정)', async () => {
    // 같은 날 낮 12:00(KST)으로 시계를 고정한 뒤 로그인한다 (1차 course-modify 테스트와 같은 방식, JWT 만료 보호)
    const today = futureDate(0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T12:00:00+09:00`));
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { visitDate: today, timeFrom: '09:00', timeTo: '21:00' });
    const passed = c.spots.filter((s: any) => s.startTime <= '12:00');
    const future = c.spots.filter((s: any) => s.startTime > '12:00');
    expect(passed.length).toBeGreaterThan(0);
    expect(future.length).toBeGreaterThan(0);
    for (const s of passed) expect(s).toMatchObject({ changeable: false, changeBlockedReason: '이미 지난 구간이에요' });
    for (const s of future) expect(s.changeable).toBe(true);
  });

  it('바꾼 뒤 다른 spot은 그대로이고 이전 버전이 이력에 남는다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const target = c.spots[0];
    const alt = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${target.spotId}/alternatives`)).body.items[0];
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${target.spotId}/change`).send({ placeId: alt.placeId, acceptOverBudget: true });
    expect(r.status).toBe(200);
    const others = (x: any) => x.spots.slice(1).map((s: any) => s.place?.placeId ?? null);
    expect(others(r.body)).toEqual(others(c));
    const v = (await u.agent.get(`${API}/courses/${c.courseCode}/versions`)).body.map((x: any) => x.versionNo);
    expect(v).toEqual([2, 1]);
  });
});
