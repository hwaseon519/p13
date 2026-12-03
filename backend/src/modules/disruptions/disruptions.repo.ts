import { pool, exec, one, query, type Db } from '../../db/pool.js';

export type DisruptionType = 'weather' | 'closure' | 'traffic' | 'booking' | 'store_change' | 'user_report';
export type Decision = 'pending' | 'approved' | 'rejected' | 'skipped' | 'freetime' | 'expired';

export interface DisruptionRow {
  disruption_id: number;
  course_id: number;
  disruption_type: DisruptionType;
  affected_spot_id: number | null;
  reason: string;
  suggested_course_id: number | null;
  user_decision: Decision;
  source_log_id: number | null;
  reported_by: number | null;
  expires_at: string | null;
  detected_at: string;
  notified_at: string | null;
  created_at: string;
  decided_at: string | null;
  course_code: string;
  member_id: number | null;
  guest_token_hash: string | null;
  affected_place_id: number | null;
  affected_place_name: string | null;
}

const SELECT = `SELECT d.*, c.course_code, cr.member_id AS member_id, cr.guest_token_hash AS guest_token_hash,
        s.place_id AS affected_place_id, p.name AS affected_place_name
   FROM disruption d
   JOIN course c ON c.course_id = d.course_id
   JOIN course_request cr ON cr.request_id = c.request_id
   LEFT JOIN course_spot s ON s.spot_id = d.affected_spot_id
   LEFT JOIN place p ON p.place_id = s.place_id`;

export async function getDisruption(id: number, db: Db = pool): Promise<DisruptionRow | undefined> {
  return one<DisruptionRow>(db, `${SELECT} WHERE d.disruption_id = ?`, [id]);
}

/** 같은 코스 코드의 모든 버전에 걸친 변동 목록 (최신 순) */
export async function listByCourseCode(courseCode: string, db: Db = pool): Promise<DisruptionRow[]> {
  return query<DisruptionRow>(db, `${SELECT} WHERE c.course_code = ? ORDER BY d.disruption_id DESC LIMIT 100`, [courseCode]);
}

/**
 * 같은 코스·장소·유형의 변동이 이미 있는지. FR-050: 미결정 변동은 중복해서 만들지 않는다.
 * pendingOnly가 아니면 결정이 끝난 변동도 센다(거부한 문제를 5분마다 다시 알리지 않기 위해).
 */
export async function findExisting(courseCode: string, placeId: number, type: DisruptionType, pendingOnly: boolean, db: Db = pool): Promise<DisruptionRow | undefined> {
  return one<DisruptionRow>(
    db,
    `${SELECT} WHERE c.course_code = ? AND s.place_id = ? AND d.disruption_type = ? ${pendingOnly ? `AND d.user_decision = 'pending'` : ''}
      ORDER BY d.disruption_id DESC LIMIT 1`,
    [courseCode, placeId, type],
  );
}

export async function insertDisruption(
  a: { courseId: number; type: DisruptionType; spotId: number | null; reason: string; expiresAt: string | null; reportedBy?: number | null; sourceLogId?: number | null },
  db: Db = pool,
): Promise<number> {
  const r = await exec(
    db,
    `INSERT INTO disruption (course_id, disruption_type, affected_spot_id, reason, expires_at, reported_by, source_log_id)
     VALUES (?,?,?,?,?,?,?)`,
    [a.courseId, a.type, a.spotId, a.reason.slice(0, 500), a.expiresAt, a.reportedBy ?? null, a.sourceLogId ?? null],
  );
  return r.insertId;
}

export const setSuggestion = (id: number, courseId: number | null, db: Db = pool) =>
  exec(db, 'UPDATE disruption SET suggested_course_id = ? WHERE disruption_id = ?', [courseId, id]);

export const markNotified = (id: number, db: Db = pool) => exec(db, 'UPDATE disruption SET notified_at = CURRENT_TIMESTAMP(3) WHERE disruption_id = ?', [id]);

export const setDecision = (id: number, d: Decision, db: Db = pool) =>
  exec(db, `UPDATE disruption SET user_decision = ?, decided_at = CURRENT_TIMESTAMP WHERE disruption_id = ? AND user_decision = 'pending'`, [d, id]);

export const rebase = (id: number, courseId: number, spotId: number | null, db: Db = pool) =>
  exec(db, 'UPDATE disruption SET course_id = ?, affected_spot_id = ?, suggested_course_id = NULL WHERE disruption_id = ?', [courseId, spotId, id]);
