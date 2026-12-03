import { GateError } from './GateError.js';
import { recordGate } from './record.js';
import { toMin } from '../lib/time.js';

export interface G4Values {
  openTime?: string | null;
  closeTime?: string | null;
  breakStart?: string | null;
  breakEnd?: string | null;
  avgPrice?: number | null;
}

const MIDNIGHT = '종료 시간은 시작 시간보다 늦어야 합니다. 자정을 넘기는 영업은 아직 지원하지 않으니 영업일을 나누어 입력해 주세요';

/**
 * FR-071 G4: 영업시간·브레이크타임은 시작 < 종료, 평균 가격은 0 이상.
 * values는 저장 후의 값(변경하지 않는 항목은 현재 값)이고, touched는 이번에 바꾸려는 항목이다.
 * 오류가 있는 필드 이름과 메시지를 돌려준다.
 */
export function g4Fields(values: G4Values, touched: Set<keyof G4Values>): Record<string, string> {
  const f: Record<string, string> = {};
  const hoursTouched = touched.has('openTime') || touched.has('closeTime');
  if (hoursTouched) {
    const o = toMin(values.openTime);
    const c = toMin(values.closeTime);
    if ((o == null) !== (c == null)) f[touched.has('closeTime') && o != null ? 'closeTime' : 'openTime'] = '영업 시작과 종료 시간을 함께 입력해 주세요';
    else if (o != null && c != null && o >= c) f[touched.has('closeTime') ? 'closeTime' : 'openTime'] = MIDNIGHT;
  }
  if (touched.has('breakStart') || touched.has('breakEnd')) {
    const s = toMin(values.breakStart);
    const e = toMin(values.breakEnd);
    if ((s == null) !== (e == null)) f[touched.has('breakEnd') && s != null ? 'breakEnd' : 'breakStart'] = '브레이크 시작과 종료 시간을 함께 입력해 주세요';
    else if (s != null && e != null && s >= e) f[touched.has('breakEnd') ? 'breakEnd' : 'breakStart'] = '브레이크 종료 시간은 시작 시간보다 늦어야 합니다';
  }
  if (touched.has('avgPrice') && values.avgPrice != null) {
    if (!Number.isInteger(values.avgPrice)) f.avgPrice = '평균 가격은 원 단위 정수로 입력해 주세요';
    else if (values.avgPrice < 0) f.avgPrice = '평균 가격은 0원 이상이어야 합니다';
  }
  return f;
}

/** 오류가 있으면 G4를 기록하고 409 GateError를 던진다. 해제 주체는 제휴매장관리자(입력 수정). */
export async function assertG4(values: G4Values, touched: Set<keyof G4Values>, ctx: { memberId?: number | null; placeId?: number | null } = {}): Promise<void> {
  const fields = g4Fields(values, touched);
  const first = Object.values(fields)[0];
  if (!first) return;
  const id = await recordGate({ gate: 'G4', entityType: 'place', entityId: ctx.placeId ?? null, memberId: ctx.memberId ?? null, reason: first });
  throw new GateError({ gate: 'G4', reason: first, releaseActor: 'store_admin', nextActions: ['fix_input'] }, { fields, gateEventId: id });
}
