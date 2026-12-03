import { useAuthStore } from '@/stores/auth';

/** 템플릿·스크립트에서 쓰는 권한 헬퍼. 반응형(스토어를 읽는다). */
export function can(permission: string): boolean {
  return useAuthStore().can(permission);
}
export function useCan() {
  const auth = useAuthStore();
  return { can: (p: string) => auth.can(p) };
}
