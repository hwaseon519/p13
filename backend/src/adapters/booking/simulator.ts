import { randomToken } from '../../lib/crypto.js';
import { toHHMM } from '../../lib/time.js';
import {
  BookingFullError,
  BookingUnavailableError,
  type Availability,
  type BookingProvider,
  type BookingResult,
  type BookingScenario,
} from './types.js';

/** R8: 만석, 대기, 연동 실패를 재현한다. 모든 결과는 시뮬레이션이며 실제 매장 예약이 아니다. */
export class BookingSimulator implements BookingProvider {
  name = 'simulator';
  private scenarios = new Map<number, BookingScenario>();
  private fallback: BookingScenario = 'available';
  private externallyCancelled = new Set<string>();

  setScenario(scenario: BookingScenario, placeId?: number): void {
    if (placeId == null) this.fallback = scenario;
    else this.scenarios.set(placeId, scenario);
  }
  listScenarios() {
    return { default: this.fallback, overrides: Object.fromEntries(this.scenarios) };
  }
  reset(): void {
    this.scenarios.clear();
    this.fallback = 'available';
    this.externallyCancelled.clear();
  }
  /** 외부 플랫폼에서 예약이 취소된 상황을 만든다 (변동 감지 시험용) */
  cancelExternally(externalBookingId: string): void {
    this.externallyCancelled.add(externalBookingId);
  }
  private pick(placeId: number): BookingScenario {
    return this.scenarios.get(placeId) ?? this.fallback;
  }
  async availability(placeId: number, _date: string, aroundMinute: number): Promise<Availability> {
    const s = this.pick(placeId);
    if (s === 'fail') throw new BookingUnavailableError('예약 플랫폼 응답 없음 (시뮬레이션)');
    const base = Math.floor(aroundMinute / 30) * 30;
    const slots = [-60, -30, 0, 30, 60].map((d) => ({
      time: toHHMM(base + d),
      available: s === 'available' && (placeId + d / 30) % 4 !== 0,
    }));
    if (s === 'available' && !slots.some((x) => x.available)) slots[2].available = true;
    return {
      available: s === 'available',
      slots,
      waitingTeams: s === 'full' ? 6 + (placeId % 5) : 0,
      estimatedWaitMinutes: s === 'full' ? 35 + (placeId % 4) * 10 : 0,
      isSimulated: true,
    };
  }
  async book(placeId: number, _isoTime: string, _partySize: number, joinWaitlist: boolean): Promise<BookingResult> {
    const s = this.pick(placeId);
    if (s === 'fail') throw new BookingUnavailableError('예약 플랫폼 응답 없음 (시뮬레이션)');
    if (s === 'full' && !joinWaitlist) throw new BookingFullError('만석입니다');
    return {
      status: s === 'full' ? 'waiting' : 'confirmed',
      externalBookingId: `SIM-${randomToken(6).toUpperCase()}`,
      isSimulated: true,
    };
  }
  async cancel(): Promise<void> {
    /* 시뮬레이터는 항상 성공 */
  }
  async isActive(externalBookingId: string): Promise<boolean> {
    return !this.externallyCancelled.has(externalBookingId);
  }
}
