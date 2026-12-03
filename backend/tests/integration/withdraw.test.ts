import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeMember, makePlace, makeRegion, TEST_PASSWORD } from '../helpers.js';
import { grantConsent, makeCourseFixture, placeRating, reviewBody, uniqueComment } from '../helpers-a.js';
import { bookingSimulator } from '../../src/adapters/index.js';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { notify } from '../../src/modules/notifications/notifications.service.js';

let region: string;
let place: number;
let place2: number;
beforeAll(async () => {
  region = await makeRegion('WD1', '탈퇴구');
  place = await makePlace({ regionCode: region, booking: true, category: 'korean' });
  place2 = await makePlace({ regionCode: region, booking: true, category: 'cafe' });
});
afterEach(() => bookingSimulator.reset());

const del = (agent: request.Agent, body: object) => agent.delete('/api/v1/me').send(body);

async function reserve(u: Awaited<ReturnType<typeof loginAs>>, courseCode: string, spotId: number, visitDate: string, time = '12:00') {
  const r = await u.agent.post(`/api/v1/courses/${courseCode}/spots/${spotId}/reservations`).send({ reservedTime: `${visitDate}T${time}:00+09:00`, partySize: 2 });
  expect(r.status).toBe(201);
  return r.body.reservationId as number;
}

