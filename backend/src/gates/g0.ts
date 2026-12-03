import { pool, one, query } from '../db/pool.js';
import { getNumberSetting } from '../db/settings.js';
import { GateError } from './GateError.js';
import { recordGate } from './record.js';
import { regionScope } from '../modules/courses/planner.js';

export interface Availability {
  regionCode: string;
  activePlaceCount: number;
  threshold: number;
  passed: boolean;
  includeNearby: boolean;
  nearby: { regionCode: string; name: string; activePlaceCount: number }[];
  block: null | { gate: 'G0'; reason: string; releaseActor: 'user'; nextActions: string[] };
}

/** FR-012 G0: 지역의 활성 장소 수가 기준 미만이면 코스 생성을 막는다. */
export async function regionAvailability(regionCode: string, includeNearby: boolean): Promise<Availability | null> {
  // 2차 FR-222·FR-332: 시·도와 비공개 지역은 고를 수 없는 지역으로 다룬다 (1차 "존재하지 않는 지역"과 같은 응답).
  const region = await one(pool, "SELECT region_code, name FROM region WHERE region_code = ? AND level = 'district' AND is_open = TRUE", [regionCode]);
  if (!region) return null;
  const threshold = await getNumberSetting('g0.min_places');
  const scope = await regionScope(regionCode, includeNearby);
  const counts = await query<{ region_code: string; name: string; n: number }>(
    pool,
    `SELECT v.region_code, r.name, v.active_place_count AS n
       FROM v_region_place_count v JOIN region r ON r.region_code = v.region_code
      WHERE v.region_code IN (?)`,
    [scope],
  );
  const total = counts.reduce((a, c) => a + Number(c.n), 0);
  const adj = await query<{ adjacent_code: string }>(pool, 'SELECT adjacent_code FROM region_adjacent WHERE region_code = ?', [regionCode]);
  const nearby = counts
    .filter((c) => c.region_code !== regionCode || false)
    .map((c) => ({ regionCode: c.region_code, name: c.name, activePlaceCount: Number(c.n) }));
  const nearbyAll = adj.length
    ? await query<{ region_code: string; name: string; n: number }>(
        pool,
        `SELECT v.region_code, r.name, v.active_place_count AS n FROM v_region_place_count v JOIN region r ON r.region_code = v.region_code WHERE v.region_code IN (?)`,
        [adj.map((a) => a.adjacent_code)],
      )
    : [];
  const passed = total >= threshold;
  return {
    regionCode,
    activePlaceCount: total,
    threshold,
    passed,
    includeNearby,
    nearby: includeNearby ? nearby : nearbyAll.map((c) => ({ regionCode: c.region_code, name: c.name, activePlaceCount: Number(c.n) })),
    block: passed
      ? null
      : {
          gate: 'G0',
          reason: `${region.name}의 등록 장소가 ${total}곳으로 코스를 만들기에 부족합니다 (기준 ${threshold}곳)`,
          releaseActor: 'user',
          nextActions: ['include_nearby', 'change_region'],
        },
  };
}

export async function assertRegionAvailable(regionCode: string, includeNearby: boolean, memberId?: number | null): Promise<void> {
  const a = await regionAvailability(regionCode, includeNearby);
  if (!a) throw new GateError({ gate: 'G0', reason: '존재하지 않는 지역입니다', releaseActor: 'user', nextActions: ['change_region'] });
  if (a.block) {
    const id = await recordGate({ gate: 'G0', entityType: 'region', memberId: memberId ?? null, reason: a.block.reason });
    throw new GateError(a.block, { gateEventId: id });
  }
}
