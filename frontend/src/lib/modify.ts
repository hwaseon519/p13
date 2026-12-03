import type { Course } from '@/api/types';

const toMin = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** 한국 표준시 기준 현재 날짜(YYYY-MM-DD)와 자정부터의 분. */
export function kstNow(now: Date = new Date()): { date: string; minutes: number } {
  const d = new Date(now.getTime() + 9 * 3600_000);
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/**
 * 각 구간의 시작 시각(분)을 추정한다: 시작 시각 + 앞선 체류 + 이동, 영업 시작 전이면 영업 시작으로 맞춘다.
 * 서버 판정(409 SPOT_ALREADY_PASSED)이 최종이며, 이 값은 선택 단계에서 미리 막기 위한 편의 값이다.
 */
export function estimateStarts(c: Course): Map<number, number> {
  const out = new Map<number, number>();
  let t = toMin(c.request?.timeFrom) ?? 0;
  const spots = [...c.spots].sort((a, b) => a.visitOrder - b.visitOrder);
  for (const s of spots) {
    t += c.legs.find((l) => l.toSpotId === s.spotId)?.travelMinutes ?? 0;
    const open = toMin(s.place?.openTime);
    if (open != null) t = Math.max(t, open);
    out.set(s.spotId, t);
    t += s.stayMinutes;
  }
  return out;
}

/** 방문일 당일이고 이미 시작한 구간의 spotId. */
export function passedSpotIds(c: Course, now: Date = new Date()): Set<number> {
  const k = kstNow(now);
  if (!c.visitDate || c.visitDate !== k.date) return new Set();
  return new Set([...estimateStarts(c)].filter(([, start]) => start <= k.minutes).map(([id]) => id));
}

/** 코스 전체를 수정할 수 없는 사유. 수정 가능하면 null (FR-036). */
export function notModifiableReason(c: Pick<Course, 'status' | 'visitDate'>, now: Date = new Date()): string | null {
  if (c.status === 'completed') return '이용이 끝난 코스는 수정할 수 없어요';
  if (c.status !== 'active' && c.status !== 'in_use') return '확인 가능한 코스만 수정할 수 있어요';
  if (c.visitDate && c.visitDate < kstNow(now).date) return '방문일이 지난 코스는 수정할 수 없어요';
  return null;
}

export const PASSED_REASON = '이미 지난 구간입니다. 시작 시각이 지난 구간은 바꿀 수 없어요';

/** 코스 수정 API 오류 코드 → 사용자 안내 */
export const MODIFY_ERRORS: Record<string, string> = {
  COURSE_COMPLETED: '이용이 끝난 코스는 수정할 수 없어요',
  VISIT_DATE_PASSED: '방문일이 지난 코스는 수정할 수 없어요',
  NOT_MODIFIABLE: '확인 가능한 코스만 수정할 수 있어요',
  STALE_VERSION: '코스가 다른 버전으로 바뀌었어요. 화면을 새로 불러올게요',
  SPOT_ALREADY_PASSED: PASSED_REASON,
};
