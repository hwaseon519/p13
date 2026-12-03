import { withTransaction } from '../../db/tx.js';
import { getNumberSetting } from '../../db/settings.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { judgeReview, g3Hold, G3_USER_INFO } from '../../gates/g3.js';
import { loadPlaces, placeSummary, staleCutoff } from '../courses/planner.js';
import { applyNormalReview } from './learning.js';
import { hasConsent } from '../auth/consent.js';
import { labelOf } from '../courses/catalog.js';
import { courseReviewOf, currentCourseOf, insertReview, placeSpotsOf, type NewSpotReview } from './reviews.repo.js';

export interface ReviewInput {
  spotReviews: { placeId: number; rating: number; comment?: string }[];
  satisfaction: number;
  routeSatisfaction: number;
  budgetFit: number;
  revisitIntent: boolean;
}
export interface ReviewResult {
  status: 'normal' | 'held' | 'rejected';
  block: typeof G3_USER_INFO | null;
  /** 2차 R2-9 (FR-291, FR-292): 이번 평가로 바뀐 취향. 보류 평가·미동의면 빈 배열 */
  tasteChanges?: { prefCategory: string; prefCode: string; label: string; direction: 'up' | 'down'; message: string }[];
  learningConsent?: boolean;
}

const toResult = (status: string, extra: Partial<ReviewResult> = {}): ReviewResult => ({
  status: status as ReviewResult['status'],
  block: status === 'held' ? G3_USER_INFO : null,
  ...extra,
});

/** 소유자만 접근한다. 소유자가 아니면 존재 여부를 드러내지 않도록 404 (FR-004). */
async function ownedCompleted(memberId: number, courseCode: string) {
  const c = await currentCourseOf(courseCode);
  if (!c || c.member_id !== memberId) throw new NotFoundError('코스를 찾을 수 없습니다');
  if (c.status !== 'completed') throw new ConflictError('COURSE_NOT_COMPLETED', '이용을 완료한 코스만 평가할 수 있습니다');
  const days = await getNumberSetting('review.window_days');
  const deadline = new Date(c.completed_at.replace(' ', 'T') + '+09:00');
  deadline.setUTCDate(deadline.getUTCDate() + days);
  return { course: c, deadline, expired: deadline.getTime() < Date.now() };
}

export async function getReviewForm(memberId: number, courseCode: string) {
  const { course, deadline, expired } = await ownedCompleted(memberId, courseCode);
  const existing = await courseReviewOf(course.course_id, memberId);
  if (!existing && expired) throw new ConflictError('REVIEW_WINDOW_CLOSED', '평가 가능 기간이 지났습니다');
  const spots = await placeSpotsOf(course.course_id);
  const places = await loadPlaces(spots.map((s) => s.place_id));
  const cutoff = await staleCutoff();
  return {
    spots: spots.map((s) => ({
      spotId: s.spot_id,
      spotType: 'place',
      visitOrder: s.visit_order,
      stayMinutes: s.stay_minutes,
      estimatedCost: Number(s.estimated_cost),
      reservationStatus: s.reservation_status,
      place: places.has(s.place_id) ? placeSummary(places.get(s.place_id)!, cutoff) : null,
    })),
    deadline: deadline.toISOString(),
    result: existing ? toResult(existing.review_status) : null,
  };
}

export async function submitReview(memberId: number, courseCode: string, input: ReviewInput): Promise<ReviewResult> {
  const { course, expired } = await ownedCompleted(memberId, courseCode);
  if (expired) throw new ConflictError('REVIEW_WINDOW_CLOSED', '평가 가능 기간이 지났습니다');
  if (await courseReviewOf(course.course_id, memberId)) throw new ConflictError('REVIEW_DUPLICATE', '이미 평가를 제출한 코스입니다');

  // 방문하지 않은 장소는 목록에서 빼고 제출한다 (FR-061). 코스에 없는 장소와 중복 장소는 거부한다.
  const spots = await placeSpotsOf(course.course_id);
  const allowed = new Set(spots.map((s) => s.place_id as number));
  const seen = new Set<number>();
  for (const s of input.spotReviews) {
    if (!allowed.has(s.placeId)) throw new ValidationError('코스에 없는 장소가 포함되어 있습니다', { spotReviews: '코스에 없는 장소' });
    if (seen.has(s.placeId)) throw new ValidationError('같은 장소를 두 번 평가할 수 없습니다', { spotReviews: '중복 장소' });
    seen.add(s.placeId);
  }
  const spotReviews: NewSpotReview[] = input.spotReviews.map((s) => ({ placeId: s.placeId, rating: s.rating, comment: s.comment?.trim() ? s.comment.trim() : null }));

  try {
    return await withTransaction(async (c) => {
      const verdict = await judgeReview(memberId, { courseId: course.course_id, spotReviews }, c);
      const status = verdict.held ? 'held' : 'normal';
      const reviewId = await insertReview(c, { courseId: course.course_id, memberId, status, spotReviews, ...pick(input) });
      const learningConsent = await hasConsent(memberId, 'preference', c);
      if (verdict.held) {
        await g3Hold({ memberId, courseReviewId: reviewId, verdict }, c);
        return toResult(status, { tasteChanges: [], learningConsent });
      }
      const learned = await applyNormalReview(memberId, course.course_id, c);
      const tasteChanges = learned.changes.map((x) => ({
        prefCategory: x.prefCategory,
        prefCode: x.prefCode,
        label: labelOf(x.prefCode),
        direction: x.direction,
        message: x.direction === 'up' ? `${labelOf(x.prefCode)}을(를) 더 추천할게요` : `${labelOf(x.prefCode)}은(는) 덜 추천할게요`,
      }));
      return toResult(status, { tasteChanges, learningConsent });
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') throw new ConflictError('REVIEW_DUPLICATE', '이미 평가를 제출한 코스입니다');
    throw e;
  }
}

const pick = (i: ReviewInput) => ({ satisfaction: i.satisfaction, routeSatisfaction: i.routeSatisfaction, budgetFit: i.budgetFit, revisitIntent: i.revisitIntent });

