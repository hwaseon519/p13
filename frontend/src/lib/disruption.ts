import type { DisruptionDecision, DisruptionType, ProblemType } from '@/api/types';
import type { BadgeKind } from './status';

export const DISRUPTION_LABEL: Record<DisruptionType, string> = {
  weather: '날씨',
  closure: '영업 상태',
  traffic: '교통',
  booking: '예약',
  store_change: '매장 정보 변경',
  user_report: '직접 신고',
};

export const DECISION_LABEL: Record<DisruptionDecision, { label: string; kind: BadgeKind }> = {
  pending: { label: '결정 필요', kind: 'warning' },
  approved: { label: '승인함', kind: 'success' },
  rejected: { label: '거부함(원래 코스 유지)', kind: 'neutral' },
  skipped: { label: '건너뜀', kind: 'neutral' },
  freetime: { label: '자유시간으로 전환', kind: 'neutral' },
  expired: { label: '기간 만료(원래 코스 유지)', kind: 'neutral' },
};

export const PROBLEM_TYPES: { value: ProblemType; label: string }[] = [
  { value: 'closed', label: '휴무·영업 종료' },
  { value: 'unavailable', label: '대기 과다·이용 어려움' },
  { value: 'other', label: '기타' },
];

export const DECISION_BUTTON: Record<'approved' | 'rejected' | 'skipped' | 'freetime', string> = {
  approved: '승인하고 코스 바꾸기',
  rejected: '거부(원래 코스 유지)',
  skipped: '이 구간 건너뛰기',
  freetime: '자유시간으로 바꾸기',
};

/** 결정이 필요한(미결정) 변동 수 */
export const pendingCount = (list: { decision: DisruptionDecision }[]) => list.filter((d) => d.decision === 'pending').length;

/** 결정 가능한 순서로 정렬: 승인, 거부, 건너뛰기, 자유시간 */
export function orderedOptions(options: string[]): ('approved' | 'rejected' | 'skipped' | 'freetime')[] {
  const order = ['approved', 'rejected', 'skipped', 'freetime'] as const;
  return order.filter((o) => options.includes(o));
}

/** 코스 상태에 맞는 일정 변동 안내문 */
export const DISRUPTION_ERRORS: Record<string, string> = {
  STALE_PROPOSAL: '코스가 그 사이 바뀌어 제안을 다시 계산했어요. 새 제안을 확인해 주세요',
  PROPOSAL_EXPIRED: '제안 시간이 지나 원래 코스를 유지해요',
  ALREADY_DECIDED: '이미 결정한 변동이에요',
  NO_PROPOSAL: '승인할 대체안이 없어요. 건너뛰기나 자유시간을 선택해 주세요',
  SPOT_ALREADY_PASSED: '이미 지난 구간이에요',
};
