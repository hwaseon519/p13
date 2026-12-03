import type { RequestHandler } from 'express';
import type { Role } from '../auth/tokens.js';
import { ForbiddenError, UnauthorizedError } from '../../lib/errors.js';

/**
 * RBAC: 권한 키는 프런트엔드와 같은 문자열을 쓴다.
 * 비회원은 역할이 없고, 코스 생성·확정은 권한 키가 아닌 "비회원 허용 동작"이다 (FR-002).
 */
export type Permission =
  | 'course:create'
  | 'course:manage_own'
  | 'reservation:manage_own'
  | 'review:create'
  | 'notification:read_own'
  | 'place:manage_own'
  | 'place:register_gov'
  | 'moderation:review'
  | 'moderation:price'
  | 'account:manage'
  | 'rbac:view'
  | 'dashboard:admin'
  | 'place:manage_all'
  | 'region:manage';

export const PERMISSION_LABELS: Record<Permission, string> = {
  'course:create': '맞춤 코스 생성',
  'course:manage_own': '내 코스 수정·확정·이용',
  'reservation:manage_own': '내 코스 장소 예약·취소',
  'review:create': '이용 후 평가 등록',
  'notification:read_own': '내 알림 조회',
  'place:manage_own': '담당 매장 정보 수정',
  'place:register_gov': '지역 관광 정보 등록',
  'moderation:review': '보류 평가 검수',
  'moderation:price': '가격 급변 검수',
  'account:manage': '기관 계정 생성·연결·비활성화',
  'rbac:view': '역할·권한 매트릭스 조회',
  'dashboard:admin': '운영 대시보드 조회',
  'place:manage_all': '전체 장소 등록·수정·비활성화와 일괄 등록',
  'region:manage': '추천 지역 공개·인근 지역 관리',
};

export const ROLE_META: Record<Role, { label: string; description: string }> = {
  user: { label: '일반 사용자', description: '코스를 만들고 예약·평가까지 이용하는 회원' },
  store_admin: { label: '제휴매장관리자', description: '담당 매장의 영업 정보를 직접 관리' },
  gov_admin: { label: '지자체담당자', description: '소속 기관의 관광지·축제 정보를 등록' },
  admin: { label: '운영자', description: '보류 평가·가격 변경 검수, 기관 계정, 장소·추천 지역 관리' },
};

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  user: ['course:create', 'course:manage_own', 'reservation:manage_own', 'review:create', 'notification:read_own'],
  store_admin: ['place:manage_own', 'notification:read_own'],
  gov_admin: ['place:register_gov', 'notification:read_own'],
  admin: ['moderation:review', 'moderation:price', 'account:manage', 'rbac:view', 'dashboard:admin', 'place:manage_all', 'region:manage'],
};

export const ROLES = Object.keys(ROLE_PERMISSIONS) as Role[];

export const permissionsOf = (role: Role | undefined): Permission[] => (role ? ROLE_PERMISSIONS[role] ?? [] : []);
export const hasPermission = (role: Role | undefined, p: Permission) => permissionsOf(role).includes(p);

/** 라우트 단위 권한 검사. 프런트엔드 가드는 편의이고 최종 판정은 여기서 한다. */
export const requirePermission =
  (...perms: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.member) return next(new UnauthorizedError());
    if (!perms.every((p) => hasPermission(req.member!.role, p))) return next(new ForbiddenError());
    next();
  };

/** 2차: 나열한 권한 중 하나만 있어도 통과 (예: place:manage_all 또는 place:register_gov) */
export const requireAnyPermission =
  (...perms: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.member) return next(new UnauthorizedError());
    if (!perms.some((p) => hasPermission(req.member!.role, p))) return next(new ForbiddenError());
    next();
  };
