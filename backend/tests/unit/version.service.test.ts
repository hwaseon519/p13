import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { bookingSimulator } from '../../src/adapters/index.js';
import { makeMember, makePlace, makeRegion, resetDb, futureDate } from '../helpers.js';
import { createNextVersion, promoteProposed, PROPOSAL_VERSION_BASE } from '../../src/modules/courses/version.service.js';
import type { PlanSpot, PlanLeg } from '../../src/modules/courses/planner.js';

let memberId = 0;
let places: number[] = [];
let seq = 0;

const spot = (placeId: number): PlanSpot => ({ spotType: 'place', placeId, stayMinutes: 60, estimatedCost: 10000 });
const legsFor = (n: number): PlanLeg[] =>
  Array.from({ length: Math.max(0, n - 1) }, (_, i) => ({ fromIndex: i, toIndex: i + 1, transport: 'walk' as const, travelMinutes: 10, distanceKm: 0.5, isEstimated: true }));

/** 코스 한 버전(v1)을 직접 만든다 */
async function makeCourse(placeIds: number[], status = 'in_use') {
  seq += 1;
  const rq = await exec(
    pool,
    `INSERT INTO course_request (member_id, region_code, visit_date, time_from, time_to, budget_type, budget_amount, party_size, transport)
     VALUES (?, 'U01', ?, '10:00', '20:00', 'total', 200000, 2, 'walk')`,
    [memberId, futureDate(3)],
  );
  const code = `U-${String(seq).padStart(4, '0')}`;
  const c = await exec(pool, `INSERT INTO course (course_code, request_id, member_id, version_no, status) VALUES (?,?,?,1,?)`, [code, rq.insertId, memberId, status]);
  const spots: number[] = [];
  for (const [i, p] of placeIds.entries()) {
    spots.push((await exec(pool, `INSERT INTO course_spot (course_id, place_id, visit_order, stay_minutes, estimated_cost) VALUES (?,?,?,60,10000)`, [c.insertId, p, i + 1])).insertId);
  }
  return { courseId: c.insertId, code, spots };
}
const reserve = async (spotId: number, placeId: number, ext: string) =>
  (await exec(pool, `INSERT INTO reservation (spot_id, place_id, member_id, reserved_time, party_size, status, external_booking_id) VALUES (?,?,?,?,2,'confirmed',?)`, [spotId, placeId, memberId, '2030-01-01 12:00:00', ext])).insertId;
const statusOf = async (id: number) => (await one(pool, 'SELECT status, version_no, parent_course_id FROM course WHERE course_id = ?', [id]))!;

beforeAll(async () => {
  await resetDb();
  await makeRegion('U01', '단위구');
  memberId = (await makeMember('user')).memberId;
  places = [];
  for (let i = 0; i < 6; i++) places.push(await makePlace({ regionCode: 'U01', booking: true }));
});
beforeEach(() => bookingSimulator.reset());

