import { pool, exec, query, one } from '../src/db/pool.js';
import { setConsents, type ConsentType } from '../src/modules/auth/consent.js';
import { futureDate } from './helpers.js';

export interface CourseFixture {
  courseId: number;
  courseCode: string;
  requestId: number;
  spotIds: number[];
  visitDate: string;
}

/** 코스 생성 파이프라인을 거치지 않고 DB에 직접 코스를 만든다. 상태와 장소를 정확히 통제하기 위함이다. */
export async function makeCourseFixture(o: {
  memberId: number;
  regionCode: string;
  placeIds: number[];
  status?: string;
  visitDate?: string;
  /** 완료 시각을 며칠 전으로 맞춘다 (updated_at). */
  completedDaysAgo?: number;
  prefCodes?: { category: 'food' | 'activity'; code: string }[];
  companionType?: string;
}): Promise<CourseFixture> {
  const visitDate = o.visitDate ?? futureDate(3);
  const rq = await exec(
    pool,
    `INSERT INTO course_request (member_id, region_code, visit_date, time_from, time_to, budget_type, budget_amount, companion_type, party_size, mood, transport, consented_at)
     VALUES (?,?,?,'10:00','20:00','total',200000,?,2,'quiet','public_transit',CURRENT_TIMESTAMP)`,
    [o.memberId, o.regionCode, visitDate, o.companionType ?? 'couple'],
  );
  for (const p of o.prefCodes ?? []) await exec(pool, 'INSERT INTO request_preference (request_id, pref_category, pref_code) VALUES (?,?,?)', [rq.insertId, p.category, p.code]);
  const tmp = `TMP-${Math.random().toString(36).slice(2, 10)}`;
  const c = await exec(pool, `INSERT INTO course (course_code, request_id, member_id, version_no, status, rationale) VALUES (?,?,?,1,?, '근거')`, [tmp, rq.insertId, o.memberId, o.status ?? 'in_use']);
  const code = `C-${String(c.insertId).padStart(4, '0')}`;
  await exec(pool, 'UPDATE course SET course_code = ? WHERE course_id = ?', [code, c.insertId]);
  if (o.completedDaysAgo != null) {
    await exec(pool, 'UPDATE course SET updated_at = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY) WHERE course_id = ?', [o.completedDaysAgo, c.insertId]);
  }
  const spotIds: number[] = [];
  for (const [i, placeId] of o.placeIds.entries()) {
    const s = await exec(pool, `INSERT INTO course_spot (course_id, spot_type, place_id, visit_order, stay_minutes, estimated_cost) VALUES (?,?,?,?,60,10000)`, [c.insertId, 'place', placeId, i + 1]);
    spotIds.push(s.insertId);
  }
  return { courseId: c.insertId, courseCode: code, requestId: rq.insertId, spotIds, visitDate };
}

export const grantConsent = (memberId: number, ...types: ConsentType[]) => setConsents(memberId, types.map((type) => ({ type, agreed: true })));

export async function weightOf(memberId: number, code: string): Promise<number | null> {
  const r = await one(pool, 'SELECT weight FROM user_pref_weight WHERE member_id = ? AND pref_code = ?', [memberId, code]);
  return r ? Number(r.weight) : null;
}

export const placeRating = (placeId: number) => one(pool, 'SELECT avg_rating, review_count FROM v_place_rating WHERE place_id = ?', [placeId]);

export const gateEventsOf = (memberId: number, gate: string) => query(pool, 'SELECT * FROM gate_event WHERE member_id = ? AND gate_code = ? ORDER BY event_id', [memberId, gate]);

export const reviewBody = (placeIds: number[], rating: number | number[], comment?: (placeId: number) => string, over: Record<string, unknown> = {}) => ({
  spotReviews: placeIds.map((placeId, i) => ({ placeId, rating: Array.isArray(rating) ? rating[i] : rating, ...(comment ? { comment: comment(placeId) } : {}) })),
  satisfaction: 4,
  routeSatisfaction: 4,
  budgetFit: 4,
  revisitIntent: true,
  ...over,
});

let u = 0;
/** 전역에서 겹치지 않는 후기 문구 (G3 동일 문구 규칙 회피) */
export const uniqueComment = (tag = '후기') => `${tag} ${Date.now()}-${++u}-${Math.random().toString(36).slice(2)}`;
