import type { CourseStatus, Role } from '@/api/types';

export interface CourseAction {
  key: 'modify' | 'reserve' | 'live' | 'review' | 'history';
  label: string;
  to: string;
  primary?: boolean;
  /** 막혀 있으면 사유와 해제 방법(CLAUDE.md 게이트 규칙) */
  blocked?: { reason: string; unlock: string; needsLogin: boolean };
}

/** 코스 상태와 현재 사용자에 맞는 이동 버튼. 권한이 없으면 숨기지 않고 사유와 함께 막는다. */
export function courseActions(code: string, status: CourseStatus, me: { role: Role } | null): CourseAction[] {
  const base = `/courses/${encodeURIComponent(code)}`;
  const memberBlock = !me
    ? { reason: '로그인이 필요합니다', unlock: '로그인하면 사용할 수 있어요. 진행 중인 코스는 계정으로 옮겨져요', needsLogin: true }
    : me.role !== 'user'
      ? { reason: '사용자(회원) 계정에서만 쓸 수 있어요', unlock: '사용자(회원) 계정으로 로그인해 주세요', needsLogin: false }
      : undefined;
  const out: CourseAction[] = [];
  if (status === 'active') {
    out.push({ key: 'modify', label: '장소 수정', to: `${base}/modify` });
    out.push({ key: 'reserve', label: '장소 예약', to: `${base}/reservations`, blocked: memberBlock });
  } else if (status === 'in_use') {
    out.push({ key: 'live', label: '이용 중 화면', to: `${base}/live`, primary: true });
    out.push({ key: 'modify', label: '장소 수정', to: `${base}/modify` });
    out.push({ key: 'reserve', label: '장소 예약', to: `${base}/reservations`, blocked: memberBlock });
  } else if (status === 'completed') {
    out.push({ key: 'review', label: '평가하기', to: `${base}/review`, primary: true, blocked: memberBlock });
  }
  if (status === 'active' || status === 'in_use' || status === 'completed') out.push({ key: 'history', label: '변경 이력', to: `${base}/history` });
  return out;
}
