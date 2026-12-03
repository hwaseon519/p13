import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeRegion, makePlace, makeMember } from '../helpers.js';
import { gateEventsOf, grantConsent, makeCourseFixture, placeRating, reviewBody, uniqueComment, weightOf } from '../helpers-a.js';
import { pool, exec, one } from '../../src/db/pool.js';

let region: string;
beforeAll(async () => {
  region = await makeRegion('MD1', '검수구');
});

/** 전 장소 1점 제출로 G3 보류를 만든다. */
async function heldReview(category = 'korean') {
  const u = await loginAs('user');
  await grantConsent(u.memberId, 'preference');
  const place = await makePlace({ regionCode: region, category });
  const c = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [place], status: 'completed', completedDaysAgo: 1 });
  const r = await u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([place], 1, () => uniqueComment()));
  expect(r.body.status).toBe('held');
  const [ev] = await gateEventsOf(u.memberId, 'G3');
  return { u, place, c, eventId: ev.event_id as number };
}

describe('US8 보류 평가 검수', () => {
  it('목록: 탐지 사유와 마스킹된 이메일 (FR-080, FR-063)', async () => {
    const h = await heldReview();
    const admin = await loginAs('admin');
    const r = await admin.agent.get('/api/v1/admin/moderation/reviews');
    expect(r.status).toBe(200);
    const item = r.body.find((x: any) => x.gateEventId === h.eventId);
    expect(item).toBeTruthy();
    expect(item.reason).toContain('전 장소 1점');
    expect(item.courseCode).toBe(h.c.courseCode);
    expect(item.memberMasked).toContain('*');
    expect(item.memberMasked).not.toBe(h.u.email);
    expect(item.ratings).toEqual([expect.objectContaining({ placeId: h.place, rating: 1 })]);
    expect(item.createdAt).toBeTruthy();
  });

  it('반영: normal, 평점·가중치 반영, 판정자·시각·메모와 게이트 해제 기록 (FR-081, FR-083)', async () => {
    const h = await heldReview('chinese');
    expect(await placeRating(h.place)).toBeUndefined();
    expect(await weightOf(h.u.memberId, 'chinese')).toBeNull();
    const admin = await loginAs('admin');
    const d = await admin.agent.post(`/api/v1/admin/moderation/reviews/${h.eventId}/decision`).send({ decision: 'approve', note: '정상 후기로 확인' });
    expect(d.status).toBe(204);
    expect(Number((await placeRating(h.place))!.avg_rating)).toBe(1);
    expect(await weightOf(h.u.memberId, 'chinese')).toBeCloseTo(0.6, 2); // 1점 → -0.4
    expect((await one(pool, 'SELECT review_status s FROM course_review WHERE course_id = ?', [h.c.courseId]))!.s).toBe('normal');
    expect((await one(pool, 'SELECT review_status s FROM spot_review WHERE course_id = ?', [h.c.courseId]))!.s).toBe('normal');
    const ev = await one(pool, 'SELECT * FROM gate_event WHERE event_id = ?', [h.eventId]);
    expect(ev).toMatchObject({ status: 'resolved', resolved_by: admin.memberId, resolution_note: '정상 후기로 확인' });
    expect(ev!.resolved_at).toBeTruthy();
    // 목록에서 빠지고, 다시 판정하면 409
    const list = await admin.agent.get('/api/v1/admin/moderation/reviews');
    expect(list.body.find((x: any) => x.gateEventId === h.eventId)).toBeUndefined();
    expect((await admin.agent.post(`/api/v1/admin/moderation/reviews/${h.eventId}/decision`).send({ decision: 'reject' })).status).toBe(409);
  });

  it('반려: rejected, 평점·가중치 불변 (FR-081, FR-083)', async () => {
    const h = await heldReview('western');
    const admin = await loginAs('admin');
    expect((await admin.agent.post(`/api/v1/admin/moderation/reviews/${h.eventId}/decision`).send({ decision: 'reject', note: '악의적 평가' })).status).toBe(204);
    expect(await placeRating(h.place)).toBeUndefined();
    expect(await weightOf(h.u.memberId, 'western')).toBeNull();
    expect((await one(pool, 'SELECT review_status s FROM spot_review WHERE course_id = ?', [h.c.courseId]))!.s).toBe('rejected');
    expect((await one(pool, 'SELECT review_status s FROM course_review WHERE course_id = ?', [h.c.courseId]))!.s).toBe('rejected');
    expect(await one(pool, 'SELECT * FROM gate_event WHERE event_id = ?', [h.eventId])).toMatchObject({ status: 'rejected', resolved_by: admin.memberId, resolution_note: '악의적 평가' });
  });

  it('입력 검증과 없는 대상', async () => {
    const admin = await loginAs('admin');
    expect((await admin.agent.post('/api/v1/admin/moderation/reviews/999999/decision').send({ decision: 'approve' })).status).toBe(404);
    expect((await admin.agent.post('/api/v1/admin/moderation/reviews/1/decision').send({ decision: 'maybe' })).status).toBe(400);
    expect((await admin.agent.post('/api/v1/admin/moderation/reviews/abc/decision').send({ decision: 'approve' })).status).toBe(400);
    // G3가 아닌 게이트 이벤트는 대상이 아니다
    const ev = await exec(pool, `INSERT INTO gate_event (gate_code, related_entity_type, trigger_reason) VALUES ('G0','region','x')`);
    expect((await admin.agent.post(`/api/v1/admin/moderation/reviews/${ev.insertId}/decision`).send({ decision: 'approve' })).status).toBe(404);
  });
});

