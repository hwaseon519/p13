import { GateError } from './GateError.js';
import { recordGate } from './record.js';

/**
 * FR-043 G2: 예약 연동 실패. 예약 확정을 막고 매장 연락처와 전화 예약 안내를 돌려준다.
 * 코스는 유효하게 남으며 해제 주체는 사용자(전화 예약 또는 예약 없이 계속)이다.
 */
export async function g2Block(args: { placeId: number; courseId?: number | null; memberId?: number | null; phone: string | null; action?: 'lookup' | 'book' | 'cancel' }): Promise<GateError> {
  const what = args.action === 'cancel' ? '예약 취소를 처리하지 못했습니다' : '예약 서비스에 연결하지 못했습니다';
  const reason = `${what}. 매장에 전화로 예약해 주세요. 코스는 그대로 유지됩니다`;
  const id = await recordGate({ gate: 'G2', entityType: 'place', entityId: args.placeId, memberId: args.memberId ?? null, reason });
  return new GateError(
    { gate: 'G2', reason, releaseActor: 'user', nextActions: ['call_reservation', 'continue_without_reservation'] },
    { contactPhone: args.phone, gateEventId: id },
  );
}
