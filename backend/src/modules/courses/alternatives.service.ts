import { CATEGORIES } from './catalog.js';
import { closedPlaceIds, loadCandidates, placeSummary, regionScope, staleCutoff, type PlaceInfo } from './planner.js';
import { fitVisit } from './timeline.js';
import { haversineKm } from '../../lib/geo.js';
import { NotFoundError } from '../../lib/errors.js';
import type { CourseContext } from './context.js';
import { EstimateRouting } from '../../adapters/routing/estimate.js';

const estimate = new EstimateRouting();

export interface AlternativesResult {
  items: (ReturnType<typeof placeSummary> & { estimatedCost: number; costDiff: number; overBudget: boolean; travelDiffMinutes: number })[];
  suggestions: ('expand_region' | 'change_category')[];
}

/**
 * FR-030, FR-033: 같은 시간 슬롯에 들어갈 수 있는 후보를 업종, 가격, 평점, 거리와 함께 돌려준다.
 * 결과가 없으면 인근 지역 확대나 업종 변경을 제안한다.
 */
export async function listAlternatives(
  ctx: CourseContext,
  spotId: number,
  opts: { q?: string; includeNearby?: boolean; category?: string; indoorOnly?: boolean } = {},
): Promise<AlternativesResult> {
  const index = ctx.spots.findIndex((s) => s.spot_id === spotId);
  if (index < 0) throw new NotFoundError('구간을 찾을 수 없습니다');
  const t = ctx.plan.spots[index];
  const nearby = !!opts.includeNearby || !!ctx.req.include_nearby;
  const scope = await regionScope(ctx.req.region_code, nearby);
  const cands = await loadCandidates({ regionCodes: scope, date: ctx.visitDate, timeFrom: t.arriveMin, timeTo: t.departMin });
  const used = new Set(ctx.spots.map((s) => s.place_id).filter(Boolean));
  const closed = await closedPlaceIds(cands.map((c) => c.placeId), ctx.visitDate);
  const here = ctx.spots[index].place_id ? ctx.places.get(ctx.spots[index].place_id!) ?? null : null;
  let base: PlaceInfo | null = here;
  for (let k = index - 1; !base && k >= 0; k--) base = ctx.spots[k].place_id ? ctx.places.get(ctx.spots[k].place_id!) ?? null : null;
  const q = opts.q?.trim().toLowerCase();
  const cutoff = await staleCutoff();
  const oldCost = Number(ctx.spots[index].estimated_cost);

  const filtered = cands.filter((c) => {
    if (used.has(c.placeId) || closed.has(c.placeId)) return false;
    if (opts.category && c.category !== opts.category) return false;
    // 2차 R2-8 (FR-283): 비·눈 시간대 실내 대체 장소 보기
    if (opts.indoorOnly && c.indoorOutdoor === 'outdoor') return false;
    if (fitVisit(c, t.arriveMin, c.stayMinutes, 120) == null) return false;
    if (q) {
      const hay = `${c.name} ${c.address} ${c.category} ${CATEGORIES[c.category]?.label ?? ''} ${c.description ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sameCat = here?.category;
  const sameSlot = here?.slot;
  const rank = (c: PlaceInfo) => (c.category === sameCat ? 0 : c.slot === sameSlot ? 1 : 2);
  const dist = (c: PlaceInfo) => (base ? haversineKm({ lat: base.lat, lng: base.lng }, { lat: c.lat, lng: c.lng }) : 0);
  filtered.sort((a, b) => rank(a) - rank(b) || (b.rating ?? 0) - (a.rating ?? 0) || dist(a) - dist(b) || a.placeId - b.placeId);

  // 2차 R2-4 (FR-242): 앞뒤 장소와의 이동시간 합이 지금보다 얼마나 늘거나 주는지 (목록용 추정치, 같은 추정식으로 비교)
  const neighbor = (from: number, step: number): PlaceInfo | null => {
    for (let k = from; k >= 0 && k < ctx.spots.length; k += step) if (ctx.spots[k].place_id) return ctx.places.get(ctx.spots[k].place_id!) ?? null;
    return null;
  };
  const prev = neighbor(index - 1, -1);
  const next = neighbor(index + 1, 1);
  const mode = ctx.req.transport;
  const travelVia = async (p: { lat: number; lng: number; parking?: boolean | null } | null) => {
    if (!p) return 0;
    let m = 0;
    if (prev) m += (await estimate.route(prev, { lat: p.lat, lng: p.lng, parking: p.parking ?? undefined }, mode)).minutes;
    if (next) m += (await estimate.route({ lat: p.lat, lng: p.lng }, { lat: next.lat, lng: next.lng, parking: next.parking ?? undefined }, mode)).minutes;
    return m;
  };
  const currentTravel = await travelVia(here);

  const top = filtered.slice(0, 30);
  const travel = await Promise.all(top.map((c) => travelVia(c)));
  const items = top.map((c, i) => {
    const est = Math.round(c.avgPrice * Math.max(1, ctx.partySize));
    return {
      travelDiffMinutes: here ? travel[i] - currentTravel : 0,
      ...placeSummary(c, cutoff, { distanceKm: base ? Math.round(dist(c) * 10) / 10 : null }),
      estimatedCost: est,
      costDiff: est - oldCost,
      overBudget: ctx.plan.totalCost - oldCost + est > ctx.budgetTotal,
    };
  });
  const suggestions: AlternativesResult['suggestions'] = [];
  if (!items.length) {
    if (!nearby) suggestions.push('expand_region');
    suggestions.push('change_category');
  }
  return { items, suggestions };
}
