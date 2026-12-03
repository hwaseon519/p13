import { pool, query } from '../../db/pool.js';
import { getAdapter } from '../../adapters/index.js';
import { dayOfWeek } from '../../lib/time.js';
import { loadCourseContext, nowKst, type CourseContext } from '../courses/context.js';
import { findExisting, type DisruptionType } from './disruptions.repo.js';
import { precipWord } from '../../adapters/recommendation/rule.js';

export type DetectScope = 'daily' | 'live';

export interface DetectedIssue {
  courseId: number;
  courseCode: string;
  spotId: number;
  placeId: number;
  type: DisruptionType;
  reason: string;
}

/** 교통: 다시 계산한 이동 시간이 저장된 값의 1.5배 이상이고 10분 이상 늘면 급증으로 본다 */
const TRAFFIC_RATIO = 1.5;
const TRAFFIC_MIN_EXTRA = 10;

async function closureReasons(ctx: CourseContext): Promise<Map<number, string>> {
  const ids = ctx.spots.map((s) => s.place_id).filter((x): x is number => !!x);
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const rows = await query(
    pool,
    `SELECT p.place_id, p.name, p.is_active, p.event_start, p.event_end,
            EXISTS (SELECT 1 FROM place_temp_closure t WHERE t.place_id = p.place_id AND t.closure_date = ?) AS temp_closed,
            EXISTS (SELECT 1 FROM place_weekly_closure w WHERE w.place_id = p.place_id AND w.day_of_week = ?) AS weekly_closed
       FROM place p WHERE p.place_id IN (?)`,
    [ctx.visitDate, dayOfWeek(ctx.visitDate), ids],
  );
  for (const r of rows) {
    if (!r.is_active) out.set(r.place_id, `${r.name}이(가) 폐업했거나 운영을 종료했습니다`);
    else if (r.temp_closed) out.set(r.place_id, `${r.name}이(가) 방문일(${ctx.visitDate})에 임시휴무입니다`);
    else if (r.weekly_closed) out.set(r.place_id, `${r.name}이(가) 방문일(${ctx.visitDate})에 정기 휴무입니다`);
    else if (r.event_end && String(r.event_end).slice(0, 10) < ctx.visitDate) out.set(r.place_id, `${r.name} 행사가 방문일 전에 끝납니다`);
    else if (r.event_start && String(r.event_start).slice(0, 10) > ctx.visitDate) out.set(r.place_id, `${r.name} 행사가 방문일에는 시작하지 않습니다`);
  }
  return out;
}

/**
 * FR-050: 확정(in_use) 코스의 변동을 찾는다. 저장은 하지 않고 후보만 돌려준다.
 * - daily: 방문일 전 코스의 영업 상태와 방문일 예보만 본다.
 * - live: 방문일 당일 코스의 날씨·영업·교통·예약을 모두 본다. 이미 시작한 구간은 보지 않는다.
 * 같은 코스·장소·유형의 변동이 이미 있으면 후보에서 뺀다.
 */
export async function detectDisruptions(scope: DetectScope, now: Date = new Date()): Promise<DetectedIssue[]> {
  const t = nowKst(now);
  const courses = await query<{ course_id: number }>(
    pool,
    `SELECT c.course_id FROM v_current_course c JOIN course_request cr ON cr.request_id = c.request_id
      WHERE c.status = 'in_use' AND cr.visit_date ${scope === 'daily' ? '>' : '='} ?`,
    [t.date],
  );
  const weather = getAdapter('weather');
  const forecastCache = new Map<string, string | null>(); // 강수 형태(비·눈·비 또는 눈), 없으면 null
  const issues: DetectedIssue[] = [];

  for (const { course_id } of courses) {
    const ctx = await loadCourseContext(course_id);
    const found: DetectedIssue[] = [];
    const add = (i: number, type: DisruptionType, reason: string) =>
      found.push({ courseId: ctx.row.course_id, courseCode: ctx.row.course_code, spotId: ctx.spots[i].spot_id, placeId: ctx.spots[i].place_id!, type, reason });
    const upcoming = (i: number) => scope === 'daily' || ctx.plan.spots[i].startMin > t.minutes;

    // 영업 상태
    const closed = await closureReasons(ctx);
    ctx.spots.forEach((s, i) => {
      if (s.place_id && upcoming(i) && closed.has(s.place_id)) add(i, 'closure', closed.get(s.place_id)!);
    });

    // 날씨: 방문일 예보가 비이면 실외 장소
    const key = `${ctx.req.region_code}|${ctx.visitDate}`;
    if (!forecastCache.has(key)) {
      try {
        const f = await weather.forecast(ctx.req.region_code, ctx.visitDate);
        // 2차 R2-8 (FR-286): 눈·비와 눈도 날씨 악화로 본다.
        forecastCache.set(key, f.available && f.rain ? precipWord(f.precipType) : null);
      } catch {
        forecastCache.set(key, null); // 조회 실패는 이번 점검에서 건너뛴다
      }
    }
    const word = forecastCache.get(key);
    if (word) {
      ctx.spots.forEach((s, i) => {
        const p = s.place_id ? ctx.places.get(s.place_id) : null;
        if (p && p.indoorOutdoor === 'outdoor' && upcoming(i)) add(i, 'weather', `${p.name}은(는) 실외인데 방문일에 ${word} 예보가 있습니다`);
      });
    }

    if (scope === 'live') {
      // 교통: 구간 이동 시간 급증
      const routing = getAdapter('routing');
      for (let i = 0; i + 1 < ctx.spots.length; i++) {
        const a = ctx.spots[i].place_id ? ctx.places.get(ctx.spots[i].place_id!) : null;
        const b = ctx.spots[i + 1].place_id ? ctx.places.get(ctx.spots[i + 1].place_id!) : null;
        if (!a || !b || !upcoming(i + 1)) continue;
        try {
          const r = await routing.route({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng, parking: b.parking }, ctx.req.transport);
          const old = ctx.legs[i].travelMinutes;
          if (r.minutes >= old * TRAFFIC_RATIO && r.minutes - old >= TRAFFIC_MIN_EXTRA) {
            add(i + 1, 'traffic', `${a.name}에서 ${b.name}까지 이동 시간이 ${old}분에서 ${r.minutes}분으로 늘었습니다`);
          }
        } catch {
          /* 경로 조회 실패는 건너뛴다 */
        }
      }
      // 예약: 외부에서 취소된 예약
      const booking = getAdapter('booking');
      const resv = await query(
        pool,
        `SELECT r.reservation_id, r.spot_id, r.external_booking_id, p.name FROM reservation r
           JOIN course_spot s ON s.spot_id = r.spot_id JOIN place p ON p.place_id = r.place_id
          WHERE s.course_id = ? AND r.status IN ('pending','waiting','confirmed') AND r.external_booking_id IS NOT NULL`,
        [ctx.row.course_id],
      );
      for (const r of resv) {
        const i = ctx.spots.findIndex((s) => s.spot_id === r.spot_id);
        if (i < 0 || !upcoming(i)) continue;
        try {
          if (!(await booking.isActive(r.external_booking_id))) add(i, 'booking', `${r.name} 예약이 취소되었습니다`);
        } catch {
          /* 예약 플랫폼 응답 없음은 건너뛴다 */
        }
      }
    }

    for (const f of found) {
      if (await findExisting(f.courseCode, f.placeId, f.type, false)) continue;
      if (!issues.some((x) => x.courseId === f.courseId && x.placeId === f.placeId && x.type === f.type)) issues.push(f);
    }
  }
  return issues;
}
