import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { toMin } from '../../src/lib/time.js';

/** 2차 US2 시각표·비용 (R2-3, R2-5 · FR-231~233, FR-251, FR-256) */
const API = '/api/v1';
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});

describe('2차 US2 방문 시각과 비용', () => {
  it('새 코스: 모든 spot에 시각, 규칙 성립, 다시 조회해도 같은 값, DB에 저장', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    expect(c.timesEstimated).toBe(false);
    let prevEnd = toMin(c.request.timeFrom)!;
    for (const [i, s] of c.spots.entries()) {
      expect(s.arriveTime).toMatch(/^\d{2}:\d{2}$/);
      const a = toMin(s.arriveTime)!;
      const st = toMin(s.startTime)!;
      const e = toMin(s.endTime)!;
      expect(st - a).toBe(s.waitMinutes);
      expect(e - st).toBe(s.stayMinutes);
      const travel = i > 0 ? c.legs[i - 1].travelMinutes : 0;
      expect(a).toBe(prevEnd + travel);
      prevEnd = e;
    }
    expect(prevEnd).toBeLessThanOrEqual(toMin(c.request.timeTo)!);
    const again = (await u.agent.get(`${API}/courses/${c.courseCode}`)).body;
    expect(again.spots.map((s: any) => s.startTime)).toEqual(c.spots.map((s: any) => s.startTime));
    const rows = await query(pool, 'SELECT start_time FROM course_spot WHERE spot_id IN (?)', [c.spots.map((s: any) => s.spotId)]);
    expect(rows.every((r) => r.start_time != null)).toBe(true);
  });

  it('누적 비용·남은 예산, 1인 금액은 1인당 예산일 때만', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { budgetType: 'per_person', budgetAmount: 100000, partySize: 2 });
    let sum = 0;
    for (const s of c.spots) {
      sum += s.estimatedCost;
      expect(s.cumulativeCost).toBe(sum);
      expect(s.remainingBudget).toBe(c.budget.total - sum);
    }
    expect(c.perPersonCost).toBe(Math.round(c.totalCost / 2));
    expect(c.perPersonRemaining).toBe(Math.round((c.budget.total - c.totalCost) / 2));
    const t = await createCourse(u.agent, 'T01');
    expect(t.perPersonCost).toBeNull();
  });

  it('지도 좌표: 장소 spot마다 순서·이름·좌표', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const placeSpots = c.spots.filter((s: any) => s.spotType === 'place');
    expect(c.mapPoints).toHaveLength(placeSpots.length);
    expect(c.mapPoints[0]).toMatchObject({ spotId: placeSpots[0].spotId, order: placeSpots[0].visitOrder, name: placeSpots[0].place.name });
    expect(c.missingMapPoints).toBe(0);
  });

  it('장소를 바꾸면 새 버전 시각도 저장된다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const spot = c.spots[1] ?? c.spots[0];
    const alt = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`)).body.items[0];
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/change`).send({ placeId: alt.placeId, acceptOverBudget: true });
    expect(r.status).toBe(200);
    expect(r.body.versionNo).toBe(2);
    expect(r.body.timesEstimated).toBe(false);
    const rows = await query(pool, 'SELECT start_time FROM course_spot WHERE spot_id IN (?)', [r.body.spots.map((s: any) => s.spotId)]);
    expect(rows.every((x) => x.start_time != null)).toBe(true);
  });

  it('시각이 비어 있는 1차식 행은 계산값과 timesEstimated=true', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    await exec(pool, 'UPDATE course_spot SET arrive_time = NULL, start_time = NULL, end_time = NULL WHERE spot_id IN (?)', [c.spots.map((s: any) => s.spotId)]);
    const d = (await u.agent.get(`${API}/courses/${c.courseCode}`)).body;
    expect(d.timesEstimated).toBe(true);
    expect(d.spots.map((s: any) => s.startTime)).toEqual(c.spots.map((s: any) => s.startTime));
  });
});
