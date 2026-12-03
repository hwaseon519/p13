import { pool, query, one, type Db } from '../../db/pool.js';
import { getNumberSetting } from '../../db/settings.js';
import { getAdapter } from '../../adapters/index.js';
import type { Candidate } from '../../adapters/recommendation/types.js';
import type { Transport } from '../../adapters/routing/types.js';
import { CATEGORIES, slotOf } from './catalog.js';
import { fitVisit, isVisitValid } from './timeline.js';
import { dayOfWeek, toHHMM, toMin } from '../../lib/time.js';

export interface PlaceInfo extends Candidate {
  address: string;
  phone: string | null;
  bookingAvailable: boolean | null;
  regionCode: string;
  isActive: boolean;
  eventStart: string | null;
  eventEnd: string | null;
  updatedAt: string;
  sourceType: string;
  /** 2차 R2-6 (FR-261~263) */
  photo: { url: string; source: string; license: string } | null;
  weeklyClosedDays: number[];
}

export interface RequestRow {
  request_id: number;
  member_id: number | null;
  guest_token_hash: string | null;
  region_code: string;
  include_nearby: number;
  visit_date: string;
  time_from: string;
  time_to: string;
  budget_type: 'total' | 'per_person';
  budget_amount: number;
  companion_type: string | null;
  party_size: number | null;
  mood: string | null;
  indoor_outdoor_pref: string | null;
  transport: Transport;
}

export const budgetTotalOf = (r: Pick<RequestRow, 'budget_type' | 'budget_amount' | 'party_size'>) =>
  r.budget_type === 'per_person' ? r.budget_amount * (r.party_size ?? 1) : r.budget_amount;

const PLACE_COLS = `p.place_id, p.name, p.category, p.region_code, p.address, p.latitude, p.longitude, p.avg_price,
  p.open_time, p.close_time, p.break_start, p.break_end, p.avg_stay_minutes, p.indoor_outdoor, p.parking_available,
  p.booking_available, p.phone, p.description, p.mood_tags, p.is_active, p.event_start, p.event_end, p.source_type,
  COALESCE(p.updated_at, p.created_at) AS updated_at, r.avg_rating, COALESCE(r.review_count, 0) AS review_count,
  p.photo_url, p.photo_source, p.photo_license,
  (SELECT GROUP_CONCAT(w.day_of_week ORDER BY w.day_of_week) FROM place_weekly_closure w WHERE w.place_id = p.place_id) AS weekly_closed`;

export function toPlaceInfo(row: any): PlaceInfo {
  return {
    placeId: row.place_id,
    name: row.name,
    category: row.category,
    slot: slotOf(row.category),
    indoorOutdoor: row.indoor_outdoor,
    lat: Number(row.latitude),
    lng: Number(row.longitude),
    avgPrice: Number(row.avg_price ?? 0),
    rating: row.avg_rating == null ? null : Math.round(Number(row.avg_rating) * 10) / 10,
    reviewCount: Number(row.review_count ?? 0),
    openMin: toMin(row.open_time),
    closeMin: toMin(row.close_time),
    breakStartMin: toMin(row.break_start),
    breakEndMin: toMin(row.break_end),
    stayMinutes: row.avg_stay_minutes ?? CATEGORIES[row.category]?.defaultStay ?? 60,
    moodTags: row.mood_tags ? String(row.mood_tags).split(',').filter(Boolean) : [],
    parking: row.parking_available == null ? null : !!row.parking_available,
    description: row.description ?? null,
    address: row.address,
    phone: row.phone ?? null,
    bookingAvailable: row.booking_available == null ? null : !!row.booking_available,
    regionCode: row.region_code,
    isActive: !!row.is_active,
    eventStart: row.event_start ?? null,
    eventEnd: row.event_end ?? null,
    updatedAt: row.updated_at,
    sourceType: row.source_type,
    photo: row.photo_url ? { url: row.photo_url, source: row.photo_source, license: row.photo_license } : null,
    weeklyClosedDays: row.weekly_closed ? String(row.weekly_closed).split(',').map(Number) : [],
  };
}

export async function regionScope(regionCode: string, includeNearby: boolean, db: Db = pool): Promise<string[]> {
  if (!includeNearby) return [regionCode];
  const rows = await query<{ adjacent_code: string }>(db, 'SELECT adjacent_code FROM region_adjacent WHERE region_code = ?', [regionCode]);
  return [regionCode, ...rows.map((r) => r.adjacent_code)];
}

/**
 * FR-018: 방문일에 이용할 수 있는 장소만 후보로 둔다.
 * 비활성, 정기 휴무 요일, 임시휴무 날짜, 행사 기간 밖, 시간대와 영업시간이 겹치지 않는 장소를 뺀다.
 */
