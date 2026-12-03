import { pool, one, query, exec, type Db } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { LEARNING } from '../reviews/learning.js';
import { labelOf } from './catalog.js';
import { getAdapter } from '../../adapters/index.js';
import type { EngineInput } from '../../adapters/recommendation/types.js';
import { g1Block } from '../../gates/g1.js';
import { toHHMM, toMin } from '../../lib/time.js';
import {
  budgetTotalOf,
  computeLegs,
  loadCandidates,
  loadPlaces,
  regionScope,
  requestById,
  spotFor,
  timePlan,
  spotTimesOf,
  type RequestRow,
} from './planner.js';

export interface NewRequest {
  memberId: number | null;
  guestTokenHash: string | null;
  regionCode: string;
  includeNearby: boolean;
  visitDate: string;
  timeFrom: string;
  timeTo: string;
  budgetType: 'total' | 'per_person';
  budgetAmount: number;
  companionType: string | null;
  partySize: number;
  preferences: { category: 'food' | 'activity'; code: string }[];
  mood: string | null;
  indoorOutdoorPref: 'any' | 'indoor' | 'outdoor';
  transport: 'walk' | 'car' | 'public_transit';
  storePrefs: boolean;
  storeCompanion: boolean;
}

/** course_request와 요청 취향을 저장한다. 동의가 없는 항목은 저장하지 않는다 (FR-003). */
export async function insertRequest(c: Db, r: NewRequest): Promise<number> {
  const res = await exec(
    c,
    `INSERT INTO course_request (member_id, guest_token_hash, region_code, include_nearby, visit_date, time_from, time_to,
        budget_type, budget_amount, companion_type, party_size, mood, indoor_outdoor_pref, transport, consented_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`,
    [
      r.memberId,
      r.memberId ? null : r.guestTokenHash,
      r.regionCode,
      r.includeNearby,
      r.visitDate,
      r.timeFrom,
      r.timeTo,
      r.budgetType,
      r.budgetAmount,
      r.storeCompanion ? r.companionType : null,
      r.partySize,
      r.storePrefs ? r.mood : null,
      r.indoorOutdoorPref,
      r.transport,
    ],
  );
  if (r.storePrefs) {
    for (const p of r.preferences) {
      await exec(c, 'INSERT INTO request_preference (request_id, pref_category, pref_code) VALUES (?,?,?)', [res.insertId, p.category, p.code]);
    }
  }
  return res.insertId;
}

/** 새 코스 행(생성 중)을 만들고 course_code를 부여한다. */
export async function insertCourseRow(c: Db, requestId: number, memberId: number | null): Promise<{ courseId: number; courseCode: string }> {
  const tmp = `TMP-${Math.random().toString(36).slice(2, 10)}`;
  const res = await exec(c, `INSERT INTO course (course_code, request_id, member_id, version_no, status) VALUES (?,?,?,1,'generating')`, [
    tmp,
    requestId,
    memberId,
  ]);
  const code = `C-${String(res.insertId).padStart(4, '0')}`;
  await exec(c, 'UPDATE course SET course_code = ? WHERE course_id = ?', [code, res.insertId]);
  return { courseId: res.insertId, courseCode: code };
}

async function mergedPrefs(req: RequestRow, pref: { category: string; code: string }[]): Promise<Record<string, number>> {
  const prefs: Record<string, number> = {};
  if (req.member_id) {
    const rows = await query<{ pref_code: string; weight: number }>(pool, 'SELECT pref_code, weight FROM user_pref_weight WHERE member_id = ?', [req.member_id]);
    for (const r of rows) prefs[r.pref_code] = Number(r.weight);
  }
  for (const p of pref) prefs[p.code] = (prefs[p.code] ?? 0) + 1.5;
  return prefs;
}

/** 학습 가중치가 기본값(1.0)보다 높은 업종 */
async function learnedUpCategories(memberId: number | null): Promise<Set<string>> {
  if (!memberId) return new Set();
  const rows = await query<{ pref_code: string }>(pool, 'SELECT pref_code FROM user_pref_weight WHERE member_id = ? AND weight > ?', [memberId, LEARNING.base]);
  return new Set(rows.map((r) => r.pref_code));
}

