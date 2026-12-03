import { ref, watch, type Ref } from 'vue';

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null; // 저장소 차단 환경
  }
}

export function readDraft<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(`draft:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export function writeDraft<T>(key: string, value: T) {
  try {
    storage()?.setItem(`draft:${key}`, JSON.stringify(value));
  } catch {
    /* 용량 초과 등은 무시: 입력 자체를 막지 않는다 */
  }
}
export function clearDraft(key: string) {
  try {
    storage()?.removeItem(`draft:${key}`);
  } catch {
    /* ignore */
  }
}

/**
 * 입력 중인 폼을 sessionStorage에 보존한다(세션 만료·네트워크 장애 후 복구).
 * 저장된 값이 있으면 기본값 위에 얹고, 이후 변경은 즉시 저장한다.
 */
export function useDraft<T extends object>(key: string, initial: () => T): { form: Ref<T>; restored: boolean; clear: () => void } {
  const saved = readDraft<Partial<T>>(key);
  const form = ref({ ...initial(), ...(saved ?? {}) }) as Ref<T>;
  watch(form, (v) => writeDraft(key, v), { deep: true });
  return { form, restored: !!saved, clear: () => clearDraft(key) };
}
