import { query, exec, type Db } from '../../db/pool.js';
import { hasConsent } from '../auth/consent.js';
import { FOOD_CODES } from '../courses/catalog.js';

/** 취향 가중치 학습 규칙. 값은 recommendation 어댑터의 prefs 점수 척도(기본 1.0, 명시 선호 +1.5)에 맞춘다. */
export const LEARNING = {
  base: 1.0,
  step: 0.2, // 평점이 3점에서 1점 멀어질 때마다 가중치가 움직이는 폭
  min: 0,
  max: 3,
  gapMinReviews: 2, // FR-065: 차이가 "반복"되었다고 보는 최소 평가 수
  lowAvg: 2.5,
  highAvg: 4,
  correctedLow: 0.5,
  correctedHigh: 1.5,
};

const clamp = (n: number) => Math.min(LEARNING.max, Math.max(LEARNING.min, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
export const prefCategoryOf = (code: string) => ((FOOD_CODES as readonly string[]).includes(code) ? 'food' : 'activity');

/**
 * FR-064, FR-065: 정상 평가 하나를 취향 프로필에 반영한다. v_place_rating은 정상 평가만 집계하는 뷰라서
 * 평가 상태가 normal이 되면 장소 평점은 자동으로 갱신되고, 여기서는 user_pref_weight만 다룬다.
 *
 * 1) 이번 코스에서 평가한 업종별 평균 평점에 따라 가중치를 (평균 - 3) * step 만큼 움직인다.
 * 2) 명시한 선호(요청한 취향)와 실제 평가가 반복해서 어긋나면 실제 평가를 기준으로 보정한다.
 *    - 선호했지만 평균 2.5점 이하(평가 2건 이상): 가중치를 0.5 이하로
 *    - 선호하지 않았지만 평균 4점 이상(평가 2건 이상): 가중치를 1.5 이상으로
 * 취향 프로필 저장에는 동의(preference)가 필요하다 (FR-003). 동의가 없으면 아무것도 저장하지 않는다.
 */
/** 2차 R2-9 (FR-291): 적용 전후 가중치를 비교한 취향 변화. 학습 규칙과 값은 1차 그대로다. */
export interface TasteChange {
  prefCategory: 'food' | 'activity';
  prefCode: string;
  direction: 'up' | 'down';
  before: number;
  after: number;
}

export async function applyNormalReview(memberId: number, courseId: number, db: Db): Promise<{ updated: string[]; changes: TasteChange[] }> {
  if (!(await hasConsent(memberId, 'preference', db))) return { updated: [], changes: [] };

  const thisCourse = await query<{ code: string; avg: number }>(
    db,
    `SELECT p.category AS code, AVG(sr.rating) AS avg
       FROM spot_review sr JOIN place p ON p.place_id = sr.place_id
      WHERE sr.member_id = ? AND sr.course_id = ? AND sr.review_status = 'normal'
      GROUP BY p.category`,
    [memberId, courseId],
  );
  if (!thisCourse.length) return { updated: [], changes: [] };

  const history = await query<{ code: string; n: number; avg: number }>(
    db,
    `SELECT p.category AS code, COUNT(*) AS n, AVG(sr.rating) AS avg
       FROM spot_review sr JOIN place p ON p.place_id = sr.place_id
      WHERE sr.member_id = ? AND sr.review_status = 'normal'
      GROUP BY p.category`,
    [memberId],
  );
  const hist = new Map(history.map((h) => [h.code, h]));
  const explicit = new Set(
    (
      await query<{ pref_code: string }>(
        db,
        `SELECT DISTINCT rp.pref_code FROM request_preference rp JOIN course_request cr ON cr.request_id = rp.request_id WHERE cr.member_id = ?`,
        [memberId],
      )
    ).map((r) => r.pref_code),
  );
  const current = new Map(
    (await query<{ pref_code: string; weight: number }>(db, 'SELECT pref_code, weight FROM user_pref_weight WHERE member_id = ?', [memberId])).map((r) => [
      r.pref_code,
      Number(r.weight),
    ]),
  );

  const updated: string[] = [];
  const changes: TasteChange[] = [];
  for (const row of thisCourse) {
    const before = round2(current.get(row.code) ?? LEARNING.base);
    let w = (current.get(row.code) ?? LEARNING.base) + (Number(row.avg) - 3) * LEARNING.step;
    const h = hist.get(row.code);
    if (h && Number(h.n) >= LEARNING.gapMinReviews) {
      if (explicit.has(row.code) && Number(h.avg) <= LEARNING.lowAvg) w = Math.min(w, LEARNING.correctedLow);
      else if (!explicit.has(row.code) && Number(h.avg) >= LEARNING.highAvg) w = Math.max(w, LEARNING.correctedHigh);
    }
    w = round2(clamp(w));
    await exec(
      db,
      `INSERT INTO user_pref_weight (member_id, pref_category, pref_code, weight, updated_at)
       VALUES (?,?,?,?,CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE weight = VALUES(weight), updated_at = CURRENT_TIMESTAMP`,
      [memberId, prefCategoryOf(row.code), row.code, w],
    );
    updated.push(row.code);
    if (w !== before) changes.push({ prefCategory: prefCategoryOf(row.code) as TasteChange['prefCategory'], prefCode: row.code, direction: w > before ? 'up' : 'down', before, after: w });
  }
  return { updated, changes };
}