async function recentPlaces(memberId: number | null): Promise<Set<number>> {
  if (!memberId) return new Set();
  const rows = await query<{ place_id: number }>(
    pool,
    `SELECT DISTINCT s.place_id FROM course_spot s JOIN course c ON c.course_id = s.course_id
      WHERE c.member_id = ? AND c.status IN ('in_use','completed') AND s.place_id IS NOT NULL
        AND c.created_at > DATE_SUB(CURRENT_DATE, INTERVAL 45 DAY)`,
    [memberId],
  );
  return new Set(rows.map((r) => r.place_id));
}

async function fail(courseId: number, memberId: number | null, reason: string, kind: 'engine' | 'budget' | 'no_candidate' | 'validation') {
  await g1Block({ reason, courseId, memberId, kind });
  await exec(pool, `UPDATE course SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [
    `[${kind}] ${reason}`.slice(0, 500),
    courseId,
  ]);
}

/**
 * 코스 생성 파이프라인 (R5, R9). 후보를 서버가 거르고 엔진이 고른 뒤 서버가 다시 검증한다.
 * 어떤 단계가 실패해도 예외를 던지지 않고 코스를 failed로 바꾸며 G1을 기록한다 (FR-019).
 */
export async function runGeneration(courseId: number, prefOverride?: { category: string; code: string }[]): Promise<void> {
  let memberId: number | null = null;
  try {
    const course = await one(pool, 'SELECT course_id, request_id, member_id FROM course WHERE course_id = ?', [courseId]);
    if (!course) return;
    memberId = course.member_id;
    const req = await requestById(course.request_id);
    const prefRows = await query<{ pref_category: string; pref_code: string }>(pool, 'SELECT pref_category, pref_code FROM request_preference WHERE request_id = ?', [req.request_id]);
    // 동의가 없어 저장하지 않은 취향도 이번 요청의 계산에는 쓴다 (저장과 사용을 구분, FR-003)
    const prefInput = prefOverride ?? prefRows.map((p) => ({ category: p.pref_category, code: p.pref_code }));

    const timeFrom = toMin(req.time_from)!;
    const timeTo = toMin(req.time_to)!;
    const partySize = req.party_size ?? 1;
    const budget = budgetTotalOf(req);

    // 날씨. 예보가 없으면 반영 없이 진행하고 표시한다.
    // 2차 R2-8 (FR-285): 조회 실패도 G1로 막지 않고 날씨 반영 없이 생성한다 (1차 Edge Case 대체, spec 2차 Assumptions).
    let weatherApplied = false;
    let rain = false;
    let rainFrom: number | null = null;
    let precipType: 'none' | 'rain' | 'snow' | 'mixed' | null = null;
    let precipPart: string | null = null;
    try {
      const f = await getAdapter('weather').forecast(req.region_code, req.visit_date);
      weatherApplied = f.available;
      rain = f.available && f.rain;
      rainFrom = f.available ? f.rainFromMinute : null;
      precipType = f.available ? f.precipType ?? (f.rain ? 'rain' : 'none') : null;
      precipPart = f.available ? f.part ?? null : null;
    } catch (e) {
      weatherApplied = false;
    }

    const scope = await regionScope(req.region_code, !!req.include_nearby);
    const candidates = await loadCandidates({ regionCodes: scope, date: req.visit_date, timeFrom, timeTo });
    const routing = getAdapter('routing');
    const input: EngineInput = {
      candidates,
      timeFrom,
      timeTo,
      budgetTotal: budget,
      partySize,
      transport: req.transport,
      prefs: await mergedPrefs(req, prefInput),
      mood: req.mood,
      indoorOutdoorPref: (req.indoor_outdoor_pref as any) ?? 'any',
      rain,
      rainFromMinute: rainFrom,
      precipType: precipType ?? 'none',
      recentPlaceIds: await recentPlaces(memberId),
      seed: (courseId * 2654435761 + Date.now()) % 2 ** 31,
      travel: async (a, b) => (await routing.route({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng, parking: b.parking }, req.transport)).minutes,
    };

    let result;
    try {
      result = await getAdapter('recommendation').recommend(input);
    } catch (e) {
      return fail(courseId, memberId, '추천 엔진 응답에 실패했습니다', 'engine');
    }
    if (!result.ok) return fail(courseId, memberId, result.reason, result.kind === 'engine' ? 'engine' : result.kind);

    // 서버 재검증 (SC-003): 후보 안의 장소인지, 예산, 영업시간·시간대
    const byId = new Map(candidates.map((c) => [c.placeId, c]));
    if (!result.spots.every((s) => byId.has(s.placeId))) return fail(courseId, memberId, '추천 결과에 후보 밖 장소가 포함되어 중단했습니다', 'validation');
    const places = await loadPlaces(result.spots.map((s) => s.placeId));
    const planSpots = result.spots.map((s) => spotFor(places.get(s.placeId)!, partySize, s.stayMinutes));
    let legs;
    try {
      legs = await computeLegs(planSpots, places, req.transport);
    } catch {
      return fail(courseId, memberId, '이동 정보를 가져오지 못했습니다', 'engine');
    }
    const plan = timePlan(planSpots, legs, places, timeFrom, timeTo);
    if (plan.totalCost > budget) return fail(courseId, memberId, `총비용 ${plan.totalCost.toLocaleString('ko-KR')}원이 예산 ${budget.toLocaleString('ko-KR')}원을 넘습니다`, 'budget');
    if (plan.issues.length) return fail(courseId, memberId, plan.issues[0], 'validation');

    // 2차 R2-9 (FR-293): 학습으로 가중치가 오른 업종이 코스에 들어가면 근거에 알린다 (엔진 종류와 무관).
    const learnedUp = await learnedUpCategories(memberId);
    const pickedLearned = [...new Set(result.spots.map((s) => places.get(s.placeId)!.category))].filter((cat) => learnedUp.has(cat));
    if (pickedLearned.length) result.rationale.push(`이전에 높게 평가한 ${pickedLearned.map(labelOf).join('·')}을(를) 더 넣었어요`);

    const times = spotTimesOf(plan);
    await withTransaction(async (c) => {
      const ids: number[] = [];
      for (let i = 0; i < planSpots.length; i++) {
        const s = planSpots[i];
        const t = times[i]; // 2차 R2-5 (FR-251): 방문 시각 저장
        const r = await exec(c, `INSERT INTO course_spot (course_id, spot_type, place_id, visit_order, stay_minutes, estimated_cost, arrive_time, start_time, end_time) VALUES (?,?,?,?,?,?,?,?,?)`, [
          courseId,
          s.spotType,
          s.placeId,
          i + 1,
          s.stayMinutes,
          s.estimatedCost,
          t.arriveTime,
          t.startTime,
          t.endTime,
        ]);
        ids.push(r.insertId);
      }
      for (const l of legs) {
        await exec(c, `INSERT INTO course_leg (course_id, from_spot_id, to_spot_id, transport, travel_minutes, distance_km, is_estimated) VALUES (?,?,?,?,?,?,?)`, [
          courseId,
          ids[l.fromIndex],
          ids[l.toIndex],
          l.transport,
          l.travelMinutes,
          l.distanceKm,
          l.isEstimated,
        ]);
      }
      await exec(
        c,
        `UPDATE course SET status = 'active', engine = ?, weather_applied = ?, rain_expected = ?, precip_type = ?, precip_from = ?, precip_part = ?,
                rationale = ?, failure_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`,
        [
          getAdapter('recommendation').name,
          weatherApplied,
          rain,
          precipType,
          rain && rainFrom != null ? toHHMM(rainFrom) : null,
          rain ? precipPart ?? (rainFrom === 0 ? 'allday' : rainFrom != null && rainFrom >= 720 ? 'pm' : null) : null,
          result.rationale.join('\n'),
          courseId,
        ],
      );
    });
  } catch (e) {
    console.error('[generate]', e);
    await fail(courseId, memberId, '코스 생성 중 오류가 발생했습니다', 'engine').catch(() => undefined);
  }
}

/** retry: 같은 행을 generating으로 되돌려 다시 실행한다. 이전 spot과 leg는 지운다. */
export async function resetForRetry(courseId: number): Promise<void> {
  await withTransaction(async (c) => {
    await exec(c, 'DELETE FROM course_leg WHERE course_id = ?', [courseId]);
    await exec(c, 'DELETE FROM course_spot WHERE course_id = ?', [courseId]);
    await exec(c, `UPDATE course SET status = 'generating', failure_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [courseId]);
  });
}

/** 서버 시작 시 오래 멈춘 generating을 failed로 정리한다 (R9). */
export async function cleanupStuckGenerating(minutes = 5): Promise<number> {
  const r = await exec(
    pool,
    `UPDATE course SET status = 'failed', failure_reason = '[engine] 생성이 중단되었습니다. 다시 시도해 주세요'
      WHERE status = 'generating' AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)`,
    [minutes],
  );
  return r.affectedRows;
}
