/**
 * 2차 R2-7 (FR-271~276): 회원의 코스 저장·삭제(숨김) 상태.
 * 코스 행은 지우지 않는다. 평가·운영 집계·변경 이력은 그대로 남는다 (spec Assumptions).
 */
import { pool, one, query, exec, type Db } from '../../db/pool.js';
import { ConflictError } from '../../lib/errors.js';

export interface CourseState {
  saved: boolean;
  savedAt: string | null;
  deleted: boolean;
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

export async function stateFor(memberId: number, codes: string[], db: Db = pool): Promise<Map<string, CourseState>> {
  const m = new Map<string, CourseState>();
  if (!codes.length) return m;
  const rows = await query(db, 'SELECT course_code, saved_at, deleted_at FROM member_course_state WHERE member_id = ? AND course_code IN (?)', [memberId, codes]);
  for (const r of rows) m.set(r.course_code, { saved: r.saved_at != null, savedAt: iso(r.saved_at), deleted: r.deleted_at != null });
  return m;
}

export async function isDeleted(memberId: number, code: string, db: Db = pool): Promise<boolean> {
  const r = await one(db, 'SELECT 1 AS x FROM member_course_state WHERE member_id = ? AND course_code = ? AND deleted_at IS NOT NULL', [memberId, code]);
  return !!r;
}

/** 저장은 멱등이다. 이미 저장했으면 처음 저장 시각을 유지한다. */
export async function save(memberId: number, code: string): Promise<void> {
  await exec(
    pool,
    `INSERT INTO member_course_state (member_id, course_code, saved_at) VALUES (?,?,CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE saved_at = COALESCE(saved_at, CURRENT_TIMESTAMP)`,
    [memberId, code],
  );
}

export async function unsave(memberId: number, code: string): Promise<void> {
  await exec(pool, 'UPDATE member_course_state SET saved_at = NULL WHERE member_id = ? AND course_code = ?', [memberId, code]);
}

/** 삭제할 수 없는 사유. 없으면 null (FR-275) */
export async function deleteBlockedReason(course: { course_code: string; status: string }): Promise<{ code: string; reason: string; howTo: string } | null> {
  if (course.status === 'in_use') {
    return { code: 'COURSE_IN_USE', reason: '이용 중인 코스는 삭제할 수 없어요', howTo: '이용을 마친 뒤(이용 완료) 삭제해 주세요' };
  }
  const r = await one<{ n: number }>(
    pool,
    `SELECT COUNT(*) AS n FROM reservation rv JOIN course_spot s ON s.spot_id = rv.spot_id JOIN course c ON c.course_id = s.course_id
      WHERE c.course_code = ? AND rv.status IN ('pending', 'waiting', 'confirmed')`,
    [course.course_code],
  );
  if (Number(r?.n ?? 0) > 0) {
    return { code: 'RESERVATION_REMAINS', reason: '예약이 남아 있는 코스는 삭제할 수 없어요', howTo: '코스의 예약을 먼저 취소해 주세요' };
  }
  return null;
}

export async function remove(memberId: number, course: { course_code: string; status: string }): Promise<void> {
  const blocked = await deleteBlockedReason(course);
  if (blocked) throw new ConflictError(blocked.code, blocked.reason, { howTo: blocked.howTo });
  await exec(
    pool,
    `INSERT INTO member_course_state (member_id, course_code, saved_at, deleted_at) VALUES (?,?,NULL,CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE saved_at = NULL, deleted_at = CURRENT_TIMESTAMP`,
    [memberId, course.course_code],
  );
}
