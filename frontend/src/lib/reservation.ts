/** 예약 시간(HH:MM)과 방문일로 서버에 보낼 ISO 시각(+09:00)을 만든다. */
export function toReservedTime(date: string, hhmm: string): string {
  return `${date}T${hhmm}:00+09:00`;
}

export function validateReservation(f: { time: string; partySize: number | ''; slots?: { time: string; available: boolean }[] }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) e.time = '예약 시간을 선택하거나 입력해 주세요';
  const n = Number(f.partySize);
  if (!Number.isInteger(n) || n < 1) e.partySize = '인원은 1명 이상이어야 합니다';
  else if (n > 50) e.partySize = '인원은 50명 이하입니다';
  return e;
}

export const RESERVATION_STATUS: Record<string, { label: string; kind: 'success' | 'warning' | 'neutral' }> = {
  confirmed: { label: '예약 확정', kind: 'success' },
  pending: { label: '예약 처리 중', kind: 'warning' },
  waiting: { label: '대기 중', kind: 'warning' },
  cancelled: { label: '취소됨', kind: 'neutral' },
  completed: { label: '이용 완료', kind: 'neutral' },
};

/** 같은 브라우저에서 만든 예약 번호를 코스 화면이 다시 열릴 때도 취소할 수 있게 보관한다(서버가 코스 응답에 예약 번호를 주지 않는다). */
export interface StoredReceipt {
  reservationId: number;
  status: string;
  reservedTime: string;
  partySize: number;
  externalBookingId: string | null;
  isSimulated: boolean;
}
const key = (code: string) => `reservations:${code}`;
export function readReceipts(code: string): Record<number, StoredReceipt> {
  try {
    const raw = globalThis.localStorage?.getItem(key(code));
    return raw ? (JSON.parse(raw) as Record<number, StoredReceipt>) : {};
  } catch {
    return {};
  }
}
export function writeReceipts(code: string, v: Record<number, StoredReceipt>) {
  try {
    globalThis.localStorage?.setItem(key(code), JSON.stringify(v));
  } catch {
    /* 저장소를 못 써도 화면은 동작한다 */
  }
}
