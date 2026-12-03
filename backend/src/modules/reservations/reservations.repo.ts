import { pool, one, query, exec, type Db } from '../../db/pool.js';

export interface CourseCtx {
  course_id: number;
  course_code: string;
  member_id: number | null;
  guest_token_hash: string | null;
  status: string;
  visit_date: string;
  time_from: string;
  time_to: string;
}

export const courseCtx = (courseCode: string, db: Db = pool) =>
  one<CourseCtx>(
    db,
    `SELECT c.course_id, c.course_code, c.member_id, cr.guest_token_hash, c.status, cr.visit_date, cr.time_from, cr.time_to
       FROM v_current_course c JOIN course_request cr ON cr.request_id = c.request_id WHERE c.course_code = ?`,
    [courseCode],
  );

export const spotCtx = (courseId: number, spotId: number, db: Db = pool) =>
  one(
    db,
    `SELECT s.spot_id, s.visit_order, s.place_id, p.name AS place_name, p.phone, p.booking_available,
            TIME_TO_SEC(p.open_time) DIV 60 AS open_min, TIME_TO_SEC(p.close_time) DIV 60 AS close_min,
            TIME_TO_SEC(p.break_start) DIV 60 AS break_start, TIME_TO_SEC(p.break_end) DIV 60 AS break_end
       FROM course_spot s JOIN place p ON p.place_id = s.place_id
      WHERE s.course_id = ? AND s.spot_id = ? AND s.spot_type = 'place'`,
    [courseId, spotId],
  );

/** 스팟 도착 예상 시각(분): 시작 시각 + 앞선 체류 + 이동. 영업 시작 전이면 영업 시작으로 맞춘다. */
export async function arrivalMinute(courseId: number, spotId: number, timeFromMin: number, openMin: number | null, db: Db = pool): Promise<number> {
  const spots = await query(db, 'SELECT spot_id, stay_minutes FROM course_spot WHERE course_id = ? ORDER BY visit_order', [courseId]);
  const legs = await query(db, 'SELECT to_spot_id, travel_minutes FROM course_leg WHERE course_id = ?', [courseId]);
  const travel = new Map(legs.map((l) => [l.to_spot_id, Number(l.travel_minutes)]));
  let t = timeFromMin;
  for (const s of spots) {
    t += travel.get(s.spot_id) ?? 0;
    if (s.spot_id === spotId) break;
    t += Number(s.stay_minutes);
  }
  return openMin != null ? Math.max(t, openMin) : t;
}

export const activeReservationOfSpot = (spotId: number, db: Db = pool) =>
  one(db, `SELECT reservation_id FROM reservation WHERE spot_id = ? AND status IN ('pending','confirmed','waiting')`, [spotId]);

export async function insertReservation(
  db: Db,
  a: { spotId: number; placeId: number; memberId: number; reservedTime: string; partySize: number; status: 'confirmed' | 'waiting'; externalBookingId: string; isSimulated: boolean },
): Promise<number> {
  const r = await exec(
    db,
    `INSERT INTO reservation (spot_id, place_id, member_id, reserved_time, party_size, status, external_booking_id, settlement_target, is_simulated)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [a.spotId, a.placeId, a.memberId, a.reservedTime, a.partySize, a.status, a.externalBookingId, a.status === 'confirmed', a.isSimulated],
  );
  await exec(db, `UPDATE course_spot SET reservation_status = ? WHERE spot_id = ?`, [a.status === 'confirmed' ? 'reserved' : 'waiting', a.spotId]);
  return r.insertId;
}

export const reservationById = (id: number, db: Db = pool) =>
  one(
    db,
    `SELECT reservation_id, spot_id, place_id, member_id, DATE_FORMAT(reserved_time, '%Y-%m-%dT%H:%i:00+09:00') AS reserved_time,
            party_size, status, external_booking_id, is_simulated
       FROM reservation WHERE reservation_id = ?`,
    [id],
  );

/** 예약을 취소 상태로 바꾸고 정산 대상에서 뺀다. 같은 스팟에 다른 활성 예약이 없으면 스팟은 "예약 없음"으로 돌린다. */
export async function markCancelled(db: Db, r: { reservation_id: number; spot_id: number }): Promise<void> {
  await exec(db, `UPDATE reservation SET status = 'cancelled', settlement_target = FALSE, updated_at = CURRENT_TIMESTAMP WHERE reservation_id = ?`, [r.reservation_id]);
  const other = await one(db, `SELECT status FROM reservation WHERE spot_id = ? AND status IN ('pending','confirmed','waiting') ORDER BY reservation_id DESC LIMIT 1`, [r.spot_id]);
  const st = !other ? 'none' : other.status === 'waiting' ? 'waiting' : 'reserved';
  await exec(db, 'UPDATE course_spot SET reservation_status = ? WHERE spot_id = ?', [st, r.spot_id]);
}
