import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { authApi } from '@/api/endpoints';
import type { ConsentType, Me, Role, SignupRequest } from '@/api/types';
import { ApiError } from '@/api/client';
import { ROLE_PERMISSIONS, hasPermission } from '@/lib/permissions';

const ROLES: Role[] = ['user', 'store_admin', 'gov_admin', 'admin'];

/** 서버 /me 응답(id 또는 memberId, permissions 유무가 달라도)을 앱 형식으로 맞춘다. */
export function normalizeMe(raw: any): Me | null {
  if (!raw || typeof raw !== 'object') return null;
  const role: Role = ROLES.includes(raw.role) ? raw.role : 'user';
  const consents: ConsentType[] = Array.isArray(raw.consents)
    ? raw.consents
        .map((c: any) => (typeof c === 'string' ? c : c?.agreed === false ? null : c?.type))
        .filter(Boolean)
    : [];
  return {
    id: Number(raw.id ?? raw.memberId),
    email: String(raw.email ?? ''),
    nickname: String(raw.nickname ?? ''),
    role,
    organizationId: raw.organizationId ?? null,
    permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : [...ROLE_PERMISSIONS[role]],
    consents,
    hasHistory: raw.hasHistory,
    organizationName: raw.organizationName ?? null,
    managedPlaceIds: raw.managedPlaceIds,
  };
}

export const useAuthStore = defineStore('auth', () => {
  const me = ref<Me | null>(null);
  const loaded = ref(false);
  let loading: Promise<void> | null = null;

  const isLoggedIn = computed(() => !!me.value);
  const role = computed(() => me.value?.role ?? null);
  const permissions = computed(() => me.value?.permissions ?? []);

  function can(key: string) {
    return hasPermission(permissions.value, key);
  }

  async function fetchMe() {
    try {
      me.value = normalizeMe(await authApi.me());
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) me.value = null;
      else if (!(e instanceof ApiError)) throw e;
      // 네트워크 오류 등은 비로그인으로 두고 화면은 계속 쓸 수 있게 한다.
    } finally {
      loaded.value = true;
    }
  }

  /** 라우터 가드가 첫 진입 때 한 번 부른다. */
  function ensureLoaded() {
    if (loaded.value) return Promise.resolve();
    loading ??= fetchMe().finally(() => {
      loading = null;
    });
    return loading;
  }

  async function login(email: string, password: string) {
    await authApi.login(email, password);
    await fetchMe();
  }
  async function signup(b: SignupRequest) {
    await authApi.signup(b);
    await fetchMe();
  }
  async function logout() {
    try {
      await authApi.logout();
    } finally {
      me.value = null;
    }
  }
  function clear() {
    me.value = null;
  }

  return { me, loaded, isLoggedIn, role, permissions, can, fetchMe, ensureLoaded, login, signup, logout, clear };
});
