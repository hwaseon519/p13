import { pool, one, query, type Db } from '../../db/pool.js';
import { toHHMM, toMin } from '../../lib/time.js';
import {
  budgetTotalOf,
  loadPlaces,
  requestById,
  timePlan,
  spotTimesOf,
  type Plan,
  type PlaceInfo,
  type PlanLeg,
  type PlanSpot,
  type RequestRow,
} from './planner.js';

/** KST 기준 날짜와 자정부터의 분 */
export function nowKst(d: Date = new Date()): { date: string; minutes: number; text: string } {
  const k = new Date(d.getTime() + 9 * 3600_000);
  return { date: k.toISOString().slice(0, 10), minutes: k.getUTCHours() * 60 + k.getUTCMinutes(), text: k.toISOString().slice(0, 19).replace('T', ' ') };
}
/** DATETIME 컬럼(KST 문자열)에 넣을 값 */
export const kstDateTime = (date: string, minute: number) => `${date} ${toHHMM(minute)}:00`;
export const dateOnly = (v: unknown) => String(v).slice(0, 10);

export interface CourseRow {
  course_id: number;
  course_code: string;
  request_id: number;
  member_id: number | null;
  version_no: number;
  status: string;
  parent_course_id: number | null;
  change_reason: string | null;
  engine: string;
  weather_applied: number;
  rain_expected: number;
  rationale: string | null;
  guest_token_hash: string | null;
  visit_date: string;
  region_code: string;
  region_name: string;
  [k: string]: any;
}

/** 버전과 상관없이 course_id로 한 행을 읽는다 (detailOf 입력 형식) */
export async function loadCourseRow(courseId: number, db: Db = pool): Promise<CourseRow | undefined> {
  return one<CourseRow>(
    db,
    `SELECT c.*, cr.guest_token_hash, cr.visit_date, cr.region_code, r.name AS region_name
       FROM course c
       JOIN course_request cr ON cr.request_id = c.request_id
       JOIN region r ON r.region_code = cr.region_code
      WHERE c.course_id = ?`,
    [courseId],
  );
}

export interface SpotRow {
  spot_id: number;
  spot_type: 'place' | 'free_time';
  place_id: number | null;
  visit_order: number;
  stay_minutes: number;
  estimated_cost: number;
  reservation_status: string;
}

export interface CourseContext {
  row: CourseRow;
  req: RequestRow;
  visitDate: string;
  timeFrom: number;
  timeTo: number;
  partySize: number;
  budgetTotal: number;
  spots: SpotRow[];
  planSpots: PlanSpot[];
  legs: PlanLeg[];
  places: Map<number, PlaceInfo>;
  plan: Plan;
}

/** 코스 한 버전의 장소·이동·시각을 한 번에 읽는다. 시각은 저장하지 않으므로 요청 시작 시각부터 다시 계산한다. */
export async function loadCourseContext(courseId: number, db: Db = pool): Promise<CourseContext> {
  const row = await loadCourseRow(courseId, db);
  if (!row) throw new Error(`course ${courseId} 없음`);
  const req = await requestById(row.request_id, db);
  const spots = await query<SpotRow>(db, 'SELECT * FROM course_spot WHERE course_id = ? ORDER BY visit_order', [courseId]);
  const legRows = await query(db, 'SELECT * FROM course_leg WHERE course_id = ? ORDER BY leg_id', [courseId]);
  const places = await loadPlaces(spots.map((s) => s.place_id).filter((x): x is number => !!x), db);
  const planSpots: PlanSpot[] = spots.map((s) => ({
    spotType: s.spot_type,
    placeId: s.place_id,
    stayMinutes: s.stay_minutes,
    estimatedCost: Number(s.estimated_cost),
  }));
  const legs: PlanLeg[] = [];
  for (let i = 0; i + 1 < spots.length; i++) {
    const l = legRows.find((x) => x.from_spot_id === spots[i].spot_id && x.to_spot_id === spots[i + 1].spot_id);
    legs.push({
      fromIndex: i,
      toIndex: i + 1,
      transport: l?.transport ?? req.transport,
      travelMinutes: l?.travel_minutes ?? 0,
      distanceKm: Number(l?.distance_km ?? 0),
      isEstimated: l ? !!l.is_estimated : true,
    });
  }
  const timeFrom = toMin(req.time_from)!;
  const timeTo = toMin(req.time_to)!;
  return {
    row,
    req,
    visitDate: dateOnly(row.visit_date),
    timeFrom,
    timeTo,
    partySize: req.party_size ?? 1,
    budgetTotal: budgetTotalOf(req),
    spots,
    planSpots,
    legs,
    places,
    plan: timePlan(planSpots, legs, places, timeFrom, timeTo),
  };
}

/** 코스의 현재 버전 행. 같은 코드의 현재 버전이 아니면 undefined */
export async function currentVersionOf(courseCode: string, db: Db = pool): Promise<CourseRow | undefined> {
  const r = await one<{ course_id: number }>(db, 'SELECT course_id FROM v_current_course WHERE course_code = ?', [courseCode]);
  return r ? loadCourseRow(r.course_id, db) : undefined;
}

/**
 * 2차 R2-5 (FR-251): 코스 한 버전의 방문 시각을 course_spot에 저장한다.
 * 1차와 같은 timePlan 계산을 그대로 쓰므로 화면에 보이던 시각과 저장값이 같다.
 * onlyNull이면 비어 있는 행만 채운다 (기존 데이터 보정용).
 */
export async function persistSpotTimes(courseId: number, db: Db = pool, onlyNull = false): Promise<number> {
  const ctx = await loadCourseContext(courseId, db);
  const times = spotTimesOf(ctx.plan);
  let n = 0;
  for (const [i, s] of ctx.spots.entries()) {
    const t = times[i];
    const r: any = await db.query(
      `UPDATE course_spot SET arrive_time = ?, start_time = ?, end_time = ? WHERE spot_id = ?${onlyNull ? ' AND start_time IS NULL' : ''}`,
      [`${t.arriveTime}:00`, `${t.startTime}:00`, `${t.endTime}:00`, s.spot_id],
    );
    n += Number(r[0]?.affectedRows ?? 0);
  }
  return n;
}
