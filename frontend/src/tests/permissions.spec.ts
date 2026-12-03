import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ROLE_PERMISSIONS, checkAccess, hasPermission } from '@/lib/permissions';
import { normalizeMe, useAuthStore } from '@/stores/auth';
import { featureAccess, FEATURES } from '@/lib/features';
import { safeRedirect } from '@/router';

const as = (role: keyof typeof ROLE_PERMISSIONS) => ({ role, permissions: [...ROLE_PERMISSIONS[role]] });

describe('권한 헬퍼', () => {
  it('hasPermission', () => {
    expect(hasPermission(['course:create'], 'course:create')).toBe(true);
    expect(hasPermission(['course:create'], 'account:manage')).toBe(false);
    expect(hasPermission(undefined, 'course:create')).toBe(false);
  });

  it('역할 표가 서버 정의와 같다', () => {
    // 2차 T017: place:manage_all, region:manage 추가 (specs/002-day-course-improvements/plan.md Complexity Tracking, RG-27 예외)
    expect(ROLE_PERMISSIONS.admin).toEqual(['moderation:review', 'moderation:price', 'account:manage', 'rbac:view', 'dashboard:admin', 'place:manage_all', 'region:manage']);
    expect(ROLE_PERMISSIONS.store_admin).toContain('place:manage_own');
    expect(ROLE_PERMISSIONS.gov_admin).toContain('place:register_gov');
  });

  it('checkAccess: 공개·비로그인·역할·권한', () => {
    expect(checkAccess({}, null)).toEqual({ ok: true });
    expect(checkAccess({ roles: ['admin'] }, null)).toEqual({ ok: false, reason: 'login' });
    expect(checkAccess({ roles: ['admin'] }, as('user'))).toMatchObject({ ok: false, reason: 'forbidden', needRoles: ['admin'] });
    expect(checkAccess({ roles: ['admin'], permissions: ['account:manage'] }, as('admin'))).toEqual({ ok: true });
    expect(checkAccess({ permissions: ['account:manage'] }, { role: 'admin', permissions: [] })).toMatchObject({ ok: false, needPermissions: ['account:manage'] });
  });

  it('safeRedirect는 같은 출처 경로만 허용한다', () => {
    expect(safeRedirect('/my/courses')).toBe('/my/courses');
    expect(safeRedirect('//evil.com')).toBe('/');
    expect(safeRedirect('https://evil.com')).toBe('/');
    expect(safeRedirect(undefined)).toBe('/');
  });
});

describe('auth 스토어', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('normalizeMe: memberId와 권한 누락을 보정한다', () => {
    const me = normalizeMe({ memberId: 7, email: 'a@b.c', nickname: 'n', role: 'store_admin', consents: ['push', { type: 'location', agreed: true }, { type: 'companion', agreed: false }] });
    expect(me?.id).toBe(7);
    expect(me?.permissions).toEqual(['place:manage_own', 'notification:read_own']);
    expect(me?.consents).toEqual(['push', 'location']);
  });

  it('can()은 로그인 상태를 따른다', () => {
    const auth = useAuthStore();
    expect(auth.can('course:create')).toBe(false);
    auth.me = normalizeMe({ id: 1, nickname: 'u', role: 'user', permissions: ['course:create'] });
    expect(auth.can('course:create')).toBe(true);
    expect(auth.can('account:manage')).toBe(false);
  });
});

describe('주요 기능 카드 권한', () => {
  const f = (id: string) => FEATURES.find((x) => x.id === id)!;
  it('비회원은 로그인 필요 사유와 해제 방법을 받는다', () => {
    const a = featureAccess(f('store'), null);
    expect(a.ok).toBe(false);
    expect(a.reason).toBe('로그인이 필요합니다');
    expect(a.unlock).toBeTruthy();
  });
  it('사용자는 제휴 매장 카드에서 역할 사유를 받는다', () => {
    expect(featureAccess(f('store'), as('user')).reason).toBe('제휴매장관리자 권한이 필요합니다');
  });
  it('코스 추천은 누구나 열린다', () => {
    expect(featureAccess(f('recommend'), null).ok).toBe(true);
    expect(featureAccess(f('store'), as('store_admin')).ok).toBe(true);
  });
});
