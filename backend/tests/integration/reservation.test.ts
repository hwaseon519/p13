import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeRegion, makePlace, guestAgent } from '../helpers.js';
import { makeCourseFixture } from '../helpers-a.js';
import { bookingSimulator } from '../../src/adapters/index.js';
import { pool, one } from '../../src/db/pool.js';

let region: string;
let bookable: number;
let phonePlace: number;
beforeAll(async () => {
  region = await makeRegion('R01', '예약구');
  bookable = await makePlace({ regionCode: region, booking: true, phone: '02-111-2222' });
  phonePlace = await makePlace({ regionCode: region, booking: true, phone: '02-333-4444' });
});
afterEach(() => bookingSimulator.reset());

const timeAt = (date: string, hhmm: string) => `${date}T${hhmm}:00+09:00`;

async function setup(status = 'in_use', places: number[] = [bookable]) {
  const u = await loginAs('user');
  const c = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: places, status });
  return { u, c, url: `/api/v1/courses/${c.courseCode}/spots/${c.spotIds[0]}` };
}

describe('US5 예약', () => {
  it('booking-options: 시간대와 대기 현황, 시뮬레이션 표시 (FR-040)', async () => {
    const { u, url } = await setup();
    const r = await u.agent.get(`${url}/booking-options`);
    expect(r.status).toBe(200);
    expect(r.body.isSimulated).toBe(true);
    expect(r.body.slots.length).toBeGreaterThan(0);
    expect(r.body.slots[0]).toHaveProperty('time');
    expect(r.body).toHaveProperty('waitingTeams');
    expect(r.body.available).toBe(true);
  });

  it('만석이면 booking-options에 대기 현황이 나온다 (FR-040)', async () => {
    const { u, url } = await setup();
    bookingSimulator.setScenario('full', bookable);
    const r = await u.agent.get(`${url}/booking-options`);
    expect(r.status).toBe(200);
    expect(r.body.available).toBe(false);
    expect(r.body.waitingTeams).toBeGreaterThan(0);
    expect(r.body.estimatedWaitMinutes).toBeGreaterThan(0);
  });

  it('확정: 예약번호, 스팟 reserved, settlement_target, is_simulated, 수수료 없음 (FR-041, FR-046)', async () => {
    const { u, c, url } = await setup();
    const r = await u.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'confirmed', partySize: 2, isSimulated: true });
    expect(r.body.externalBookingId).toMatch(/^SIM-/);
    expect(r.body.reservedTime).toBe(timeAt(c.visitDate, '12:00'));
    expect(JSON.stringify(r.body).toLowerCase()).not.toContain('commission');
    const row = await one(pool, 'SELECT * FROM reservation WHERE reservation_id = ?', [r.body.reservationId]);
    expect(Number(row!.settlement_target)).toBe(1);
    expect(Number(row!.is_simulated)).toBe(1);
    expect((await one(pool, 'SELECT reservation_status FROM course_spot WHERE spot_id = ?', [c.spotIds[0]]))!.reservation_status).toBe('reserved');
    // 같은 스팟에 활성 예약이 있으면 거부
    const again = await u.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '13:00'), partySize: 2 });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('RESERVATION_EXISTS');
  });

  it('만석: 대기 등록 없이는 409 BOOKING_FULL, 대기 등록하면 waiting (FR-042)', async () => {
    const { u, c, url } = await setup();
    bookingSimulator.setScenario('full', bookable);
    const body = { reservedTime: timeAt(c.visitDate, '12:00'), partySize: 3 };
    const no = await u.agent.post(`${url}/reservations`).send(body);
    expect(no.status).toBe(409);
    expect(no.body.code).toBe('BOOKING_FULL');
    expect(no.body.canWaitlist).toBe(true);
    const yes = await u.agent.post(`${url}/reservations`).send({ ...body, joinWaitlist: true });
    expect(yes.status).toBe(201);
    expect(yes.body.status).toBe('waiting');
    const row = await one(pool, 'SELECT settlement_target FROM reservation WHERE reservation_id = ?', [yes.body.reservationId]);
    expect(Number(row!.settlement_target)).toBe(0);
    expect((await one(pool, 'SELECT reservation_status FROM course_spot WHERE spot_id = ?', [c.spotIds[0]]))!.reservation_status).toBe('waiting');
  });

  it('연동 실패: 조회와 예약 모두 G2와 연락처, 코스는 유효 (FR-043)', async () => {
    const { u, c, url } = await setup('in_use', [phonePlace]);
    bookingSimulator.setScenario('fail', phonePlace);
    const opt = await u.agent.get(`${url}/booking-options`);
    expect(opt.status).toBe(409);
    expect(opt.body).toMatchObject({ code: 'GATE_BLOCKED', gate: 'G2', releaseActor: 'user', contactPhone: '02-333-4444' });
    expect(opt.body.nextActions).toContain('call_reservation');
    const res = await u.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ gate: 'G2', contactPhone: '02-333-4444' });
    expect((await one(pool, 'SELECT COUNT(*) n FROM reservation WHERE spot_id = ?', [c.spotIds[0]]))!.n).toBe(0);
    const course = await u.agent.get(`/api/v1/courses/${c.courseCode}`);
    expect(course.status).toBe(200);
    expect(course.body.status).toBe('in_use');
    const g2 = await one(pool, `SELECT COUNT(*) n FROM gate_event WHERE gate_code = 'G2' AND member_id = ?`, [u.memberId]);
    expect(g2!.n).toBeGreaterThanOrEqual(2);
  });

  it('시간·인원 검증 (FR-041)', async () => {
    const { u, c, url } = await setup();
    const post = (b: object) => u.agent.post(`${url}/reservations`).send(b);
    expect((await post({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 0 })).status).toBe(400);
    expect((await post({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 1.5 })).status).toBe(400);
    expect((await post({ reservedTime: 'abc', partySize: 2 })).status).toBe(400);
    expect((await post({ reservedTime: timeAt(c.visitDate, '22:30'), partySize: 2 })).status).toBe(400); // 코스 시간대 밖
    expect((await post({ reservedTime: timeAt(c.visitDate, '09:30'), partySize: 2 })).status).toBe(400); // 코스 시간대 밖
    const other = new Date(new Date(`${c.visitDate}T12:00:00+09:00`).getTime() + 86400_000).toISOString();
    const wrongDay = await post({ reservedTime: other, partySize: 2 });
    expect(wrongDay.status).toBe(400);
    expect(wrongDay.body.fields.reservedTime).toBeTruthy();
  });

  it('취소: 본인만, 취소 후 스팟은 예약 없음, 정산 대상 해제 (FR-044)', async () => {
    const { u, c, url } = await setup();
    const made = await u.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 });
    const id = made.body.reservationId;
    const stranger = await loginAs('user');
    expect((await stranger.agent.delete(`/api/v1/reservations/${id}`)).status).toBe(404);
    expect((await u.agent.delete(`/api/v1/reservations/${id}`)).status).toBe(204);
    const row = await one(pool, 'SELECT status, settlement_target FROM reservation WHERE reservation_id = ?', [id]);
    expect(row).toMatchObject({ status: 'cancelled' });
    expect(Number(row!.settlement_target)).toBe(0);
    expect((await one(pool, 'SELECT reservation_status FROM course_spot WHERE spot_id = ?', [c.spotIds[0]]))!.reservation_status).toBe('none');
    expect((await u.agent.delete(`/api/v1/reservations/${id}`)).status).toBe(409);
    // 취소 후 다시 예약할 수 있다
    expect((await u.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '14:00'), partySize: 2 })).status).toBe(201);
  });

  it('비회원 예약 401, 타인 코스 404, 운영자·매장관리자 403', async () => {
    const { c, url } = await setup();
    expect((await request(app).post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 })).status).toBe(401);
    expect((await guestAgent().delete('/api/v1/reservations/1')).status).toBe(401);
    const stranger = await loginAs('user');
    expect((await stranger.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 })).status).toBe(404);
    expect((await stranger.agent.get(`${url}/booking-options`)).status).toBe(404);
    const store = await loginAs('store_admin');
    expect((await store.agent.post(`${url}/reservations`).send({ reservedTime: timeAt(c.visitDate, '12:00'), partySize: 2 })).status).toBe(403);
  });

  it('예약 불가 상태의 코스와 예약을 받지 않는 장소는 409', async () => {
    const done = await setup('completed');
    expect((await done.u.agent.get(`${done.url}/booking-options`)).status).toBe(409);
    const noBooking = await makePlace({ regionCode: region, booking: false });
    const nb = await setup('in_use', [noBooking]);
    const r = await nb.u.agent.get(`${nb.url}/booking-options`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('BOOKING_NOT_AVAILABLE');
  });
});
