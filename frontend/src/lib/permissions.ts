import type { Role } from '@/api/types';

/** 서버와 같은 권한 키. 문자열을 바꾸지 않는다. */
export const PERMISSIONS = [
  'course:create',
  'course:manage_own',
  'reservation:manage_own',
  'review:create',
  'notification:read_own',
  'place:manage_own',
  'place:register_gov',
  'moderation:review',
  'moderation:price',
  'account:manage',
  'rbac:view',
  'dashboard:admin',
  'place:manage_all',
  'region:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  user: ['course:create', 'course:manage_own', 'reservation:manage_own', 'review:create', 'notification:read_own'],
  store_admin: ['place:manage_own', 'notification:read_own'],
  gov_admin: ['place:register_gov', 'notification:read_own'],
  admin: ['moderation:review', 'moderation:price', 'account:manage', 'rbac:view', 'dashboard:admin', 'place:manage_all', 'region:manage'],
};

export const ROLE_LABEL: Record<Role, string> = {
  user: '사용자',
  store_admin: '제휴매장관리자',
  gov_admin: '지자체담당자',
  admin: '운영자',
};

export interface AccessMeta {
  /** 이 중 하나의 역할이어야 한다. 비어 있으면 역할 제한 없음. */
  roles?: Role[];
  /** 모두 가지고 있어야 한다. */
  permissions?: Permission[];
  /** 로그인만 필요하다. roles·permissions가 있으면 자동으로 로그인 필요. */
  requiresAuth?: boolean;
}

export type AccessResult = { ok: true } | { ok: false; reason: 'login' | 'forbidden'; needRoles?: Role[]; needPermissions?: string[] };

export function hasPermission(perms: readonly string[] | null | undefined, key: string): boolean {
  return !!perms && perms.includes(key);
}

/** 라우터·UI용 편의 판정. 최종 판정은 서버가 한다. */
export function checkAccess(meta: AccessMeta, me: { role: Role; permissions: readonly string[] } | null): AccessResult {
  const needsLogin = !!(meta.requiresAuth || meta.roles?.length || meta.permissions?.length);
  if (!needsLogin) return { ok: true };
  if (!me) return { ok: false, reason: 'login' };
  if (meta.roles?.length && !meta.roles.includes(me.role)) return { ok: false, reason: 'forbidden', needRoles: meta.roles };
  const missing = (meta.permissions ?? []).filter((p) => !me.permissions.includes(p));
  if (missing.length) return { ok: false, reason: 'forbidden', needPermissions: missing, needRoles: meta.roles };
  return { ok: true };
}
