import type { ReviewSubmission } from '@/api/types';

export interface SpotReviewDraft {
  placeId: number;
  visited: boolean;
  rating: number; // 0 = 선택 안 함
  comment: string;
}
export interface ReviewDraft {
  spots: SpotReviewDraft[];
  satisfaction: number;
  routeSatisfaction: number;
  budgetFit: number;
  revisitIntent: boolean | null;
}

export const COMMENT_MAX = 2000;

/** FR-060~061: 방문한 장소는 별점이 필요하고, 방문한 장소가 1곳 이상이어야 한다. */
export function validateReview(d: ReviewDraft): Record<string, string> {
  const e: Record<string, string> = {};
  const visited = d.spots.filter((s) => s.visited);
  if (!visited.length) e.spots = '방문한 장소를 1곳 이상 평가해 주세요';
  for (const s of visited) {
    if (!(s.rating >= 1 && s.rating <= 5)) e[`spot-${s.placeId}`] = '별점을 선택해 주세요';
    if (s.comment.length > COMMENT_MAX) e[`comment-${s.placeId}`] = `후기는 ${COMMENT_MAX}자 이하입니다`;
  }
  if (!(d.satisfaction >= 1)) e.satisfaction = '코스 만족도를 선택해 주세요';
  if (!(d.routeSatisfaction >= 1)) e.routeSatisfaction = '동선 만족도를 선택해 주세요';
  if (!(d.budgetFit >= 1)) e.budgetFit = '예산 적합도를 선택해 주세요';
  if (d.revisitIntent === null) e.revisitIntent = '재방문 의사를 선택해 주세요';
  return e;
}

/** "방문 안 함"으로 표시한 장소는 제외하고 보낸다. 빈 후기는 생략한다. */
export function toSubmission(d: ReviewDraft): ReviewSubmission {
  return {
    spotReviews: d.spots
      .filter((s) => s.visited)
      .map((s) => ({ placeId: s.placeId, rating: s.rating, ...(s.comment.trim() ? { comment: s.comment.trim() } : {}) })),
    satisfaction: d.satisfaction,
    routeSatisfaction: d.routeSatisfaction,
    budgetFit: d.budgetFit,
    revisitIntent: d.revisitIntent === true,
  };
}

export const REVIEW_ERRORS: Record<string, string> = {
  REVIEW_WINDOW_CLOSED: '평가 가능 기간(이용 완료 후 30일)이 지났어요',
  REVIEW_DUPLICATE: '이미 평가를 제출한 코스예요',
  COURSE_NOT_COMPLETED: '이용을 완료한 코스만 평가할 수 있어요',
};