export async function loadCandidates(
  args: { regionCodes: string[]; date: string; timeFrom: number; timeTo: number },
  db: Db = pool,
): Promise<PlaceInfo[]> {
  const rows = await query(
    db,
    `SELECT ${PLACE_COLS}
       FROM place p
       LEFT JOIN v_place_rating r ON r.place_id = p.place_id
      WHERE p.region_code IN (?)
        AND p.is_active = TRUE
        AND (p.event_start IS NULL OR p.event_start <= ?)
        AND (p.event_end IS NULL OR p.event_end >= ?)
        AND NOT EXISTS (SELECT 1 FROM place_weekly_closure w WHERE w.place_id = p.place_id AND w.day_of_week = ?)
        AND NOT EXISTS (SELECT 1 FROM place_temp_closure t WHERE t.place_id = p.place_id AND t.closure_date = ?)
        AND (p.open_time IS NULL OR (p.open_time < ? AND p.close_time > ?))`,
    [args.regionCodes, args.date, args.date, dayOfWeek(args.date), args.date, toHHMM(args.timeTo), toHHMM(args.timeFrom)],
  );
  return rows.map(toPlaceInfo);
}

export async function loadPlaces(ids: number[], db: Db = pool): Promise<Map<number, PlaceInfo>> {
  const m = new Map<number, PlaceInfo>();
  if (!ids.length) return m;
  const rows = await query(db, `SELECT ${PLACE_COLS} FROM place p LEFT JOIN v_place_rating r ON r.place_id = p.place_id WHERE p.place_id IN (?)`, [
    ids,
  ]);
  for (const r of rows) m.set(r.place_id, toPlaceInfo(r));
  return m;
}

/** 특정 날짜에 장소가 문을 닫았는지 (임시휴무·정기휴무·비활성·행사 기간 밖) */
export async function closedPlaceIds(ids: number[], date: string, db: Db = pool): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await query<{ place_id: number }>(
    db,
    `SELECT p.place_id FROM place p
      WHERE p.place_id IN (?)
        AND (p.is_active = FALSE
             OR (p.event_end IS NOT NULL AND p.event_end < ?)
             OR (p.event_start IS NOT NULL AND p.event_start > ?)
             OR EXISTS (SELECT 1 FROM place_weekly_closure w WHERE w.place_id = p.place_id AND w.day_of_week = ?)
             OR EXISTS (SELECT 1 FROM place_temp_closure t WHERE t.place_id = p.place_id AND t.closure_date = ?))`,
    [ids, date, date, dayOfWeek(date), date],
  );
  return new Set(rows.map((r) => r.place_id));
}

export interface PlanSpot {
  spotType: 'place' | 'free_time';
  placeId: number | null;
  stayMinutes: number;
  estimatedCost: number;
}
export interface PlanLeg {
  fromIndex: number;
  toIndex: number;
  transport: Transport;
  travelMinutes: number;
  distanceKm: number;
  isEstimated: boolean;
}
export interface TimedSpot extends PlanSpot {
  arriveMin: number;
  startMin: number;
  departMin: number;
}
export interface Plan {
  spots: TimedSpot[];
  legs: PlanLeg[];
  totalCost: number;
  totalTravel: number;
  totalStay: number;
  endMin: number;
  issues: string[];
}

/** 같은 위치로 보는 기준점: free_time은 직전(없으면 다음) 장소 위치 */
function anchorOf(spots: PlanSpot[], i: number, places: Map<number, PlaceInfo>): PlaceInfo | null {
  for (let k = i; k >= 0; k--) if (spots[k].placeId) return places.get(spots[k].placeId!) ?? null;
  for (let k = i + 1; k < spots.length; k++) if (spots[k].placeId) return places.get(spots[k].placeId!) ?? null;
  return null;
}

/** 순서가 정해진 장소 목록의 이동 구간을 계산한다 (FR-015). 실패는 호출자에서 G1로 처리한다. */
export async function computeLegs(spots: PlanSpot[], places: Map<number, PlaceInfo>, transport: Transport): Promise<PlanLeg[]> {
  const routing = getAdapter('routing');
  const legs: PlanLeg[] = [];
  for (let i = 0; i + 1 < spots.length; i++) {
    const a = anchorOf(spots, i, places);
    const b = anchorOf(spots, i + 1, places);
    if (!a || !b || a.placeId === b.placeId) {
      legs.push({ fromIndex: i, toIndex: i + 1, transport, travelMinutes: 0, distanceKm: 0, isEstimated: true });
      continue;
    }
    const r = await routing.route({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng, parking: b.parking }, transport);
    legs.push({ fromIndex: i, toIndex: i + 1, transport, travelMinutes: r.minutes, distanceKm: r.distanceKm, isEstimated: r.estimated });
  }
  return legs;
}

/**
 * 도착·시작·출발 시각을 계산하고 영업시간·시간대 위반을 issues에 모은다 (서버 재검증, SC-003).
 * 영업 시작 전 도착이면 기다린다.
 */
