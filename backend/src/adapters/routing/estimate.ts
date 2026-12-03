import { haversineKm } from '../../lib/geo.js';
import type { Point, RouteResult, RoutingProvider, Transport } from './types.js';

/** R6: 좌표 거리 × 우회 계수, 수단별 평균 속도. 결과는 "예상"으로 표시한다. */
const DETOUR = 1.3;
const SPEED_KMH: Record<Transport, number> = { walk: 4.5, public_transit: 20, car: 24 };
const OVERHEAD_MIN: Record<Transport, number> = { walk: 0, public_transit: 8, car: 4 };

export class EstimateRouting implements RoutingProvider {
  name = 'estimate';
  async route(from: Point, to: Point, mode: Transport): Promise<RouteResult> {
    const km = haversineKm(from, to) * DETOUR;
    let minutes = (km / SPEED_KMH[mode]) * 60 + OVERHEAD_MIN[mode];
    // 대중교통도 아주 가까우면 걷는다
    if (mode === 'public_transit' && km < 0.8) minutes = (km / SPEED_KMH.walk) * 60;
    // BR-COURSE-01: 자동차는 목적지 주차 불가면 주변 주차와 도보 시간을 더한다
    if (mode === 'car' && to.parking === false) minutes += 10;
    return { minutes: Math.max(1, Math.ceil(minutes)), distanceKm: Math.round(km * 10) / 10, estimated: true };
  }
}
