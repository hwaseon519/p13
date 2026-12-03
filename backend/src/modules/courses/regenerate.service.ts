import { pool, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getAdapter } from '../../adapters/index.js';
import type { EngineInput } from '../../adapters/recommendation/types.js';
import { g1Block, toGateError } from '../../gates/g1.js';
import { ValidationError } from '../../lib/errors.js';
import { toHHMM, toMin } from '../../lib/time.js';
import { hasConsent } from '../auth/consent.js';
import { insertRequest, type NewRequest } from './generate.service.js';
import { budgetTotalOf, computeLegs, loadCandidates, loadPlaces, regionScope, spotFor, timePlan, type PlaceInfo, type PlanSpot } from './planner.js';
import { loadCourseContext, type CourseRow } from './context.js';
import { passedPrefixCount } from './modify.guard.js';
import { cancelExternal, createNextVersion } from './version.service.js';

export interface RegenerateBody {
  regionCode: string;
  includeNearby: boolean;
  visitDate: string;
  timeFrom: string;
  timeTo: string;
  budgetType: 'total' | 'per_person';
  budgetAmount: number;
  companionType?: string;
  partySize: number;
  preferences: { category: 'food' | 'activity'; code: string }[];
  mood?: string;
  indoorOutdoorPref: 'any' | 'indoor' | 'outdoor';
  transport: 'walk' | 'car' | 'public_transit';
}

/**
 * FR-034, FR-036: 조건을 다시 정해 전체를 새로 만든다. 같은 코드의 새 버전이 되고 이전 버전은 보관된다.
 * 방문일 당일 이용 중이면 이미 시작한 구간은 그대로 두고 남은 구간만 다시 구성한다.
 * 실패하면 G1로 막고 원본 코스는 그대로 둔다 (FR-019).
 */