export function timePlan(spots: PlanSpot[], legs: PlanLeg[], places: Map<number, PlaceInfo>, timeFrom: number, timeTo: number): Plan {
  const issues: string[] = [];
  const timed: TimedSpot[] = [];
  let t = timeFrom;
  spots.forEach((s, i) => {
    const arrive = t + (i > 0 ? legs[i - 1]?.travelMinutes ?? 0 : 0);
    let start = arrive;
    if (s.placeId) {
      const p = places.get(s.placeId);
      if (!p) issues.push(`장소 ${s.placeId}를 찾을 수 없습니다`);
      else {
        const fit = fitVisit(p, arrive, s.stayMinutes, 120);
        start = fit ?? arrive;
        if (fit == null || !isVisitValid(p, start, s.stayMinutes)) issues.push(`${p.name}: 영업시간 밖 방문 (${toHHMM(start)})`);
      }
    }
    const depart = start + s.stayMinutes;
    timed.push({ ...s, arriveMin: arrive, startMin: start, departMin: depart });
    t = depart;
  });
  if (t > timeTo) issues.push(`일정이 종료 시각 ${toHHMM(timeTo)}을 넘깁니다 (${toHHMM(t)})`);
  return {
    spots: timed,
    legs,
    totalCost: spots.reduce((a, s) => a + s.estimatedCost, 0),
    totalTravel: legs.reduce((a, l) => a + l.travelMinutes, 0),
    totalStay: spots.reduce((a, s) => a + s.stayMinutes, 0),
    endMin: t,
    issues,
  };
}

/** 2차 R2-5 (FR-251): 계획의 spot별 도착·시작·종료 시각(HH:MM)과 대기 분 */
export function spotTimesOf(plan: Pick<Plan, 'spots'>) {
  return plan.spots.map((s) => ({
    arriveTime: toHHMM(s.arriveMin),
    startTime: toHHMM(s.startMin),
    endTime: toHHMM(s.departMin),
    waitMinutes: s.startMin - s.arriveMin,
  }));
}

/** 장소 목록 → 비용 고정 (1인 가격 × 인원, spec Assumptions 비용 기준) */
export function spotFor(place: PlaceInfo, partySize: number, stay?: number): PlanSpot {
  return {
    spotType: 'place',
    placeId: place.placeId,
    stayMinutes: stay ?? place.stayMinutes,
    estimatedCost: Math.round(place.avgPrice * Math.max(1, partySize)),
  };
}

export async function staleCutoff(): Promise<number> {
  const days = await getNumberSetting('place.stale_days');
  return Date.now() - days * 86400_000;
}

export function placeSummary(p: PlaceInfo, cutoffMs: number, extra: { distanceKm?: number | null; reviewSummary?: string | null } = {}) {
  return {
    placeId: p.placeId,
    name: p.name,
    category: p.category,
    categoryLabel: CATEGORIES[p.category]?.label ?? p.category,
    indoorOutdoor: p.indoorOutdoor,
    address: p.address,
    avgPrice: p.avgPrice,
    avgRating: p.rating,
    reviewCount: p.reviewCount,
    reviewSummary:
      extra.reviewSummary ?? (p.reviewCount > 0 ? `평가 ${p.reviewCount}건 · 평균 ${p.rating?.toFixed(1)}점` : null),
    description: p.description,
    parkingAvailable: p.parking,
    bookingAvailable: p.bookingAvailable,
    phone: p.phone,
    distanceKm: extra.distanceKm ?? null,
    openTime: p.openMin == null ? null : toHHMM(p.openMin),
    closeTime: p.closeMin == null ? null : toHHMM(p.closeMin),
    lat: p.lat,
    lng: p.lng,
    // 2차 R2-6 (FR-262, FR-263): 사진·브레이크·정기 휴무·운영 여부. 값이 없으면 null로 보내고 화면이 "정보 없음"을 표시한다.
    photo: p.photo,
    breakStart: p.breakStartMin == null ? null : toHHMM(p.breakStartMin),
    breakEnd: p.breakEndMin == null ? null : toHHMM(p.breakEndMin),
    weeklyClosedDays: p.weeklyClosedDays,
    active: p.isActive,
    // FR-079: 30일 이상 갱신되지 않은 장소. 차단하지 않고 경고만 한다.
    staleWarning: new Date(p.updatedAt.replace(' ', 'T') + '+09:00').getTime() < cutoffMs,
    // FR-078: 지자체 등록 장소도 광고 표시 없이 같은 형식으로 보낸다.
  };
}

export async function requestById(requestId: number, db: Db = pool): Promise<RequestRow> {
  const r = await one<RequestRow>(db, 'SELECT * FROM course_request WHERE request_id = ?', [requestId]);
  if (!r) throw new Error(`course_request ${requestId} 없음`);
  return r;
}
