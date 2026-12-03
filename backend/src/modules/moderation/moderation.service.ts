import { withTransaction } from '../../db/tx.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { resolveGate } from '../../gates/record.js';
import { maskEmail } from '../admin/accounts.routes.js';
import { applyNormalReview } from '../reviews/learning.js';
import { setReviewStatus } from '../reviews/reviews.repo.js';
import { notifyAffectedCourses } from '../places/notify-affected.js';
import {
  applyPrice,
  decidePriceLog,
  g3EventForUpdate,
  heldReviewEvents,
  openGateEventsOfLog,
  pendingPriceChanges,
  priceLogForUpdate,
  spotReviewsOf,
} from './moderation.repo.js';

export type Decision = 'approve' | 'reject';
const iso = (d: unknown) => (d == null ? null : String(d).replace(' ', 'T') + '+09:00');

export async function listHeldReviews() {
  const events = await heldReviewEvents();
  return Promise.all(
    events.map(async (e) => ({
      gateEventId: e.event_id as number,
      reason: e.trigger_reason as string,
      reasons: String(e.trigger_reason).split(' | '),
      memberMasked: maskEmail(e.email),
      courseCode: e.course_code as string,
      ratings: (await spotReviewsOf(e.course_id, e.member_id)).map((r) => ({ placeId: r.place_id, placeName: r.place_name, rating: r.rating, comment: r.comment })),
      createdAt: iso(e.created_at),
    })),
  );
}

/** FR-081, FR-083: 반영이면 정상으로 바꾸고 평점·취향에 반영한다. 반려면 어느 쪽에도 반영하지 않는다. */
export async function decideHeldReview(adminId: number, gateEventId: number, decision: Decision, note: string | null): Promise<void> {
  await withTransaction(async (c) => {
    const ev = await g3EventForUpdate(gateEventId, c);
    if (!ev || !ev.course_id) throw new NotFoundError('검수 대상을 찾을 수 없습니다');
    if (ev.status !== 'triggered') throw new ConflictError('ALREADY_DECIDED', '이미 판정한 평가입니다');
    await setReviewStatus(c, ev.course_id, ev.member_id, 'held', decision === 'approve' ? 'normal' : 'rejected');
    if (decision === 'approve') await applyNormalReview(ev.member_id, ev.course_id, c);
    await resolveGate(gateEventId, { resolvedBy: adminId, note, status: decision === 'approve' ? 'resolved' : 'rejected' }, c);
  });
}

export async function listPriceChanges() {
  return (await pendingPriceChanges()).map((r) => ({
    logId: r.log_id as number,
    placeId: r.place_id as number,
    placeName: r.place_name as string,
    fieldName: r.field_name as string,
    oldValue: r.old_value as string | null,
    newValue: r.new_value as string | null,
    changeReason: r.change_reason as string,
    changedAt: iso(r.changed_at),
    reviewStatus: r.review_status as string,
    reviewNote: (r.review_note as string | null) ?? null,
  }));
}

/** FR-082, FR-083: 반영이면 새 가격을 적용하고 변동 알림 대상을 확인한다. 반려면 기존 가격을 유지한다. */
export async function decidePriceChange(adminId: number, logId: number, decision: Decision, note: string | null): Promise<void> {
  await withTransaction(async (c) => {
    const log = await priceLogForUpdate(logId, c);
    if (!log) throw new NotFoundError('검수 대상을 찾을 수 없습니다');
    if (log.review_status !== 'pending') throw new ConflictError('ALREADY_DECIDED', '이미 판정한 변경입니다');
    if (decision === 'approve') {
      if (log.field_name !== 'avg_price') throw new ConflictError('UNSUPPORTED_FIELD', '가격 변경만 검수할 수 있습니다');
      await applyPrice(c, log.place_id, log.new_value);
    }
    await decidePriceLog(c, logId, decision === 'approve' ? 'approved' : 'rejected', adminId, note);
    for (const g of await openGateEventsOfLog(logId, c)) {
      await resolveGate(g.event_id, { resolvedBy: adminId, note, status: decision === 'approve' ? 'resolved' : 'rejected' }, c);
    }
    if (decision === 'approve') {
      await notifyAffectedCourses(log.place_id, [{ field: log.field_name, oldValue: log.old_value, newValue: log.new_value, logId }], c);
    }
  });
}

