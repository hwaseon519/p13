import type { GateInfo } from '@/api/types';

/** 서버가 돌려주는 nextActions 코드를 사용자 문구로 바꾼다. 모르는 값(이미 문장)은 그대로 둔다. */
export const NEXT_ACTION_TEXT: Record<string, string> = {
  call_reservation: '매장에 전화로 예약해 주세요',
  continue_without_reservation: '예약 없이 코스를 그대로 이용할 수 있어요',
  fix_input: '오류가 있는 항목을 고쳐서 다시 저장해 주세요',
  change_conditions: '조건을 바꿔서 다시 만들어 주세요',
  retry: '잠시 후 다시 시도해 주세요',
  wait_for_review: '운영자가 확인할 때까지 기다려 주세요',
  merge: '기존 장소에 병합해요',
  separate: '별도 장소로 등록해요',
};

export function humanizeGate<T extends GateInfo>(info: T): T {
  return { ...info, nextActions: (info.nextActions ?? []).map((a) => NEXT_ACTION_TEXT[a] ?? a) };
}

/** tel: 링크에 쓸 수 있게 공백을 없앤다. 숫자가 없으면 null. */
export function telHref(phone: string | null | undefined): string | null {
  const p = (phone ?? '').replace(/\s+/g, '');
  return /\d/.test(p) ? `tel:${p}` : null;
}
