import type { Point, RouteResult, RoutingProvider, Transport } from './types.js';
import { EstimateRouting } from './estimate.js';

/** R6: 자동차 구간만 카카오모빌리티 길찾기. 그 외 수단은 추정기. 실패는 호출자에서 G1로 처리한다. */
export class KakaoRouting implements RoutingProvider {
  name = 'kakao';
  private fallback = new EstimateRouting();
  constructor(private key: string) {}
  async route(from: Point, to: Point, mode: Transport): Promise<RouteResult> {
    if (mode !== 'car') return this.fallback.route(from, to, mode);
    const url = new URL('https://apis-navi.kakaomobility.com/v1/directions');
    url.searchParams.set('origin', `${from.lng},${from.lat}`);
    url.searchParams.set('destination', `${to.lng},${to.lat}`);
    const r = await fetch(url, { headers: { Authorization: `KakaoAK ${this.key}` }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`kakao directions ${r.status}`);
    const j: any = await r.json();
    const s = j?.routes?.[0]?.summary;
    if (!s) throw new Error('kakao directions: no route');
    return { minutes: Math.ceil(s.duration / 60) + (to.parking === false ? 10 : 0), distanceKm: Math.round(s.distance / 100) / 10, estimated: false };
  }
}