describe('version.service (data-model §5)', () => {
  it('새 버전은 version_no+1, parent 연결, 이전 버전 archived, 상태 승계', async () => {
    const c = await makeCourse([places[0], places[1]], 'in_use');
    const v = await createNextVersion({ baseCourseId: c.courseId, spots: [spot(places[0]), spot(places[2])], legs: legsFor(2), changeReason: '장소 변경' });
    expect(v.versionNo).toBe(2);
    expect(v.status).toBe('in_use');
    expect(await statusOf(c.courseId)).toMatchObject({ status: 'archived' });
    expect(await statusOf(v.courseId)).toMatchObject({ status: 'in_use', version_no: 2, parent_course_id: c.courseId });
    expect((await one(pool, 'SELECT change_reason FROM course WHERE course_id = ?', [v.courseId]))!.change_reason).toBe('장소 변경');
    expect(await query(pool, 'SELECT 1 FROM course_spot WHERE course_id = ?', [v.courseId])).toHaveLength(2);
    expect(await query(pool, 'SELECT 1 FROM course_leg WHERE course_id = ?', [v.courseId])).toHaveLength(1);
    // 현재 버전은 하나다
    expect(await query(pool, 'SELECT 1 FROM v_current_course WHERE course_code = ?', [c.code])).toHaveLength(1);
    // 이미 대체된 버전에서 다시 파생하면 409
    await expect(createNextVersion({ baseCourseId: c.courseId, spots: [spot(places[0])], legs: [], changeReason: 'x' })).rejects.toMatchObject({ status: 409, code: 'STALE_VERSION' });
  });

  it('활성 예약은 같은 장소의 새 spot으로 옮기고, 사라지는 장소의 예약은 취소 확인이 없으면 409이며 아무것도 바꾸지 않는다', async () => {
    const c = await makeCourse([places[0], places[1]], 'active');
    const keep = await reserve(c.spots[0], places[0], 'SIM-KEEP');
    const gone = await reserve(c.spots[1], places[1], 'SIM-GONE');
    const args = { baseCourseId: c.courseId, spots: [spot(places[0]), spot(places[3])], legs: legsFor(2), changeReason: '변경' };

    await expect(createNextVersion(args)).rejects.toMatchObject({ status: 409, code: 'RESERVATION_CANCEL_REQUIRED' });
    expect((await query(pool, 'SELECT 1 FROM course WHERE course_code = ?', [c.code]))).toHaveLength(1); // 롤백되어 새 버전 없음
    expect((await statusOf(c.courseId)).status).toBe('active');
    expect((await one(pool, 'SELECT status, spot_id FROM reservation WHERE reservation_id = ?', [gone]))!.status).toBe('confirmed');

    const v = await createNextVersion({ ...args, cancelReservations: true });
    expect(v.cancelledReservationIds).toEqual([gone]);
    const newSpot0 = (await one(pool, 'SELECT spot_id, reservation_status FROM course_spot WHERE course_id = ? AND place_id = ?', [v.courseId, places[0]]))!;
    expect((await one(pool, 'SELECT status, spot_id FROM reservation WHERE reservation_id = ?', [keep]))).toMatchObject({ status: 'confirmed', spot_id: newSpot0.spot_id });
    expect(newSpot0.reservation_status).toBe('reserved');
    expect((await one(pool, 'SELECT status FROM reservation WHERE reservation_id = ?', [gone]))!.status).toBe('cancelled');
    expect(v.status).toBe('active');
  });

  it('제안(proposed)은 기준 버전과 예약을 건드리지 않고 임시 번호를 쓰며, 승인하면 다음 실제 번호로 올라간다', async () => {
    const c = await makeCourse([places[0], places[1]], 'in_use');
    const rv = await reserve(c.spots[0], places[0], 'SIM-P');
    const p = await createNextVersion({ baseCourseId: c.courseId, spots: [spot(places[0]), spot(places[4])], legs: legsFor(2), status: 'proposed', changeReason: '[제안]' });
    expect(p.versionNo).toBeGreaterThanOrEqual(PROPOSAL_VERSION_BASE);
    expect((await statusOf(c.courseId)).status).toBe('in_use');
    expect((await one(pool, 'SELECT spot_id FROM reservation WHERE reservation_id = ?', [rv]))!.spot_id).toBe(c.spots[0]);
    expect(await query(pool, 'SELECT 1 FROM v_current_course WHERE course_code = ?', [c.code])).toHaveLength(1);
    expect((await one(pool, 'SELECT course_id FROM v_current_course WHERE course_code = ?', [c.code]))!.course_id).toBe(c.courseId);

    // 두 번째 제안은 다른 임시 번호
    const p2 = await createNextVersion({ baseCourseId: c.courseId, spots: [spot(places[0]), spot(places[5])], legs: legsFor(2), status: 'proposed', changeReason: '[제안2]' });
    expect(p2.versionNo).toBe(p.versionNo + 1);

    const done = await promoteProposed(p.courseId);
    expect(done).toMatchObject({ versionNo: 2, status: 'in_use' });
    expect((await statusOf(c.courseId)).status).toBe('archived');
    expect(await statusOf(p.courseId)).toMatchObject({ status: 'in_use', version_no: 2 });
    const newSpot = (await one(pool, 'SELECT spot_id FROM course_spot WHERE course_id = ? AND place_id = ?', [p.courseId, places[0]]))!;
    expect((await one(pool, 'SELECT spot_id, status FROM reservation WHERE reservation_id = ?', [rv]))).toMatchObject({ spot_id: newSpot.spot_id, status: 'confirmed' });

    // 기준 버전이 바뀐 뒤 다른 제안을 승인하면 409
    await expect(promoteProposed(p2.courseId)).rejects.toMatchObject({ status: 409, code: 'STALE_PROPOSAL' });
    expect((await statusOf(p2.courseId)).status).toBe('proposed');
    // 승인된 버전은 다시 승인할 수 없다
    await expect(promoteProposed(p.courseId)).rejects.toMatchObject({ code: 'NOT_PROPOSED' });
  });

  it('승인 시 사라지는 장소의 예약은 취소 확인이 있어야 한다', async () => {
    const c = await makeCourse([places[0], places[1]], 'in_use');
    const rv = await reserve(c.spots[1], places[1], 'SIM-X');
    const p = await createNextVersion({ baseCourseId: c.courseId, spots: [spot(places[0]), spot(places[2])], legs: legsFor(2), status: 'proposed', changeReason: '[제안]' });
    await expect(promoteProposed(p.courseId)).rejects.toMatchObject({ code: 'RESERVATION_CANCEL_REQUIRED' });
    expect((await statusOf(c.courseId)).status).toBe('in_use');
    expect((await statusOf(p.courseId)).status).toBe('proposed');
    const ok = await promoteProposed(p.courseId, { cancelReservations: true });
    expect(ok.cancelledReservationIds).toEqual([rv]);
    expect((await one(pool, 'SELECT status FROM reservation WHERE reservation_id = ?', [rv]))!.status).toBe('cancelled');
  });
});
