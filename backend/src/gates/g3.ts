import { pool, one, query, type Db } from '../db/pool.js';
import { getNumberSetting } from '../db/settings.js';
import { GateError, type GateInfo } from './GateError.js';
import { recordGate } from './record.js';

export interface ReviewSubmissionForJudge {
  courseId: number;
  spotReviews: { placeId: number; rating: number; comment?: string | null }[];
}

export type G3Rule = 'burst' | 'duplicate_text' | 'all_one_star';
export interface G3Verdict {
  held: boolean;
  rules: G3Rule[];
  reasons: string[];
}

/** 후기 문구 정규화: 공백을 하나로 줄이고 앞뒤를 자르고 소문자로 바꾼다. 빈 문구는 대상이 아니다. */
export const normalizeComment = (c: string | null | undefined): string => (c ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export const isExtremeRating = (r: number) => r === 1 || r === 5;

/**
 * FR-063: 허위·비정상 패턴 판정. 하나라도 해당하면 보류한다.
 * ① 같은 회원이 burst_hours 안에 극단 별점(1 또는 5)을 burst_count회 이상 제출 (이번 제출분 포함)
 * ② 정규화한 후기 문구가 다른 평가와 동일
 * ③ 이번 제출에서 평가한 모든 장소가 1점
 * 기준값은 app_setting에서 읽는다. 걸린 규칙은 모두 돌려준다.
 */
export async function judgeReview(memberId: number, sub: ReviewSubmissionForJudge, db: Db = pool): Promise<G3Verdict> {
  const burstCount = await getNumberSetting('review.burst_count');
  const burstHours = await getNumberSetting('review.burst_hours');
  const rules: G3Rule[] = [];
  const reasons: string[] = [];

  // ① 극단 별점 반복
  const mine = sub.spotReviews.filter((s) => isExtremeRating(s.rating)).length;
  const prev = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM spot_review
      WHERE member_id = ? AND rating IN (1, 5) AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)`,
    [memberId, Math.round(burstHours * 60)],
  );
  const extremeTotal = Number(prev?.n ?? 0) + mine;
  if (extremeTotal >= burstCount) {
    rules.push('burst');
    reasons.push(`극단 별점 반복: ${burstHours}시간 안에 1점 또는 5점 ${extremeTotal}회 (기준 ${burstCount}회)`);
  }

  // ② 동일 후기 문구
  const texts = [...new Set(sub.spotReviews.map((s) => normalizeComment(s.comment)).filter(Boolean))];
  if (texts.length) {
    const dup = await query<{ t: string }>(
      db,
      `SELECT DISTINCT LOWER(TRIM(REGEXP_REPLACE(comment, '[[:space:]]+', ' '))) AS t
         FROM spot_review
        WHERE comment IS NOT NULL AND comment <> ''
          AND LOWER(TRIM(REGEXP_REPLACE(comment, '[[:space:]]+', ' '))) IN (?)`,
      [texts],
    );
    if (dup.length) {
      rules.push('duplicate_text');
      reasons.push(`동일 후기 문구: 다른 평가와 같은 문구 ${dup.length}건`);
    }
  }

  // ③ 전 장소 1점
  if (sub.spotReviews.length > 0 && sub.spotReviews.every((s) => s.rating === 1)) {
    rules.push('all_one_star');
    reasons.push(`전 장소 1점: 평가한 ${sub.spotReviews.length}곳이 모두 1점`);
  }

  return { held: rules.length > 0, rules, reasons };
}

/** 사용자에게 보이는 보류 안내. 사유는 운영자에게만 보인다 (FR-063). 해제 수단은 없다 (FR-092). */
export const G3_USER_INFO: GateInfo = {
  gate: 'G3',
  reason: '검수 중입니다. 운영자가 확인한 뒤 반영 여부가 결정됩니다',
  releaseActor: 'admin',
  nextActions: ['wait_for_review'],
};

/** 보류 판정을 gate_event로 기록한다. trigger_reason에 걸린 규칙을 모두 남긴다. */
export async function g3Hold(args: { memberId: number; courseReviewId: number; verdict: G3Verdict }, db: Db = pool): Promise<number> {
  return recordGate(
    { gate: 'G3', entityType: 'course_review', entityId: args.courseReviewId, memberId: args.memberId, reason: args.verdict.reasons.join(' | ') },
    db,
  );
}

export const g3Error = (gateEventId?: number) => new GateError(G3_USER_INFO, { gateEventId });
