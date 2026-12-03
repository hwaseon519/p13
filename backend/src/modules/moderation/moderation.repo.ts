import { pool, one, query, exec, type Db } from '../../db/pool.js';

export const heldReviewEvents = (db: Db = pool) =>
  query(
    db,
    `SELECT ge.event_id, ge.trigger_reason, ge.created_at, ge.member_id, cr.course_review_id, cr.course_id, c.course_code, m.email
       FROM gate_event ge
       JOIN course_review cr ON cr.course_review_id = ge.related_entity_id
       JOIN course c ON c.course_id = cr.course_id
       JOIN member m ON m.member_id = ge.member_id
      WHERE ge.gate_code = 'G3' AND ge.related_entity_type = 'course_review' AND ge.status = 'triggered' AND cr.review_status = 'held'
      ORDER BY ge.created_at, ge.event_id LIMIT 300`,
  );

export const spotReviewsOf = (courseId: number, memberId: number, db: Db = pool) =>
  query(
    db,
    `SELECT sr.place_id, p.name AS place_name, sr.rating, sr.comment FROM spot_review sr JOIN place p ON p.place_id = sr.place_id
      WHERE sr.course_id = ? AND sr.member_id = ? ORDER BY sr.review_id`,
    [courseId, memberId],
  );

export const g3EventForUpdate = (eventId: number, db: Db) =>
  one(
    db,
    `SELECT ge.event_id, ge.status, ge.member_id, cr.course_id, cr.course_review_id
       FROM gate_event ge LEFT JOIN course_review cr ON cr.course_review_id = ge.related_entity_id
      WHERE ge.event_id = ? AND ge.gate_code = 'G3' AND ge.related_entity_type = 'course_review' FOR UPDATE`,
    [eventId],
  );

export const pendingPriceChanges = (db: Db = pool) =>
  query(
    db,
    `SELECT l.log_id, l.place_id, p.name AS place_name, l.field_name, l.old_value, l.new_value, l.change_reason, l.changed_at,
            l.review_status, l.review_note
       FROM place_change_log l JOIN place p ON p.place_id = l.place_id
      WHERE l.review_status = 'pending' ORDER BY l.changed_at, l.log_id LIMIT 300`,
  );

export const priceLogForUpdate = (logId: number, db: Db) =>
  one(db, `SELECT log_id, place_id, field_name, old_value, new_value, review_status FROM place_change_log WHERE log_id = ? FOR UPDATE`, [logId]);

export async function decidePriceLog(db: Db, logId: number, status: 'approved' | 'rejected', reviewerId: number, note: string | null): Promise<void> {
  await exec(db, `UPDATE place_change_log SET review_status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_note = ? WHERE log_id = ?`, [status, reviewerId, note, logId]);
}

export const applyPrice = (db: Db, placeId: number, newValue: string | null) =>
  exec(db, 'UPDATE place SET avg_price = ?, updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [newValue, placeId]);

/** 가격 변경에 연결된 검수 기록(게이트 이벤트)이 있으면 함께 닫는다. */
export const openGateEventsOfLog = (logId: number, db: Db) =>
  query(db, `SELECT event_id FROM gate_event WHERE related_entity_type = 'place_change_log' AND related_entity_id = ? AND status = 'triggered'`, [logId]);
