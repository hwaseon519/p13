import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { pool, exec } from '../../src/db/pool.js';
import { loginAs, makePlace, makeRegion, makeRichRegion, resetDb, futureDate, guestAgent, validCourseBody } from '../helpers.js';
import { createCourse, createInUseCourse, courseRowOf, insertReservation, reservationRow } from '../helpers-b.js';
import { loadCourseContext } from '../../src/modules/courses/context.js';
import { assertModifiable } from '../../src/modules/courses/modify.guard.js';

const API = '/api/v1';

beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});
afterEach(() => vi.useRealTimers());

describe('US2 코스 수정', () => {
  it('대안 목록은 업종·가격·평점·거리를 담고, 검색과 대안 없음 제안을 지원한다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const spot = c.spots[0];
    const r = await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`);
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThan(0);
    const it0 = r.body.items[0];
    expect(it0).toMatchObject({ placeId: expect.any(Number), category: expect.any(String), avgPrice: expect.any(Number) });
    expect('avgRating' in it0).toBe(true);
    expect(typeof it0.distanceKm).toBe('number');
    expect(r.body.items.map((x: any) => x.placeId)).not.toContain(spot.place.placeId);
    expect(r.body.suggestions).toEqual([]);

    const q = await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`).query({ q: it0.name });
    expect(q.body.items.every((x: any) => x.name.includes(it0.name))).toBe(true);
    const none = await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`).query({ q: '존재하지않는검색어zzz' });
    expect(none.body.items).toEqual([]);
    expect(none.body.suggestions).toEqual(['expand_region', 'change_category']);
  });

  it('소유자가 아니면 404, 비로그인 남의 코스도 404', async () => {
    const u = await loginAs('user');
    const other = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const s = c.spots[0].spotId;
    expect((await other.agent.get(`${API}/courses/${c.courseCode}/spots/${s}/alternatives`)).status).toBe(404);
    expect((await other.agent.post(`${API}/courses/${c.courseCode}/spots/${s}/change-preview`).send({ placeId: 1 })).status).toBe(404);
    expect((await guestAgent().post(`${API}/courses/${c.courseCode}/regenerate`).send(validCourseBody('T01'))).status).toBe(404);
  });

  it('change-preview는 저장 없이 전후 비교를 돌려주고, 예산 초과는 acceptOverBudget 없이 409, 승인하면 새 버전과 이력', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { budgetAmount: 120000 });
    const spot = c.spots.find((s: any) => s.place.category !== 'cafe' && s.estimatedCost > 0) ?? c.spots[0];
    const pricey = await makePlace({ regionCode: 'T01', category: spot.place.category, avgPrice: 400000, name: '초고가식당' });

    const pv = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/change-preview`).send({ placeId: pricey });
    expect(pv.status).toBe(200);
    expect(pv.body.overBudgetBy).toBeGreaterThan(0);
    expect(pv.body.costDiff).toBeGreaterThan(0);
    expect(pv.body.before.spots.find((s: any) => s.spotId === spot.spotId).place.placeId).toBe(spot.place.placeId);
    expect(pv.body.after.spots.map((s: any) => s.place?.placeId)).toContain(pricey);
    expect(pv.body.after.budget.exceeded).toBe(true);
    // 저장되지 않았다
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).body.versionNo).toBe(1);

    const blocked = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/change`).send({ placeId: pricey });
    expect(blocked.status).toBe(409);
    expect(blocked.body.overBudgetAmount).toBe(pv.body.overBudgetBy);
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).body.versionNo).toBe(1);

    const ok = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/change`).send({ placeId: pricey, acceptOverBudget: true });
    expect(ok.status).toBe(200);
    expect(ok.body.versionNo).toBe(2);
    expect(ok.body.status).toBe('active');
    expect(ok.body.changeReason).toContain('초고가식당');
    expect(ok.body.budget.exceeded).toBe(true);
    expect((await courseRowOf(c.courseCode, 1))!.status).toBe('archived');

    const vs = await u.agent.get(`${API}/courses/${c.courseCode}/versions`);
    expect(vs.body.map((v: any) => v.versionNo)).toEqual([2, 1]);
    expect(vs.body[0].changeReason).toContain('초고가식당');
    const list = await u.agent.get(`${API}/courses`);
    expect(list.body.filter((x: any) => x.courseCode === c.courseCode)).toHaveLength(1);
  });

  it('같은 장소·이미 있는 장소는 400', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const [a, b] = c.spots;
    const same = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${a.spotId}/change-preview`).send({ placeId: a.place.placeId });
    expect(same.status).toBe(400);
    const dup = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${a.spotId}/change`).send({ placeId: b.place.placeId });
    expect(dup.status).toBe(400);
  });

  it('조건을 다시 정해 전체를 재생성하면 같은 코드의 새 버전이 된다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const body = { ...validCourseBody('T01', { budgetAmount: 250000, preferences: [{ category: 'food', code: 'western' }] }) };
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send(body);
    expect(r.status).toBe(200);
    expect(r.body.courseCode).toBe(c.courseCode);
    expect(r.body.versionNo).toBe(2);
    expect(r.body.request.budgetAmount).toBe(250000);
    expect((await courseRowOf(c.courseCode, 1))!.status).toBe('archived');
    // 부족 지역은 G0
    await makeRegion('T09', '빈구');
    const g0 = await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send({ ...body, regionCode: 'T09' });
    expect(g0.status).toBe(409);
    expect(g0.body.gate).toBe('G0');
  });

  it('시나리오 6: 예약 장소를 바꾸면 취소 확인을 요구하고, 다른 예약은 새 버전으로 옮겨 유지한다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    expect(c.spots.length).toBeGreaterThanOrEqual(2);
    const [a, b] = c.spots;
    const ra = await insertReservation(a.spotId, a.place.placeId, u.memberId);
    const rb = await insertReservation(b.spotId, b.place.placeId, u.memberId);
    const alt = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${a.spotId}/alternatives`)).body.items[0];

    const pv = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${a.spotId}/change-preview`).send({ placeId: alt.placeId });
    expect(pv.body.reservationConflict).toBe(true);
    expect(pv.body.reservationWarnings.join(' ')).toContain('예약');

    const need = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${a.spotId}/change`).send({ placeId: alt.placeId, acceptOverBudget: true });
    expect(need.status).toBe(409);
    expect(need.body.code).toBe('RESERVATION_CANCEL_REQUIRED');
    expect(need.body.reservations[0].reservationId).toBe(ra);
    expect((await reservationRow(ra))!.status).toBe('confirmed');
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).body.versionNo).toBe(1);

    const ok = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${a.spotId}/change`).send({ placeId: alt.placeId, acceptOverBudget: true, cancelReservation: true });
    expect(ok.status).toBe(200);
    expect((await reservationRow(ra))!.status).toBe('cancelled');
    const moved = await reservationRow(rb);
    expect(moved!.status).toBe('confirmed');
    const newSpotB = ok.body.spots.find((s: any) => s.place.placeId === b.place.placeId);
    expect(moved!.spot_id).toBe(newSpotB.spotId);
    expect(newSpotB.reservationStatus).toBe('reserved');
  });

  it('FR-036: 확정(in_use) 코스도 방문일 전이면 수정하고, 수정 후에도 in_use를 유지한다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    expect(c.status).toBe('in_use');
    const spot = c.spots[0];
    const alt = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/alternatives`)).body.items[0];
    const ch = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${spot.spotId}/change`).send({ placeId: alt.placeId, acceptOverBudget: true });
    expect(ch.status).toBe(200);
    expect(ch.body.status).toBe('in_use');
    const rg = await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send(validCourseBody('T01'));
    expect(rg.status).toBe(200);
    expect(rg.body.status).toBe('in_use');
    expect(rg.body.versionNo).toBe(3);
  });

  it('FR-036: 완료된 코스와 방문일이 지난 코스는 409', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const s = c.spots[0].spotId;
    await exec(pool, `UPDATE course SET status = 'completed' WHERE course_code = ?`, [c.courseCode]);
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${s}/change-preview`).send({ placeId: 1 });
    expect(r.status).toBe(409);
    expect((await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send(validCourseBody('T01'))).status).toBe(409);

    const c2 = await createInUseCourse(u.agent, 'T01');
    await exec(pool, `UPDATE course_request cr JOIN course c ON c.request_id = cr.request_id SET cr.visit_date = '2020-01-01' WHERE c.course_code = ?`, [c2.courseCode]);
    const r2 = await u.agent.get(`${API}/courses/${c2.courseCode}/spots/${c2.spots[0].spotId}/alternatives`);
    expect(r2.status).toBe(409);
    expect(r2.body.code).toBe('VISIT_DATE_PASSED');
  });

  it('FR-036: 방문일 당일 시작 시각이 지난 구간은 SPOT_ALREADY_PASSED, 시작 전 구간은 허용, regenerate는 지난 구간을 유지한다', async () => {
    // 같은 날 낮 12:00(KST)으로 시계를 고정한 뒤 그 시각에 로그인한다 (JWT 만료 보호)
    const today = futureDate(0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T12:00:00+09:00`));
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01', { visitDate: today, timeFrom: '09:00', timeTo: '21:00' });
    const ctx = await loadCourseContext((await courseRowOf(c.courseCode, 1))!.course_id);
    const passed = ctx.spots.filter((_, i) => ctx.plan.spots[i].startMin <= 12 * 60);
    const future = ctx.spots.filter((_, i) => ctx.plan.spots[i].startMin > 12 * 60);
    expect(passed.length).toBeGreaterThan(0);
    expect(future.length).toBeGreaterThan(0);

    const p = await u.agent.get(`${API}/courses/${c.courseCode}/spots/${passed[0].spot_id}/alternatives`);
    expect(p.status).toBe(409);
    expect(p.body.code).toBe('SPOT_ALREADY_PASSED');
    const pc = await u.agent.post(`${API}/courses/${c.courseCode}/spots/${passed[0].spot_id}/change`).send({ placeId: 1 });
    expect(pc.body.code).toBe('SPOT_ALREADY_PASSED');
    const f = await u.agent.get(`${API}/courses/${c.courseCode}/spots/${future[0].spot_id}/alternatives`);
    expect(f.status).toBe(200);
    await expect(assertModifiable({ course_id: ctx.row.course_id, status: 'in_use', visit_date: today }, passed[0].spot_id)).rejects.toMatchObject({ code: 'SPOT_ALREADY_PASSED' });

    const keptPlaces = passed.map((s) => s.place_id);
    const rg = await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send({ ...validCourseBody('T01', { visitDate: today, timeFrom: '09:00', timeTo: '21:00' }) });
    expect(rg.status).toBe(200);
    expect(rg.body.status).toBe('in_use');
    expect(rg.body.versionNo).toBe(2);
    expect(rg.body.spots.slice(0, keptPlaces.length).map((s: any) => s.place.placeId)).toEqual(keptPlaces);
    // 다른 방문일로는 바꿀 수 없다
    const bad = await u.agent.post(`${API}/courses/${c.courseCode}/regenerate`).send(validCourseBody('T01', { visitDate: futureDate(5) }));
    expect(bad.status).toBe(400);
  });
});