export async function regenerateCourse(course: CourseRow, body: RegenerateBody, opts: { cancelReservation?: boolean; now?: Date } = {}) {
  const ctx = await loadCourseContext(course.course_id);
  const keptCount = passedPrefixCount(ctx.visitDate, ctx.plan.spots.map((s) => s.startMin), opts.now);
  if (keptCount > 0 && body.visitDate !== ctx.visitDate) {
    throw new ValidationError('이미 시작한 코스는 방문일을 바꿀 수 없습니다', { visitDate: '방문일 당일 코스는 방문일을 바꿀 수 없습니다' });
  }
  const memberId = course.member_id;
  const fail = async (reason: string, kind: 'engine' | 'budget' | 'no_candidate' | 'validation'): Promise<never> => {
    throw toGateError(await g1Block({ reason, courseId: course.course_id, memberId, kind }));
  };

  const timeFrom = keptCount > 0 ? ctx.timeFrom : toMin(body.timeFrom)!;
  const timeTo = toMin(body.timeTo)!;
  const keptSpots: PlanSpot[] = ctx.planSpots.slice(0, keptCount);
  const keptCost = keptSpots.reduce((a, s) => a + s.estimatedCost, 0);
  const windowFrom = keptCount > 0 ? ctx.plan.spots[keptCount - 1].departMin : timeFrom;
  const partySize = body.partySize;
  const budget = budgetTotalOf({ budget_type: body.budgetType, budget_amount: body.budgetAmount, party_size: body.partySize });
  if (keptCost > budget) await fail('이미 지난 구간의 비용이 새 예산을 넘어 남은 구간을 만들 수 없습니다', 'budget');

  let weatherApplied = false;
  let rain = false;
  let rainFrom: number | null = null;
  let precipType: 'none' | 'rain' | 'snow' | 'mixed' | null = null;
  let precipPart: string | null = null;
  try {
    const f = await getAdapter('weather').forecast(body.regionCode, body.visitDate);
    weatherApplied = f.available;
    rain = f.available && f.rain;
    rainFrom = f.available ? f.rainFromMinute : null;
    precipType = f.available ? f.precipType ?? (f.rain ? 'rain' : 'none') : null;
    precipPart = f.available ? f.part ?? null : null;
  } catch {
    // 2차 R2-8 (FR-285): 날씨 장애는 반영 없이 진행한다
    weatherApplied = false;
  }

  const keptPlaceIds = new Set(keptSpots.map((s) => s.placeId).filter((x): x is number => !!x));
  const scope = await regionScope(body.regionCode, body.includeNearby);
  const candidates = (await loadCandidates({ regionCodes: scope, date: body.visitDate, timeFrom: windowFrom, timeTo })).filter((c) => !keptPlaceIds.has(c.placeId));

  const prefs: Record<string, number> = {};
  if (memberId) {
    const rows = await query<{ pref_code: string; weight: number }>(pool, 'SELECT pref_code, weight FROM user_pref_weight WHERE member_id = ?', [memberId]);
    for (const r of rows) prefs[r.pref_code] = Number(r.weight);
  }
  for (const p of body.preferences) prefs[p.code] = (prefs[p.code] ?? 0) + 1.5;
  const routing = getAdapter('routing');
  const input: EngineInput = {
    candidates,
    timeFrom: windowFrom,
    timeTo,
    budgetTotal: budget - keptCost,
    partySize,
    transport: body.transport,
    prefs,
    mood: body.mood ?? null,
    indoorOutdoorPref: body.indoorOutdoorPref,
    rain,
    rainFromMinute: rainFrom,
    precipType: precipType ?? 'none',
    recentPlaceIds: new Set<number>(),
    seed: (course.course_id * 2654435761 + Date.now()) % 2 ** 31,
    travel: async (a, b) => (await routing.route({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng, parking: b.parking }, body.transport)).minutes,
  };
  let result;
  try {
    result = await getAdapter('recommendation').recommend(input);
  } catch {
    return fail('추천 엔진 응답에 실패했습니다', 'engine');
  }
  if (!result.ok) return fail(result.reason, result.kind);
  const byId = new Map(candidates.map((c) => [c.placeId, c]));
  if (!result.spots.every((s) => byId.has(s.placeId))) return fail('추천 결과에 후보 밖 장소가 포함되어 중단했습니다', 'validation');

  const fresh = await loadPlaces(result.spots.map((s) => s.placeId));
  const places = new Map<number, PlaceInfo>([...ctx.places, ...fresh]);
  const spots: PlanSpot[] = [...keptSpots, ...result.spots.map((s) => spotFor(fresh.get(s.placeId)!, partySize, s.stayMinutes))];
  let legs;
  try {
    legs = await computeLegs(spots, places, body.transport);
  } catch {
    return fail('이동 정보를 가져오지 못했습니다', 'engine');
  }
  const plan = timePlan(spots, legs, places, timeFrom, timeTo);
  if (plan.totalCost > budget) return fail(`총비용 ${plan.totalCost.toLocaleString('ko-KR')}원이 예산 ${budget.toLocaleString('ko-KR')}원을 넘습니다`, 'budget');
  if (plan.issues.length) return fail(plan.issues[0], 'validation');

  const storePrefs = memberId ? await hasConsent(memberId, 'preference') : true;
  const storeCompanion = memberId ? await hasConsent(memberId, 'companion') : true;
  const nr: NewRequest = {
    memberId,
    guestTokenHash: ctx.req.guest_token_hash,
    regionCode: body.regionCode,
    includeNearby: body.includeNearby,
    visitDate: keptCount > 0 ? ctx.visitDate : body.visitDate,
    timeFrom: keptCount > 0 ? String(ctx.req.time_from).slice(0, 5) : body.timeFrom,
    timeTo: body.timeTo,
    budgetType: body.budgetType,
    budgetAmount: body.budgetAmount,
    companionType: body.companionType ?? null,
    partySize,
    preferences: body.preferences,
    mood: body.mood ?? null,
    indoorOutdoorPref: body.indoorOutdoorPref,
    transport: body.transport,
    storePrefs,
    storeCompanion,
  };
  const created = await withTransaction(async (c) => {
    const requestId = await insertRequest(c, nr);
    return createNextVersion(
      {
        baseCourseId: course.course_id,
        spots,
        legs,
        requestId,
        changeReason: keptCount > 0 ? '조건을 다시 정해 남은 구간을 새로 구성' : '조건을 다시 정해 코스를 새로 구성',
        cancelReservations: opts.cancelReservation,
        engine: getAdapter('recommendation').name,
        weatherApplied,
        rainExpected: rain,
        rationale: result.rationale.join('\n'),
        precip: {
          type: precipType,
          from: rain && rainFrom != null ? toHHMM(rainFrom) : null,
          part: rain ? precipPart ?? (rainFrom === 0 ? 'allday' : rainFrom != null && rainFrom >= 720 ? 'pm' : null) : null,
        },
      },
      c,
    );
  });
  await cancelExternal(created.externalIds);
  return created;
}
