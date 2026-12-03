import { pool, one, query, exec } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getAdapter } from '../../adapters/index.js';
import { ConflictError, ForbiddenError, HttpError, NotFoundError } from '../../lib/errors.js';
import { markCancelled } from '../reservations/reservations.repo.js';
import { verifyPassword } from './password.js';
import { invalidateMember } from '../../middleware/auth.js';

/**
 * FR-006 회원 탈퇴 (T122b). 한 트랜잭션에서 개인정보를 삭제·익명화한다.
 * member 행은 변경 이력·게이트 이력·정산 기록이 참조하므로 지우지 않고 익명화한다.
 */
export async function withdrawMember(memberId: number, password: string, confirmCancelReservationIds: number[] = []): Promise<void> {
  const m = await one(pool, 'SELECT member_id, role, status, password_hash FROM member WHERE member_id = ?', [memberId]);
  if (!m || m.status === 'withdrawn') throw new NotFoundError('계정을 찾을 수 없습니다');
  if (m.role === 'admin') throw new ForbiddenError('운영자 계정은 직접 탈퇴할 수 없습니다');
  // ① 비밀번호 재확인
  if (!m.password_hash || !(await verifyPassword(m.password_hash, password))) {
    throw new HttpError(403, 'PASSWORD_MISMATCH', '비밀번호가 맞지 않습니다');
  }

  await withTransaction(async (c) => {
    await c.query('SELECT member_id FROM member WHERE member_id = ? FOR UPDATE', [memberId]);

    // ② 활성 예약은 취소 확인이 있어야 한다
    const active = await query(
      c,
      `SELECT r.reservation_id, r.spot_id, r.status, r.external_booking_id, r.reserved_time, p.name AS place_name
         FROM reservation r JOIN place p ON p.place_id = r.place_id
        WHERE r.member_id = ? AND r.status IN ('confirmed','waiting')`,
      [memberId],
    );
    const confirmed = new Set(confirmCancelReservationIds);
    const missing = active.filter((r) => !confirmed.has(r.reservation_id));
    if (missing.length) {
      throw new ConflictError('RESERVATION_CANCEL_REQUIRED', '활성 예약이 있습니다. 예약 취소를 확인해야 탈퇴할 수 있습니다', {
        reservations: missing.map((r) => ({ reservationId: r.reservation_id, placeName: r.place_name, status: r.status, reservedTime: String(r.reserved_time) })),
      });
    }
    // ③ 예약 취소. 외부 취소가 실패해도 탈퇴는 진행하고 기록만 남긴다.
    for (const r of active) {
      if (r.external_booking_id) {
        try {
          await getAdapter('booking').cancel(r.external_booking_id);
        } catch (e) {
          console.error(`[withdraw] 외부 예약 취소 실패 reservation=${r.reservation_id}`, e instanceof Error ? e.message : e);
        }
      }
      await markCancelled(c, r as any);
    }

    // ④ 개인 프로필·동의·알림·구독·세션·담당 매장 연결
    for (const t of ['user_pref_weight', 'consent', 'notification', 'push_subscription', 'refresh_token', 'place_manager', 'member_course_state']) {
      await exec(c, `DELETE FROM ${t} WHERE member_id = ?`, [memberId]);
    }

    // ⑥ 평가: 코스 평가와 정상이 아닌 장소 평가는 삭제, 정상 평가는 별점만 남기고 후기 본문을 비운다
    await exec(c, 'DELETE FROM course_review WHERE member_id = ?', [memberId]);
    await exec(c, `DELETE FROM spot_review WHERE member_id = ? AND review_status <> 'normal'`, [memberId]);
    await exec(c, `UPDATE spot_review SET comment = NULL WHERE member_id = ?`, [memberId]);

    // ⑤ 코스: 정산 예약이나 남는 평가가 참조하는 코스는 보존하고 개인 조건만 지운다. 나머지는 삭제한다.
    const courses = await query(c, 'SELECT course_id, request_id FROM course WHERE member_id = ?', [memberId]);
    const ids = courses.map((x) => x.course_id as number);
    if (ids.length) {
      const kept = new Set(
        (
          await query(
            c,
            `SELECT course_id FROM course_spot s WHERE s.course_id IN (?) AND EXISTS (SELECT 1 FROM reservation r WHERE r.spot_id = s.spot_id)
             UNION SELECT course_id FROM spot_review WHERE course_id IN (?)`,
            [ids, ids],
          )
        ).map((x) => x.course_id as number),
      );
      const drop = ids.filter((i) => !kept.has(i));
      await exec(c, 'UPDATE course SET rationale = NULL, change_reason = NULL WHERE member_id = ?', [memberId]);
      if (drop.length) {
        // 새 버전이 옛 버전을 가리키는 FK와 제안 코스 FK를 먼저 끊는다
        await exec(c, 'UPDATE course SET parent_course_id = NULL WHERE parent_course_id IN (?)', [drop]);
        await exec(c, 'UPDATE disruption SET suggested_course_id = NULL WHERE suggested_course_id IN (?)', [drop]);
        await exec(c, 'DELETE FROM notification WHERE course_id IN (?)', [drop]);
        await exec(c, 'DELETE FROM disruption WHERE course_id IN (?)', [drop]);
        await exec(c, 'DELETE FROM course_leg WHERE course_id IN (?)', [drop]);
        await exec(c, 'DELETE FROM course_spot WHERE course_id IN (?)', [drop]);
        await exec(c, 'DELETE FROM course WHERE course_id IN (?)', [drop]);
      }
      // 보존 코스의 요청: 동행자·취향·분위기 등 개인 조건을 지운다 (자리표시 값 유지)
      const keptReq = courses.filter((x) => kept.has(x.course_id)).map((x) => x.request_id as number);
      if (keptReq.length) {
        await exec(c, 'DELETE FROM request_preference WHERE request_id IN (?)', [keptReq]);
        await exec(c, 'UPDATE course_request SET companion_type = NULL, mood = NULL, indoor_outdoor_pref = NULL, consented_at = NULL WHERE request_id IN (?)', [keptReq]);
      }
    }
    // 코스가 없는 요청(실패·삭제된 코스 포함)도 삭제한다
    await exec(
      c,
      `DELETE FROM course_request WHERE member_id = ? AND NOT EXISTS (SELECT 1 FROM course co WHERE co.request_id = course_request.request_id)`,
      [memberId],
    );

    // ⑦ reservation 정산 행은 그대로 둔다. ⑧ place_change_log·gate_event 참조는 익명화된 member 행을 가리킨다.
    // ⑨ member 익명화
    await exec(
      c,
      `UPDATE member SET email = ?, nickname = '탈퇴한 회원', password_hash = NULL, status = 'withdrawn', organization_id = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE member_id = ?`,
      [`withdrawn-${memberId}@invalid`, memberId],
    );
  });
  invalidateMember(memberId);
}
