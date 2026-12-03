import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { pool, exec, query, one } from '../../src/db/pool.js';
import { app, loginAs, makePlace, makeRichRegion, resetDb, futureDate } from '../helpers.js';
import { createCourse, createInUseCourse } from '../helpers-b.js';
import { loadCandidates } from '../../src/modules/courses/planner.js';
import { notifyAffectedCourses } from '../../src/modules/places/notify-affected.js';

const API = '/api/v1';
let regionPlaces: number[] = [];

const link = (memberId: number, placeId: number) => exec(pool, 'INSERT INTO place_manager (member_id, place_id) VALUES (?,?)', [memberId, placeId]);
const priceOf = async (placeId: number) => Number((await one(pool, 'SELECT avg_price FROM place WHERE place_id = ?', [placeId]))!.avg_price);

beforeAll(async () => {
  await resetDb();
  regionPlaces = await makeRichRegion('T01', 36);
});

describe('US6 제휴 매장 정보 수정', () => {
  it('담당 매장만 접근한다: 다른 매장 GET·PATCH·이력은 403, 일반 사용자는 403, 비로그인은 401 (시나리오 13)', async () => {
    const s = await loginAs('store_admin');
    const mine = await makePlace({ regionCode: 'T01', name: '내매장' });
    const other = await makePlace({ regionCode: 'T01', name: '남의매장' });
    await link(s.memberId, mine);
    expect((await s.agent.get(`${API}/partner/places/${mine}`)).status).toBe(200);
    expect((await s.agent.get(`${API}/partner/places/${other}`)).status).toBe(403);
    expect((await s.agent.patch(`${API}/partner/places/${other}`).send({ changeReason: '시도', avgPrice: 100 })).status).toBe(403);
    expect((await s.agent.get(`${API}/partner/places/${other}/change-logs`)).status).toBe(403);
    expect(await priceOf(other)).toBe(10000);
    const list = await s.agent.get(`${API}/partner/places`);
    expect(list.body.map((p: any) => p.placeId)).toEqual([mine]);
    const u = await loginAs('user');
    expect((await u.agent.get(`${API}/partner/places`)).status).toBe(403);
    expect((await u.agent.get(`${API}/partner/places/${mine}`)).status).toBe(403);
    expect((await request(app).get(`${API}/partner/places`)).status).toBe(401);
    // 소속 기관이 같은 장소도 담당으로 본다 (FR-005)
    const org = await exec(pool, "INSERT INTO organization (name, type) VALUES ('테스트상점가','store')");
    const orgPlace = await makePlace({ regionCode: 'T01', organizationId: org.insertId });
    const o = await loginAs('store_admin', { organizationId: org.insertId });
    expect((await o.agent.get(`${API}/partner/places/${orgPlace}`)).status).toBe(200);
    expect((await o.agent.get(`${API}/partner/places/${mine}`)).status).toBe(403);
  });

  it('변경 사유 없이는 저장할 수 없다(400)', async () => {
    const s = await loginAs('store_admin');
    const p = await makePlace({ regionCode: 'T01' });
    await link(s.memberId, p);
    expect((await s.agent.patch(`${API}/partner/places/${p}`).send({ avgPrice: 9000 })).status).toBe(400);
    const blank = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '   ', avgPrice: 9000 });
    expect(blank.status).toBe(400);
    expect(blank.body.fields.changeReason).toBeTruthy();
    expect(await priceOf(p)).toBe(10000);
    const none = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '변경 없음' });
    expect(none.status).toBe(400);
  });

  it('시나리오 11: 종료가 시작보다 빠르거나 음수 가격이면 G4 차단과 오류 필드, 저장 없음', async () => {
    const s = await loginAs('store_admin');
    const p = await makePlace({ regionCode: 'T01', open: '09:00', close: '22:00' });
    await link(s.memberId, p);
    const r = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '시간 조정', openTime: '18:00', closeTime: '10:00', avgPrice: -100 });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'GATE_BLOCKED', gate: 'G4', releaseActor: 'store_admin' });
    expect(r.body.fields.closeTime).toContain('자정');
    expect(r.body.fields.avgPrice).toContain('0원 이상');
    expect(r.body.nextActions.length).toBeGreaterThan(0);
    const row = await one(pool, 'SELECT open_time, close_time, avg_price FROM place WHERE place_id = ?', [p]);
    expect(String(row!.open_time)).toBe('09:00:00');
    expect(String(row!.close_time)).toBe('22:00:00');
    expect(await query(pool, 'SELECT 1 FROM place_change_log WHERE place_id = ?', [p])).toHaveLength(0);
    expect(await query(pool, `SELECT 1 FROM gate_event WHERE gate_code = 'G4' AND related_entity_id = ?`, [p])).toHaveLength(1);
    const br = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '브레이크', breakStart: '15:00', breakEnd: '14:00' });
    expect(br.body.fields.breakEnd).toBeTruthy();
    const half = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '브레이크', breakStart: '15:00' });
    expect(half.status).toBe(409);
    // 시작 시각만 바꿔도 기존 종료 시각과 비교한다
    const only = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '시작', openTime: '23:00' });
    expect(only.status).toBe(409);
    expect(only.body.fields.openTime).toBeTruthy();
  });

  it('정상 수정은 항목별로 전후 값·사유·변경자를 이력에 남기고 즉시 적용한다 (FR-072)', async () => {
    const s = await loginAs('store_admin');
    const p = await makePlace({ regionCode: 'T01', open: '09:00', close: '22:00', avgPrice: 10000 });
    await link(s.memberId, p);
    const r = await s.agent.patch(`${API}/partner/places/${p}`).send({
      changeReason: '겨울 영업시간 조정',
      openTime: '10:00',
      closeTime: '21:00',
      breakStart: '15:00',
      breakEnd: '16:00',
      weeklyClosures: [1],
      avgPrice: 11000,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ openTime: '10:00', closeTime: '21:00', breakStart: '15:00', breakEnd: '16:00', weeklyClosures: [1], avgPrice: 11000, pendingPrice: null });
    const logs = (await s.agent.get(`${API}/partner/places/${p}/change-logs`)).body;
    expect(logs.map((l: any) => l.fieldName).sort()).toEqual(['avg_price', 'break_end', 'break_start', 'close_time', 'open_time', 'weekly_closures']);
    const open = logs.find((l: any) => l.fieldName === 'open_time');
    expect(open).toMatchObject({ oldValue: '09:00', newValue: '10:00', changeReason: '겨울 영업시간 조정', reviewStatus: 'applied' });
    const dbLog = await one(pool, `SELECT changed_by FROM place_change_log WHERE place_id = ? AND field_name = 'open_time'`, [p]);
    expect(dbLog!.changed_by).toBe(s.memberId);
    expect(logs.find((l: any) => l.fieldName === 'avg_price')).toMatchObject({ oldValue: '10000', newValue: '11000' });
    // 같은 값은 이력을 만들지 않는다
    const same = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '재저장', openTime: '10:00' });
    expect(same.status).toBe(400);
  });

  it('시나리오 12: 가격 +40%는 검수 중으로 기록하고 기존 가격을 유지한다. 경계(+30%, -50%)는 적용, -60%는 검수', async () => {
    const s = await loginAs('store_admin');
    const p = await makePlace({ regionCode: 'T01', avgPrice: 10000 });
    await link(s.memberId, p);
    const up = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '재료비 인상', avgPrice: 14000 });
    expect(up.status).toBe(200);
    expect(up.body.avgPrice).toBe(10000);
    expect(up.body.pendingPrice).toBe(14000);
    expect(up.body.review.pending[0]).toMatchObject({ fieldName: 'avg_price', newValue: '14000' });
    expect(await priceOf(p)).toBe(10000);
    const logs = (await s.agent.get(`${API}/partner/places/${p}/change-logs`)).body;
    expect(logs[0]).toMatchObject({ fieldName: 'avg_price', oldValue: '10000', newValue: '14000', reviewStatus: 'pending' });

    const edge = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '경계', avgPrice: 13000 });
    expect(edge.body.avgPrice).toBe(13000);
    expect(edge.body.pendingPrice).toBeNull();
    const rows = await query(pool, `SELECT new_value, review_status FROM place_change_log WHERE place_id = ? AND field_name = 'avg_price' ORDER BY log_id`, [p]);
    expect(rows.map((r) => `${r.new_value}:${r.review_status}`)).toEqual(['14000:rejected', '13000:applied']); // 이전 대기는 새 요청으로 대체

    const half = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '반값', avgPrice: 6500 });
    expect(half.body.avgPrice).toBe(6500);
    const cheap = await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '대폭 인하', avgPrice: 2000 });
    expect(cheap.body.avgPrice).toBe(6500);
    expect(cheap.body.pendingPrice).toBe(2000);
  });

  it('임시휴무를 등록하면 그날 코스 후보에서 빠지고, 활성 코스 소유자에게 전후 값 알림과 변동이 간다 (FR-074)', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const target = c.spots[0];
    const s = await loginAs('store_admin');
    await link(s.memberId, target.place.placeId);
    const visit = futureDate(3);

    const r = await s.agent.patch(`${API}/partner/places/${target.place.placeId}`).send({ changeReason: '내부 공사', tempClosures: [visit], closeTime: '20:00' });
    expect(r.status).toBe(200);
    expect(r.body.tempClosures).toEqual([visit]);
    const cands = await loadCandidates({ regionCodes: ['T01'], date: visit, timeFrom: 600, timeTo: 1200 });
    expect(cands.map((x) => x.placeId)).not.toContain(target.place.placeId);

    const notes = (await u.agent.get(`${API}/notifications`)).body;
    const n = notes.find((x: any) => x.type === 'store_change');
    expect(n.courseCode).toBe(c.courseCode);
    expect(n.body).toContain('영업 종료: 22:00 → 20:00');
    expect(n.body).toContain(`임시휴무: 없음 → ${visit}`);
    const d = await one(pool, `SELECT d.* FROM disruption d WHERE d.disruption_type = 'store_change'`);
    expect(d).toBeTruthy();
    expect(d!.source_log_id).toBeGreaterThan(0);
    expect(d!.affected_spot_id).toBe(target.spotId);
    expect(d!.suggested_course_id).not.toBeNull(); // 방문일에 휴무이므로 대체안까지 만든다
    const dl = (await u.agent.get(`${API}/courses/${c.courseCode}/disruptions`)).body[0];
    expect(dl.type).toBe('store_change');
    expect(dl.comparison.before.versionNo).toBe(1);
    // 이전 날짜 휴무는 G4
    const past = await s.agent.patch(`${API}/partner/places/${target.place.placeId}`).send({ changeReason: '과거', tempClosures: ['2020-01-01'] });
    expect(past.status).toBe(409);
  });

  it('활성 코스가 없으면 알림을 보내지 않는다. completed·다른 장소 코스는 대상이 아니다', async () => {
    const p = await makePlace({ regionCode: 'T01' });
    const before = await query(pool, 'SELECT 1 FROM notification');
    expect(await notifyAffectedCourses(p, [{ field: 'avg_price', oldValue: '1', newValue: '2' }])).toBe(0);
    expect(await notifyAffectedCourses(p, [])).toBe(0);
    expect(await query(pool, 'SELECT 1 FROM notification')).toHaveLength(before.length);

    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const place = c.spots[1].place.placeId;
    await exec(pool, `UPDATE course SET status = 'completed'`);
    expect(await notifyAffectedCourses(place, [{ field: 'avg_price', oldValue: '1', newValue: '2' }])).toBe(0);
  });

  it('active(미확정) 코스에는 알림만 가고 변동은 만들지 않는다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const place = c.spots[0].place.placeId;
    const disruptionsBefore = (await query(pool, 'SELECT 1 FROM disruption')).length;
    const n = await notifyAffectedCourses(place, [{ field: 'avg_price', oldValue: '8000', newValue: '9000', logId: undefined }]);
    expect(n).toBe(1);
    expect(await query(pool, 'SELECT 1 FROM disruption')).toHaveLength(disruptionsBefore);
    const notes = (await u.agent.get(`${API}/notifications`)).body;
    expect(notes[0].body).toContain('평균 가격: 8,000원 → 9,000원');
    expect(notes[0].disruptionId).toBeNull();
  });

  it('신뢰도 경고: 30일 이상 갱신되지 않은 장소는 staleWarning (FR-079)', async () => {
    const s = await loginAs('store_admin');
    const p = await makePlace({ regionCode: 'T01' });
    await link(s.memberId, p);
    expect((await s.agent.get(`${API}/partner/places/${p}`)).body.staleWarning).toBe(false);
    await exec(pool, 'UPDATE place SET updated_at = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 40 DAY) WHERE place_id = ?', [p]);
    expect((await s.agent.get(`${API}/partner/places/${p}`)).body.staleWarning).toBe(true);
    await s.agent.patch(`${API}/partner/places/${p}`).send({ changeReason: '확인', avgPrice: 10500 });
    expect((await s.agent.get(`${API}/partner/places/${p}`)).body.staleWarning).toBe(false);
    expect(regionPlaces.length).toBeGreaterThan(0);
  });
});
