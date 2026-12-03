import { pool, query } from '../../db/pool.js';
import { ConflictError } from '../../lib/errors.js';
import { toHHMM, toMin } from '../../lib/time.js';
import { computeLegs, placeSummary, spotFor, staleCutoff, timePlan, type Plan, type PlaceInfo, type PlanLeg, type PlanSpot } from './planner.js';
import { detailOf } from './courses.routes.js';
import type { CourseContext } from './context.js';

/** 한 곳을 바꾼(또는 빼거나 자유시간으로 돌린) 가상 코스. 저장하지 않는다. */
export interface Replan {
  spots: PlanSpot[];
  /** 새 spot별 기준 버전의 spot_id. 새로 들어온 구간은 null */
  origin: (number | null)[];
  legs: PlanLeg[];
  plan: Plan;
  places: Map<number, PlaceInfo>;
  overBudgetBy: number;
}

/** 새 spot 목록의 이동·시각·비용을 다시 계산한다 (FR-031). 영업시간 위반은 plan.issues에 담긴다. */
export async function replan(ctx: CourseContext, spots: PlanSpot[], origin: (number | null)[], extra: PlaceInfo[] = []): Promise<Replan> {
  const places = new Map(ctx.places);
  for (const p of extra) places.set(p.placeId, p);
  let legs: PlanLeg[];
  try {
    legs = await computeLegs(spots, places, ctx.req.transport);
  } catch {
    throw new ConflictError('ROUTING_UNAVAILABLE', '이동 정보를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요');
  }
  const plan = timePlan(spots, legs, places, ctx.timeFrom, ctx.timeTo);
  return { spots, origin, legs, plan, places, overBudgetBy: Math.max(0, plan.totalCost - ctx.budgetTotal) };
}

/** index번째 구간을 다른 장소로 바꾼 가상 코스 */
export function swapPlan(ctx: CourseContext, index: number, place: PlaceInfo) {
  const spots = ctx.planSpots.map((s, i) => (i === index ? spotFor(place, ctx.partySize) : s));
  const origin = ctx.spots.map((s, i) => (i === index ? null : s.spot_id));
  return replan(ctx, spots, origin, [place]);
}

/** index번째 구간을 건너뛴 가상 코스. 시간 위반은 사용자의 명시적 선택이므로 막지 않는다. */
export function skipPlan(ctx: CourseContext, index: number) {
  return replan(
    ctx,
    ctx.planSpots.filter((_, i) => i !== index),
    ctx.spots.filter((_, i) => i !== index).map((s) => s.spot_id),
  );
}

/** index번째 구간을 자유시간으로 바꾼 가상 코스. 체류 시간은 유지한다. */
export function freeTimePlan(ctx: CourseContext, index: number) {
  const spots = ctx.planSpots.map((s, i): PlanSpot => (i === index ? { spotType: 'free_time', placeId: null, stayMinutes: s.stayMinutes, estimatedCost: 0 } : s));
  return replan(ctx, spots, ctx.spots.map((s) => s.spot_id));
}

export interface Comparison {
  before: any;
  after: any;
  costDiff: number;
  travelDiff: number;
  stayDiff: number;
  overBudgetBy: number;
  reservationConflict: boolean;
  reservationWarnings: string[];
  schedule: { before: { spotId: number; start: string; end: string }[]; after: { spotId: number | null; start: string; end: string }[] };
}

