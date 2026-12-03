import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { loadCourseContext, nowKst, dateOnly } from './context.js';

/**
 * FR-036: 코스 수정 가능 여부를 한 곳에서 판정한다.
 * - active, in_use만 허용한다. completed와 그 밖의 상태는 409.
 * - 방문일이 지난 코스는 수정할 수 없다.
 * - 방문일 당일이면 시작 시각이 지난 구간은 바꿀 수 없다 (409 SPOT_ALREADY_PASSED).
 */
export async function assertModifiable(
  course: { course_id: number; status: string; visit_date: string | Date },
  spotId?: number | null,
  now: Date = new Date(),
): Promise<void> {
  if (course.status === 'completed') throw new ConflictError('COURSE_COMPLETED', '이용이 끝난 코스는 수정할 수 없습니다');
  if (!['active', 'in_use'].includes(course.status)) throw new ConflictError('NOT_MODIFIABLE', '확인 가능한 코스만 수정할 수 있습니다');
  const t = nowKst(now);
  const visit = dateOnly(course.visit_date);
  if (visit < t.date) throw new ConflictError('VISIT_DATE_PASSED', '방문일이 지난 코스는 수정할 수 없습니다');
  if (spotId == null) return;
  const ctx = await loadCourseContext(course.course_id);
  const idx = ctx.spots.findIndex((s) => s.spot_id === spotId);
  if (idx < 0) throw new NotFoundError('구간을 찾을 수 없습니다');
  if (visit === t.date && ctx.plan.spots[idx].startMin <= t.minutes) {
    throw new ConflictError('SPOT_ALREADY_PASSED', '이미 지난 구간입니다');
  }
}

/** 방문일 당일 기준으로 이미 시작한 구간의 개수(앞에서부터). 방문일이 아니면 0 */
export function passedPrefixCount(visitDate: string, startMins: number[], now: Date = new Date()): number {
  const t = nowKst(now);
  if (dateOnly(visitDate) !== t.date) return 0;
  let n = 0;
  while (n < startMins.length && startMins[n] <= t.minutes) n += 1;
  return n;
}