async function pendingPrice(oldPrice = 10000, newPrice = 20000) {
  const place = await makePlace({ regionCode: region, avgPrice: oldPrice });
  const store = await makeMember('store_admin');
  const r = await exec(
    pool,
    `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,?,?, 'pending')`,
    [place, store.memberId, '메뉴 가격 개편', 'avg_price', String(oldPrice), String(newPrice)],
  );
  return { place, store, logId: r.insertId };
}
const priceOf = async (placeId: number) => Number((await one(pool, 'SELECT avg_price FROM place WHERE place_id = ?', [placeId]))!.avg_price);

describe('US8 가격 변경 검수', () => {
  it('목록: 검수 대기 항목만 (FR-080)', async () => {
    const p = await pendingPrice();
    const done = await pendingPrice();
    await exec(pool, `UPDATE place_change_log SET review_status = 'approved' WHERE log_id = ?`, [done.logId]);
    const admin = await loginAs('admin');
    const r = await admin.agent.get('/api/v1/admin/moderation/price-changes');
    expect(r.status).toBe(200);
    const item = r.body.find((x: any) => x.logId === p.logId);
    expect(item).toMatchObject({ fieldName: 'avg_price', oldValue: '10000', newValue: '20000', reviewStatus: 'pending', placeId: p.place });
    expect(item.placeName).toBeTruthy();
    expect(r.body.find((x: any) => x.logId === done.logId)).toBeUndefined();
  });

  it('반영: 새 가격 적용, 알림 대상(이용 중 코스) 확인, approved와 판정 이력 (FR-082, FR-083)', async () => {
    const p = await pendingPrice(10000, 14000);
    const owner = await loginAs('user');
    const course = await makeCourseFixture({ memberId: owner.memberId, regionCode: region, placeIds: [p.place], status: 'in_use' });
    const admin = await loginAs('admin');
    const d = await admin.agent.post(`/api/v1/admin/moderation/price-changes/${p.logId}/decision`).send({ decision: 'approve', note: '정상 인상' });
    expect(d.status).toBe(204);
    expect(await priceOf(p.place)).toBe(14000);
    // notifyAffectedCourses 호출 결과: 코스 소유자에게 전후 가격 알림과 변동
    const n = await one(pool, `SELECT * FROM notification WHERE member_id = ? AND course_id = ? AND type = 'store_change'`, [owner.memberId, course.courseId]);
    expect(n).toBeTruthy();
    expect(n!.body).toContain('10,000원');
    expect(n!.body).toContain('14,000원');
    expect((await one(pool, `SELECT source_log_id FROM disruption WHERE course_id = ?`, [course.courseId]))!.source_log_id).toBe(p.logId);
    const log = await one(pool, 'SELECT * FROM place_change_log WHERE log_id = ?', [p.logId]);
    expect(log).toMatchObject({ review_status: 'approved', reviewed_by: admin.memberId, review_note: '정상 인상' });
    expect(log!.reviewed_at).toBeTruthy();
    expect((await admin.agent.post(`/api/v1/admin/moderation/price-changes/${p.logId}/decision`).send({ decision: 'approve' })).status).toBe(409);
  });

  it('반려: 기존 가격 유지, rejected, 알림 없음, 연결된 게이트 이벤트도 닫는다 (FR-082, FR-083)', async () => {
    const p = await pendingPrice(10000, 3000);
    const gate = await exec(pool, `INSERT INTO gate_event (gate_code, related_entity_type, related_entity_id, member_id, trigger_reason) VALUES ('G4','place_change_log',?,?,'가격 급변')`, [p.logId, p.store.memberId]);
    const admin = await loginAs('admin');
    const owner = await loginAs('user');
    const course = await makeCourseFixture({ memberId: owner.memberId, regionCode: region, placeIds: [p.place], status: 'in_use' });
    expect((await admin.agent.post(`/api/v1/admin/moderation/price-changes/${p.logId}/decision`).send({ decision: 'reject', note: '근거 부족' })).status).toBe(204);
    expect(await priceOf(p.place)).toBe(10000);
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM notification WHERE course_id = ?', [course.courseId]))!.n)).toBe(0);
    expect(await one(pool, 'SELECT * FROM place_change_log WHERE log_id = ?', [p.logId])).toMatchObject({ review_status: 'rejected', reviewed_by: admin.memberId, review_note: '근거 부족' });
    expect(await one(pool, 'SELECT * FROM gate_event WHERE event_id = ?', [gate.insertId])).toMatchObject({ status: 'rejected', resolved_by: admin.memberId });
  });

  it('가격이 아닌 항목은 반영할 수 없고 판정 전체가 되돌려진다', async () => {
    const p = await pendingPrice(10000, 15000);
    await exec(pool, `UPDATE place_change_log SET field_name = 'open_time', old_value = '09:00', new_value = '10:00' WHERE log_id = ?`, [p.logId]);
    const admin = await loginAs('admin');
    expect((await admin.agent.post(`/api/v1/admin/moderation/price-changes/${p.logId}/decision`).send({ decision: 'approve' })).status).toBe(409);
    expect(await priceOf(p.place)).toBe(10000);
    expect((await one(pool, 'SELECT review_status s FROM place_change_log WHERE log_id = ?', [p.logId]))!.s).toBe('pending');
  });
});

describe('시나리오 16: 운영자 외 접근', () => {
  it('비로그인 401, user·store_admin·gov_admin 403', async () => {
    const targets: [string, string][] = [
      ['get', '/api/v1/admin/moderation/reviews'],
      ['post', '/api/v1/admin/moderation/reviews/1/decision'],
      ['get', '/api/v1/admin/moderation/price-changes'],
      ['post', '/api/v1/admin/moderation/price-changes/1/decision'],
    ];
    for (const [m, url] of targets) {
      expect((await (request(app) as any)[m](url).send({ decision: 'approve' })).status, `${m} ${url} 비로그인`).toBe(401);
    }
    for (const role of ['user', 'store_admin', 'gov_admin'] as const) {
      const a = await loginAs(role);
      for (const [m, url] of targets) {
        expect((await (a.agent as any)[m](url).send({ decision: 'approve' })).status, `${m} ${url} ${role}`).toBe(403);
      }
    }
  });
});
