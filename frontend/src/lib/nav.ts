import type { Permission } from './permissions';

export interface NavItem {
  to: string;
  label: string;
  /** 있으면 이 권한이 있을 때만 메뉴에 보인다. */
  permission?: Permission;
}

/** 주 메뉴. 권한이 필요한 항목은 권한이 있을 때만 노출한다(편의 기능, 서버가 최종 판정). */
export const MAIN_NAV: NavItem[] = [
  { to: '/', label: '홈' },
  { to: '/courses/new', label: '코스 만들기' },
  { to: '/my/courses', label: '내 코스' },
  { to: '/partner/places', label: '내 매장', permission: 'place:manage_own' },
  { to: '/gov/places', label: '관광 정보', permission: 'place:register_gov' },
  { to: '/admin/dashboard', label: '현황', permission: 'dashboard:admin' },
  { to: '/admin/places', label: '장소', permission: 'place:manage_all' },
  { to: '/admin/regions', label: '지역', permission: 'region:manage' },
  { to: '/admin/moderation', label: '검수', permission: 'moderation:review' },
  { to: '/admin/accounts', label: '계정·권한', permission: 'account:manage' },
];

/** 로그인 드롭다운의 역할별 바로가기. */
export const ROLE_SHORTCUTS: Record<string, NavItem[]> = {
  user: [{ to: '/courses/new', label: '새 코스 만들기' }],
  store_admin: [{ to: '/partner/places', label: '내 매장 관리' }],
  gov_admin: [
    { to: '/gov/places', label: '관광 정보 등록' },
    { to: '/admin/places/import', label: 'CSV 일괄 등록' },
  ],
  admin: [
    { to: '/admin/dashboard', label: '운영 현황판' },
    { to: '/admin/places', label: '장소 관리' },
    { to: '/admin/regions', label: '운영 지역 관리' },
    { to: '/admin/moderation', label: '검수 대기열' },
    { to: '/admin/accounts', label: '계정·권한 관리' },
  ],
};