/** FR-031, FR-053: 원본과 변경안의 장소, 비용, 체류, 동선 차이와 예약 영향 */
export async function buildComparison(ctx: CourseContext, r: Replan): Promise<Comparison> {
  const before = await detailOf(ctx.row);
  const cutoff = await staleCutoff();
  const beforeBySpot = new Map<number, any>(before.spots.map((s: any) => [s.spotId, s]));
  const idOf = (i: number) => r.origin[i];
  const after = {
    ...before,
    versionNo: before.versionNo + 1,
    changeReason: null,
    totalCost: r.plan.totalCost,
    budget: { total: ctx.budgetTotal, spent: r.plan.totalCost, remaining: ctx.budgetTotal - r.plan.totalCost, exceeded: r.plan.totalCost > ctx.budgetTotal },
    spots: r.spots.map((s, i) => {
      const p = s.placeId ? r.places.get(s.placeId) ?? null : null;
      const old = idOf(i) != null ? beforeBySpot.get(idOf(i)!) : null;
      return {
        spotId: idOf(i),
        spotType: s.spotType,
        visitOrder: i + 1,
        stayMinutes: s.stayMinutes,
        estimatedCost: s.estimatedCost,
        reservationStatus: old && old.place?.placeId === s.placeId ? old.reservationStatus : 'none',
        place: p ? placeSummary(p, cutoff) : null,
        weatherWarning: !!(before.rainExpected && p?.indoorOutdoor === 'outdoor'),
        closed: false,
      };
    }),
    legs: r.legs.map((l) => ({
      fromSpotId: idOf(l.fromIndex),
      toSpotId: idOf(l.toIndex),
      transport: l.transport,
      travelMinutes: l.travelMinutes,
      distanceKm: l.distanceKm,
      isEstimated: l.isEstimated,
    })),
  };

  // 예약 영향: 사라지는 장소의 예약, 바뀐 도착 시각과 어긋나는 예약 (예약 시각 불일치 경고)
  const resv = await query(
    pool,
    `SELECT r.reservation_id, r.place_id, r.status, r.reserved_time, p.name FROM reservation r
       JOIN course_spot s ON s.spot_id = r.spot_id JOIN place p ON p.place_id = r.place_id
      WHERE s.course_id = ? AND r.status IN ('pending','waiting','confirmed')`,
    [ctx.row.course_id],
  );
  const warnings: string[] = [];
  let conflict = false;
  for (const rv of resv) {
    const ni = r.spots.findIndex((s) => s.placeId === rv.place_id);
    if (ni < 0) {
      conflict = true;
      warnings.push(`${rv.name} 예약이 취소됩니다`);
      continue;
    }
    const reserved = toMin(String(rv.reserved_time).slice(11, 16))!;
    const start = r.plan.spots[ni].startMin;
    if (Math.abs(reserved - start) > 10) {
      conflict = true;
      warnings.push(`${rv.name} 예약 시각(${toHHMM(reserved)})과 바뀐 도착 시각(${toHHMM(start)})이 다릅니다`);
    }
  }
  return {
    before,
    after,
    costDiff: r.plan.totalCost - ctx.plan.totalCost,
    travelDiff: r.plan.totalTravel - ctx.plan.totalTravel,
    stayDiff: r.plan.totalStay - ctx.plan.totalStay,
    overBudgetBy: r.overBudgetBy,
    reservationConflict: conflict,
    reservationWarnings: warnings,
    schedule: {
      before: ctx.plan.spots.map((s, i) => ({ spotId: ctx.spots[i].spot_id, start: toHHMM(s.startMin), end: toHHMM(s.departMin) })),
      after: r.plan.spots.map((s, i) => ({ spotId: idOf(i), start: toHHMM(s.startMin), end: toHHMM(s.departMin) })),
    },
  };
}

/** 저장된 제안 버전(proposed)을 기준 버전과 비교하기 위해 Replan 형태로 옮긴다 */
export function replanOfCourse(base: CourseContext, proposed: CourseContext): Replan {
  const used = new Set<number>();
  const origin = proposed.spots.map((s) => {
    if (!s.place_id) return null;
    const m = base.spots.find((b) => b.place_id === s.place_id && !used.has(b.spot_id));
    if (m) used.add(m.spot_id);
    return m ? m.spot_id : null;
  });
  return {
    spots: proposed.planSpots,
    origin,
    legs: proposed.legs,
    plan: proposed.plan,
    places: new Map([...base.places, ...proposed.places]),
    overBudgetBy: Math.max(0, proposed.plan.totalCost - base.budgetTotal),
  };
}
