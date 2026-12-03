import type { Me, TasteAnswer } from '@/api/types';

/** 취향 진단 응답 → API 본문 (FR-013) */
export function toTasteAnswers(foods: string[], activities: string[]): TasteAnswer[] {
  return [...foods.map((code) => ({ category: 'food' as const, code })), ...activities.map((code) => ({ category: 'activity' as const, code }))];
}

/** 진단을 보여 줄 대상: 이용 이력이 없는 회원과 비회원. 이력이 있으면 학습된 취향을 쓴다. */
export function needsDiagnosis(me: Pick<Me, 'hasHistory'> | null): boolean {
  return !me || me.hasHistory === false;
}

/** 진단 결과를 어디에 쓰는지 안내. 서버는 회원이 취향 동의를 했을 때만 저장한다. */
export function diagnosisNote(me: Pick<Me, 'consents'> | null): string {
  if (!me) return '비회원은 진단 결과를 저장하지 않고 이번 코스 조건으로만 써요.';
  return me.consents.includes('preference') ? '취향 프로필에 저장돼 다음 추천에도 쓰여요.' : '취향 정보 저장에 동의하지 않아 이번 코스 조건으로만 써요.';
}