describe('회원 탈퇴 FR-006 (시나리오 20)', () => {
  it('비밀번호 불일치 403, 비로그인 401, 운영자 403', async () => {
    const u = await loginAs('user');
    const bad = await del(u.agent, { password: 'wrong-password-1' });
    expect(bad.status).toBe(403);
    expect(bad.body.code).toBe('PASSWORD_MISMATCH');
    expect((await one(pool, 'SELECT status FROM member WHERE member_id = ?', [u.memberId]))!.status).toBe('active');
    expect((await request(app).delete('/api/v1/me').send({ password: TEST_PASSWORD })).status).toBe(401);
    expect((await del(u.agent, {})).status).toBe(400);
    const admin = await loginAs('admin');
    expect((await del(admin.agent, { password: TEST_PASSWORD })).status).toBe(403);
    expect((await one(pool, 'SELECT status FROM member WHERE member_id = ?', [admin.memberId]))!.status).toBe('active');
  });

  it('활성 예약이 있으면 409, 취소를 확인하면 예약을 취소하고 탈퇴', async () => {
    const u = await loginAs('user');
    const c = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [place, place2], status: 'in_use' });
    const r1 = await reserve(u, c.courseCode, c.spotIds[0], c.visitDate);
    const r2 = await reserve(u, c.courseCode, c.spotIds[1], c.visitDate, '15:00');

    const blocked = await del(u.agent, { password: TEST_PASSWORD });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('RESERVATION_CANCEL_REQUIRED');
    expect(blocked.body.reservations.map((x: any) => x.reservationId).sort()).toEqual([r1, r2].sort());
    const partial = await del(u.agent, { password: TEST_PASSWORD, confirmCancelReservationIds: [r1] });
    expect(partial.status).toBe(409);
    expect(partial.body.reservations).toHaveLength(1);
    expect((await one(pool, 'SELECT status FROM member WHERE member_id = ?', [u.memberId]))!.status).toBe('active');
    expect((await one(pool, 'SELECT status FROM reservation WHERE reservation_id = ?', [r1]))!.status).toBe('confirmed'); // 롤백 확인

    const ok = await del(u.agent, { password: TEST_PASSWORD, confirmCancelReservationIds: [r1, r2] });
    expect(ok.status).toBe(204);
    const rows = await query(pool, 'SELECT status, settlement_target, member_id FROM reservation WHERE reservation_id IN (?)', [[r1, r2]]);
    expect(rows.every((x) => x.status === 'cancelled' && Number(x.settlement_target) === 0)).toBe(true);
  });

  it('외부 예약 취소가 실패해도 탈퇴는 진행한다', async () => {
    const u = await loginAs('user');
    const c = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [place], status: 'in_use' });
    const r1 = await reserve(u, c.courseCode, c.spotIds[0], c.visitDate);
    const orig = bookingSimulator.cancel;
    bookingSimulator.cancel = async () => {
      throw new Error('외부 장애');
    };
    try {
      expect((await del(u.agent, { password: TEST_PASSWORD, confirmCancelReservationIds: [r1] })).status).toBe(204);
    } finally {
      bookingSimulator.cancel = orig;
    }
    expect((await one(pool, 'SELECT status FROM reservation WHERE reservation_id = ?', [r1]))!.status).toBe('cancelled');
  });

  it('탈퇴 후 로그인 거부, 세션 폐기, 개인정보 익명화, 재가입 가능', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference', 'companion', 'push');
    await exec(pool, `INSERT INTO user_pref_weight (member_id, pref_category, pref_code, weight) VALUES (?, 'food', 'korean', 1.5)`, [u.memberId]);
    await exec(pool, `INSERT INTO push_subscription (member_id, endpoint, p256dh, auth) VALUES (?, ?, 'k', 'a')`, [u.memberId, `https://push.test/${u.memberId}`]);
    await notify({ memberId: u.memberId, type: 'weather', title: '알림' });
    const before = await one(pool, 'SELECT email, nickname FROM member WHERE member_id = ?', [u.memberId]);

    const res = await del(u.agent, { password: TEST_PASSWORD });
    expect(res.status).toBe(204);
    expect(String(res.headers['set-cookie'])).toContain('hc_access=;');

    // 로그인 거부 (원래 이메일은 더 이상 존재하지 않는다)
    expect((await request(app).post('/api/v1/auth/login').send({ email: before!.email, password: TEST_PASSWORD })).status).toBe(401);
    // 같은 에이전트는 쿠키가 지워져 인증되지 않는다
    expect((await u.agent.get('/api/v1/me')).status).toBe(401);

    const m = await one(pool, 'SELECT * FROM member WHERE member_id = ?', [u.memberId]);
    expect(m).toMatchObject({ email: `withdrawn-${u.memberId}@invalid`, nickname: '탈퇴한 회원', password_hash: null, status: 'withdrawn' });
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM member WHERE email = ? OR nickname = ?', [before!.email, before!.nickname]))!.n)).toBe(0);
    for (const t of ['user_pref_weight', 'consent', 'notification', 'push_subscription', 'refresh_token']) {
      expect(Number((await one(pool, `SELECT COUNT(*) n FROM ${t} WHERE member_id = ?`, [u.memberId]))!.n), t).toBe(0);
    }
    // 재가입
    const again = await request(app).post('/api/v1/auth/signup').send({ email: before!.email, password: 'abcdefghij12', nickname: before!.nickname, consents: [] });
    expect(again.status).toBe(201);
    // 탈퇴한 계정으로 다시 탈퇴 요청은 인증 단계에서 막히거나 404
    expect([401, 404]).toContain((await del(request.agent(app), { password: TEST_PASSWORD })).status);
  });

  it('로그인 시 status=withdrawn은 비밀번호가 맞아도 거부된다', async () => {
    const m = await makeMember('user', { status: 'withdrawn' });
    const r = await request(app).post('/api/v1/auth/login').send({ email: m.email, password: TEST_PASSWORD });
    expect(r.status).toBe(403);
  });

  it('정상 평가의 별점은 남고 후기는 비며, 보류 평가·코스 평가는 삭제, v_place_rating 불변', async () => {
    const u = await loginAs('user');
    const reviewed = await makePlace({ regionCode: region, category: 'japanese' });
    const heldPlace = await makePlace({ regionCode: region, category: 'chinese' });
    const c1 = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [reviewed], status: 'completed', completedDaysAgo: 1 });
    const c2 = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [heldPlace], status: 'completed', completedDaysAgo: 1 });
    expect((await u.agent.post(`/api/v1/courses/${c1.courseCode}/review`).send(reviewBody([reviewed], 4, () => uniqueComment('개인후기')))).body.status).toBe('normal');
    expect((await u.agent.post(`/api/v1/courses/${c2.courseCode}/review`).send(reviewBody([heldPlace], 1, () => uniqueComment()))).body.status).toBe('held');
    const before = await placeRating(reviewed);

    expect((await del(u.agent, { password: TEST_PASSWORD })).status).toBe(204);

    expect(await placeRating(reviewed)).toEqual(before);
    const kept = await query(pool, 'SELECT member_id, rating, comment FROM spot_review WHERE place_id = ?', [reviewed]);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ member_id: u.memberId, rating: 4, comment: null });
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM spot_review WHERE place_id = ?', [heldPlace]))!.n)).toBe(0);
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM course_review WHERE member_id = ?', [u.memberId]))!.n)).toBe(0);
    // 게이트 이력은 익명화된 회원 행을 가리킨다
    expect(Number((await one(pool, `SELECT COUNT(*) n FROM gate_event WHERE member_id = ? AND gate_code = 'G3'`, [u.memberId]))!.n)).toBe(1);
  });

  it('정산 대상 예약 행은 보존하고, 코스는 평가·예약이 없으면 삭제, 있으면 개인 조건만 지운다', async () => {
    const u = await loginAs('user');
    const kept = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [place], status: 'completed', prefCodes: [{ category: 'food', code: 'korean' }], companionType: 'family' });
    const dropped = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [place2], status: 'active', prefCodes: [{ category: 'food', code: 'cafe' }] });
    await exec(pool, `INSERT INTO course_leg (course_id, from_spot_id, to_spot_id, transport, travel_minutes, distance_km) VALUES (?,?,?,'walk',5,1.0)`, [dropped.courseId, dropped.spotIds[0], dropped.spotIds[0]]);
    const settled = await exec(
      pool,
      `INSERT INTO reservation (spot_id, place_id, member_id, reserved_time, party_size, status, external_booking_id, settlement_target, is_simulated)
       VALUES (?,?,?,?,2,'completed','SIM-KEEP',TRUE,TRUE)`,
      [kept.spotIds[0], place, u.memberId, `${kept.visitDate} 12:00:00`],
    );

    expect((await del(u.agent, { password: TEST_PASSWORD })).status).toBe(204);

    const row = await one(pool, 'SELECT * FROM reservation WHERE reservation_id = ?', [settled.insertId]);
    expect(row).toMatchObject({ member_id: u.memberId, status: 'completed' });
    expect(Number(row!.settlement_target)).toBe(1);
    expect(await one(pool, 'SELECT course_id FROM course WHERE course_id = ?', [dropped.courseId])).toBeUndefined();
    expect(await one(pool, 'SELECT request_id FROM course_request WHERE request_id = ?', [dropped.requestId])).toBeUndefined();
    const keptReq = await one(pool, 'SELECT companion_type, mood FROM course_request WHERE request_id = ?', [kept.requestId]);
    expect(keptReq).toMatchObject({ companion_type: null, mood: null });
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM request_preference WHERE request_id = ?', [kept.requestId]))!.n)).toBe(0);
    expect((await one(pool, 'SELECT rationale FROM course WHERE course_id = ?', [kept.courseId]))!.rationale).toBeNull();
  });

  it('store_admin은 담당 매장 연결이 삭제되고 탈퇴한다', async () => {
    const s = await loginAs('store_admin');
    await exec(pool, 'INSERT INTO place_manager (member_id, place_id) VALUES (?,?)', [s.memberId, place]);
    expect((await del(s.agent, { password: TEST_PASSWORD })).status).toBe(204);
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM place_manager WHERE member_id = ?', [s.memberId]))!.n)).toBe(0);
  });
});
