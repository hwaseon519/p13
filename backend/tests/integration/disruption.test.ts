import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { pool, exec, query, one } from '../../src/db/pool.js';
import { guestAgent, loginAs, makeRichRegion, resetDb, futureDate, validCourseBody } from '../helpers.js';
import { createCourse, createInUseCourse, courseRowOf, insertReservation, reservationRow } from '../helpers-b.js';
import { bookingSimulator, resetAdapters, setAdapter, weatherSimulator } from '../../src/adapters/index.js';
import { runDisruptionWatch } from '../../src/modules/disruptions/propose.service.js';
import { detectDisruptions } from '../../src/modules/disruptions/detect.js';
import { expireProposals } from '../../src/jobs/disruption-jobs.js';

const API = '/api/v1';
const markOutdoor = (placeId: number) => exec(pool, `UPDATE place SET indoor_outdoor = 'outdoor' WHERE place_id = ?`, [placeId]);
const disruptionsOf = async (agent: any, code: string) => (await agent.get(`${API}/courses/${code}/disruptions`)).body as any[];

beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 40);
});
afterEach(() => {
  vi.useRealTimers();
  resetAdapters();
});

describe('US3 변동 재구성', () => {
  it('비 예보: 점검 1회로 실외 장소에 weather 변동, proposed 대체안, 알림이 생기고 중복은 만들지 않는다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const target = c.spots[0];
    await markOutdoor(target.place.placeId);
    weatherSimulator.setScenario('rain', 'T01');

    const run = await runDisruptionWatch('daily');
    expect(run.created.length).toBeGreaterThanOrEqual(1);
    const list = await disruptionsOf(u.agent, c.courseCode);
    const d = list.find((x) => x.affectedSpotId === target.spotId)!;
    expect(d.type).toBe('weather');
    expect(d.decision).toBe('pending');
    expect(d.noAlternative).toBe(false);
    expect(d.comparison.after.spots.every((s: any) => s.place == null || s.place.indoorOutdoor === 'indoor' || s.place.placeId !== target.place.placeId)).toBe(true);
    const swapped = d.comparison.after.spots.find((s: any) => s.spotId == null);
    expect(swapped.place.indoorOutdoor).toBe('indoor');
    expect(d.comparison.overBudgetBy).toBe(0);
    // 알림과 배지
    const notes = (await u.agent.get(`${API}/notifications`)).body;
    expect(notes.some((n: any) => n.type === 'disruption' && n.disruptionId === d.disruptionId && n.body.includes('대체'))).toBe(true);
    expect((await one(pool, 'SELECT notified_at FROM disruption WHERE disruption_id = ?', [d.disruptionId]))!.notified_at).not.toBeNull();
    // 승인 전에는 코스가 바뀌지 않는다 (FR-054)
    const cur = await u.agent.get(`${API}/courses/${c.courseCode}`);
    expect(cur.body.versionNo).toBe(1);
    expect(cur.body.pendingDisruptionCount).toBeGreaterThanOrEqual(1);
    expect((await u.agent.get(`${API}/courses/${c.courseCode}/versions`)).body).toHaveLength(1);
    // 같은 코스·장소·유형은 중복 생성하지 않는다
    expect((await runDisruptionWatch('daily')).created).toEqual([]);
  });

  it('승인하면 promoteProposed로 in_use 새 버전이 되고 예약이 옮겨지며, 기준 버전이 바뀐 다른 제안은 409 후 재계산한다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    expect(c.spots.length).toBeGreaterThanOrEqual(3);
    const [s0, s1, s2] = c.spots;
    await markOutdoor(s0.place.placeId);
    await markOutdoor(s1.place.placeId);
    const keep = await insertReservation(s2.spotId, s2.place.placeId, u.memberId, 'confirmed', `${futureDate(3)} 03:00:00`);
    weatherSimulator.setScenario('rain', 'T01');
    await runDisruptionWatch('daily');
    const list = await disruptionsOf(u.agent, c.courseCode);
    const d0 = list.find((x) => x.affectedSpotId === s0.spotId)!;
    const d1 = list.find((x) => x.affectedSpotId === s1.spotId)!;
    expect(d0.comparison.reservationWarnings.join(' ')).toContain('예약 시각');

    const ok = await u.agent.post(`${API}/disruptions/${d0.disruptionId}/decision`).send({ decision: 'approve' });
    expect(ok.status).toBe(200);
    expect(ok.body.versionNo).toBe(2);
    expect(ok.body.status).toBe('in_use');
    expect(ok.body.spots.some((s: any) => s.place?.placeId === s0.place.placeId)).toBe(false);
    expect((await courseRowOf(c.courseCode, 1))!.status).toBe('archived');
    const moved = await reservationRow(keep);
    expect(moved!.status).toBe('confirmed');
    expect(moved!.spot_id).toBe(ok.body.spots.find((s: any) => s.place?.placeId === s2.place.placeId).spotId);
    expect((await disruptionsOf(u.agent, c.courseCode)).find((x) => x.disruptionId === d0.disruptionId).decision).toBe('approved');
    // 이력에는 제안 버전이 중복되지 않는다
    expect((await u.agent.get(`${API}/courses/${c.courseCode}/versions`)).body.map((v: any) => v.versionNo)).toEqual([2, 1]);

    // 기준 버전(1)이 바뀐 뒤 다른 제안을 승인하면 409 후 재계산
    const stale = await u.agent.post(`${API}/disruptions/${d1.disruptionId}/decision`).send({ decision: 'approved' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_PROPOSAL');
    expect(stale.body.disruption.decision).toBe('pending');
    expect(stale.body.disruption.comparison.before.versionNo).toBe(2);
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).body.versionNo).toBe(2);
    const again = await u.agent.post(`${API}/disruptions/${d1.disruptionId}/decision`).send({ decision: 'approved' });
    expect(again.status).toBe(200);
    expect(again.body.versionNo).toBeGreaterThanOrEqual(3);
    expect(again.body.status).toBe('in_use');
    const done = await u.agent.post(`${API}/disruptions/${d1.disruptionId}/decision`).send({ decision: 'approved' });
    expect(done.status).toBe(409);
    expect(done.body.code).toBe('ALREADY_DECIDED');
  });

  it('거부하면 원본을 유지하고 제안은 archived, 같은 변동을 다시 알리지 않는다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    await markOutdoor(c.spots[0].place.placeId);
    weatherSimulator.setScenario('rain', 'T01');
    await runDisruptionWatch('daily');
    const d = (await disruptionsOf(u.agent, c.courseCode)).find((x) => x.affectedSpotId === c.spots[0].spotId)!;
    const proposedId = (await one(pool, 'SELECT suggested_course_id FROM disruption WHERE disruption_id = ?', [d.disruptionId]))!.suggested_course_id;
    expect((await one(pool, 'SELECT status FROM course WHERE course_id = ?', [proposedId]))!.status).toBe('proposed');

    const r = await u.agent.post(`${API}/disruptions/${d.disruptionId}/decision`).send({ decision: 'reject' });
    expect(r.status).toBe(200);
    expect(r.body.versionNo).toBe(1);
    expect(r.body.spots[0].spotId).toBe(c.spots[0].spotId);
    expect((await one(pool, 'SELECT status FROM course WHERE course_id = ?', [proposedId]))!.status).toBe('archived');
    expect((await disruptionsOf(u.agent, c.courseCode)).find((x) => x.disruptionId === d.disruptionId).decision).toBe('rejected');
    expect((await u.agent.get(`${API}/courses/${c.courseCode}/versions`)).body).toHaveLength(1);
    expect((await runDisruptionWatch('daily')).created).toEqual([]);
  });

  it('제안 기간이 지나면 expired가 되고 원본이 유지된다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    await markOutdoor(c.spots[0].place.placeId);
    weatherSimulator.setScenario('rain', 'T01');
    await runDisruptionWatch('daily');
    const d = (await disruptionsOf(u.agent, c.courseCode)).find((x) => x.affectedSpotId === c.spots[0].spotId)!;
    await exec(pool, `UPDATE disruption SET expires_at = '2020-01-01 00:00:00' WHERE course_id = (SELECT course_id FROM course WHERE course_code = ? AND version_no = 1)`, [c.courseCode]);
    expect(await expireProposals()).toBeGreaterThanOrEqual(1);
    const after = (await disruptionsOf(u.agent, c.courseCode)).find((x) => x.disruptionId === d.disruptionId);
    expect(after.decision).toBe('expired');
    const cur = await u.agent.get(`${API}/courses/${c.courseCode}`);
    expect(cur.body.versionNo).toBe(1);
    expect(cur.body.status).toBe('in_use');
    expect((await u.agent.post(`${API}/disruptions/${d.disruptionId}/decision`).send({ decision: 'approved' })).status).toBe(409);
  });

  it('만료 시각이 지난 변동의 승인은 409 PROPOSAL_EXPIRED', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    await markOutdoor(c.spots[0].place.placeId);
    weatherSimulator.setScenario('rain', 'T01');
    await runDisruptionWatch('daily');
    const d = (await disruptionsOf(u.agent, c.courseCode)).find((x) => x.affectedSpotId === c.spots[0].spotId)!;
    await exec(pool, `UPDATE disruption SET expires_at = '2020-01-01 00:00:00' WHERE disruption_id = ?`, [d.disruptionId]);
    const r = await u.agent.post(`${API}/disruptions/${d.disruptionId}/decision`).send({ decision: 'approved' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PROPOSAL_EXPIRED');
  });

  it('시나리오 19 / FR-050: 방문 3일 전 확정 코스에 임시휴무를 등록하면 daily 점검 1회로 closure 변동이 생기고, daily는 교통·예약을 보지 않는다', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const t = c.spots[1];
    await exec(pool, 'INSERT INTO place_temp_closure (place_id, closure_date) VALUES (?, ?)', [t.place.placeId, futureDate(3)]);
    const rv = await insertReservation(c.spots[0].spotId, c.spots[0].place.placeId, u.memberId);
    bookingSimulator.cancelExternally(`SIM-T${c.spots[0].spotId}`);
    setAdapter('routing', { name: 'slow', route: async () => ({ minutes: 90, distanceKm: 9, estimated: true }) });

    const issues = await detectDisruptions('daily');
    const mine = issues.filter((i) => i.courseCode === c.courseCode);
    expect(mine.map((i) => i.type)).toEqual(['closure']);
    expect(mine[0].spotId).toBe(t.spotId);
    resetAdapters(); // 대체안 계산에는 정상 경로 어댑터를 쓴다
    await runDisruptionWatch('daily');
    const d = (await disruptionsOf(u.agent, c.courseCode))[0];
    expect(d.type).toBe('closure');
    expect(d.reason).toContain('임시휴무');
    expect(d.noAlternative).toBe(false);
    expect(d.comparison).not.toBeNull();
    expect((await reservationRow(rv))!.status).toBe('confirmed');
  });

  it('live 점검: 방문일 당일 날씨·영업·교통·예약을 보고, 이미 시작한 구간은 제외한다', async () => {
    const today = futureDate(0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T08:00:00+09:00`));
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01', { visitDate: today, timeFrom: '09:00', timeTo: '21:00' });
    const [s0, s1, s2] = c.spots;
    await markOutdoor(s1.place.placeId);
    weatherSimulator.setScenario('rain', 'T01');
    await insertReservation(s2.spotId, s2.place.placeId, u.memberId);
    bookingSimulator.cancelExternally(`SIM-T${s2.spotId}`);
    setAdapter('routing', { name: 'slow', route: async () => ({ minutes: 90, distanceKm: 9, estimated: true }) });

    // daily는 방문일 당일 코스를 보지 않는다
    expect((await detectDisruptions('daily')).filter((i) => i.courseCode === c.courseCode)).toEqual([]);
    const types = (await detectDisruptions('live')).filter((i) => i.courseCode === c.courseCode).map((i) => i.type);
    expect(types).toEqual(expect.arrayContaining(['weather', 'traffic', 'booking']));

    // 시계를 첫 구간 시작 뒤로 옮기면 첫 구간은 점검 대상이 아니다
    vi.setSystemTime(new Date(`${today}T09:30:00+09:00`));
    const later = (await detectDisruptions('live')).filter((i) => i.courseCode === c.courseCode);
    expect(later.some((i) => i.spotId === s0.spotId)).toBe(false);
    await runDisruptionWatch('live');
    const saved = await query(pool, 'SELECT d.disruption_type FROM disruption d JOIN course c ON c.course_id = d.course_id WHERE c.course_code = ?', [c.courseCode]);
    expect(saved.length).toBeGreaterThan(0);
  });

  it('시나리오 8: 직접 신고 → 대체 없음 → 건너뛰기와 자유시간 결정', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    expect(c.spots.length).toBeGreaterThanOrEqual(3);
    const [s0, s1] = c.spots;
    const bad = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: s0.spotId, problemType: 'nope' });
    expect(bad.status).toBe(400);
    const rep = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: s0.spotId, problemType: 'closed', detail: '문이 닫혀 있어요' });
    expect(rep.status).toBe(201);
    expect(rep.body.type).toBe('user_report');
    expect(rep.body.reason).toContain('문이 닫혀 있어요');
    expect(rep.body.noAlternative).toBe(false);
    expect((await one(pool, 'SELECT reported_by FROM disruption WHERE disruption_id = ?', [rep.body.disruptionId]))!.reported_by).toBe(u.memberId);
    // 미결정 신고는 중복 생성하지 않는다
    const dup = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: s0.spotId, problemType: 'closed' });
    expect(dup.status).toBe(200);
    expect(dup.body.disruptionId).toBe(rep.body.disruptionId);
    expect((await u.agent.post(`${API}/disruptions/${rep.body.disruptionId}/decision`).send({ decision: 'reject' })).status).toBe(200);

    // 대체 장소가 없는 상황
    await exec(pool, `UPDATE place SET is_active = FALSE WHERE region_code = 'T01' AND place_id NOT IN (SELECT place_id FROM course_spot WHERE course_id = (SELECT course_id FROM v_current_course WHERE course_code = ?))`, [c.courseCode]);
    const r1 = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: s1.spotId, problemType: 'unavailable' });
    expect(r1.status).toBe(201);
    expect(r1.body.noAlternative).toBe(true);
    expect(r1.body.options).toEqual(['rejected', 'skipped', 'freetime']);
    const noProp = await u.agent.post(`${API}/disruptions/${r1.body.disruptionId}/decision`).send({ decision: 'approved' });
    expect(noProp.status).toBe(409);
    expect(noProp.body.code).toBe('NO_PROPOSAL');
    const skip = await u.agent.post(`${API}/disruptions/${r1.body.disruptionId}/decision`).send({ decision: 'skip' });
    expect(skip.status).toBe(200);
    expect(skip.body.versionNo).toBe(2);
    expect(skip.body.spots.some((s: any) => s.place?.placeId === s1.place.placeId)).toBe(false);
    expect(skip.body.spots).toHaveLength(c.spots.length - 1);

    const s2 = skip.body.spots[1];
    const r2 = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: s2.spotId, problemType: 'other', detail: '대기 과다' });
    const free = await u.agent.post(`${API}/disruptions/${r2.body.disruptionId}/decision`).send({ decision: 'freetime' });
    expect(free.status).toBe(200);
    expect(free.body.versionNo).toBe(3);
    const ft = free.body.spots.find((s: any) => s.visitOrder === s2.visitOrder);
    expect(ft.spotType).toBe('free_time');
    expect(ft.place).toBeNull();
    expect(ft.estimatedCost).toBe(0);
    expect(free.body.status).toBe('in_use');
    await exec(pool, `UPDATE place SET is_active = TRUE WHERE region_code = 'T01'`);
  });

  it('비소유자는 404, 완료된 코스 신고는 409, 비회원 소유자는 결정할 수 있다', async () => {
    const u = await loginAs('user');
    const other = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const rep = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: c.spots[0].spotId, problemType: 'other' });
    expect((await other.agent.post(`${API}/disruptions/${rep.body.disruptionId}/decision`).send({ decision: 'reject' })).status).toBe(404);
    expect((await other.agent.get(`${API}/courses/${c.courseCode}/disruptions`)).status).toBe(404);
    expect((await guestAgent().get(`${API}/courses/${c.courseCode}/disruptions`)).status).toBe(404);

    const g = guestAgent();
    const gc = await g.post(`${API}/courses`).send(validCourseBody('T01'));
    const code = gc.body.courseCode;
    for (let i = 0; i < 100; i++) {
      const cur = await g.get(`${API}/courses/${code}`);
      if (cur.body.status !== 'generating') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await g.post(`${API}/courses/${code}/confirm`);
    const gd = (await g.get(`${API}/courses/${code}`)).body;
    const gr = await g.post(`${API}/courses/${code}/disruptions`).send({ spotId: gd.spots[0].spotId, problemType: 'other' });
    expect(gr.status).toBe(201);
    expect((await g.post(`${API}/disruptions/${gr.body.disruptionId}/decision`).send({ decision: 'reject' })).status).toBe(200);
    expect((await one(pool, 'SELECT reported_by FROM disruption WHERE disruption_id = ?', [gr.body.disruptionId]))!.reported_by).toBeNull();

    await exec(pool, `UPDATE course SET status = 'completed' WHERE course_code = ?`, [c.courseCode]);
    const done = await u.agent.post(`${API}/courses/${c.courseCode}/disruptions`).send({ spotId: c.spots[1].spotId, problemType: 'closed' });
    expect(done.status).toBe(409);
  });

  it('잘못된 결정값은 400', async () => {
    const u = await loginAs('user');
    const r = await u.agent.post(`${API}/disruptions/1/decision`).send({ decision: 'maybe' });
    expect(r.status).toBe(400);
  });
});
