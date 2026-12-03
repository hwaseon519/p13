import type { CourseStatus, Role } from '@/api/types';

export type BadgeKind = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'indoor' | 'outdoor';

/** 색만으로 구분하지 않도록 기호를 함께 쓴다(FR-094). */
export const KIND_SYMBOL: Record<BadgeKind, string> = {
  success: '✓',
  warning: '▲',
  danger: '✕',
  info: '●',
  neutral: '○',
  indoor: '⌂',
  outdoor: '☀',
};

export const COURSE_STATUS: Record<CourseStatus, { label: string; kind: BadgeKind }> = {
  generating: { label: '생성 중', kind: 'info' },
  active: { label: '확정 전', kind: 'neutral' },
  in_use: { label: '이용 중', kind: 'info' },
  completed: { label: '이용 완료', kind: 'success' },
  archived: { label: '이전 버전', kind: 'neutral' },
  failed: { label: '생성 실패', kind: 'danger' },
  proposed: { label: '변경 제안', kind: 'warning' },
};

export const ROLE_KIND: Record<Role, BadgeKind> = { user: 'info', store_admin: 'outdoor', gov_admin: 'indoor', admin: 'warning' };

export const TRANSPORT_LABEL = { walk: '도보', car: '자동차', public_transit: '대중교통' } as const;
export const TRANSPORT_ICON = { walk: 'walk', car: 'car', public_transit: 'bus' } as const;
export const TRANSPORT_CLASS = { walk: 'walk', car: 'car', public_transit: 'transit' } as const;

export const won = (n: number | null | undefined) => (n == null ? '-' : `${n.toLocaleString('ko-KR')}원`);
export const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
