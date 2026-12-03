import { ref, watch, type Directive, type WatchStopHandle } from 'vue';
import { useAuthStore } from '@/stores/auth';

interface Holder {
  key: ReturnType<typeof ref<string>>;
  stop: WatchStopHandle;
  display: string;
}
const holders = new WeakMap<HTMLElement, Holder>();

/**
 * v-can="'course:create'" : 권한이 없으면 요소를 숨긴다. 숨기기만 하는 편의 기능이다(서버가 최종 판정).
 * 비활성+사유 표시가 필요한 곳은 `can()` 헬퍼와 AppButton의 disabledReason을 쓴다.
 */
export const vCan: Directive<HTMLElement, string> = {
  mounted(el, binding) {
    const auth = useAuthStore();
    const key = ref(binding.value);
    const display = el.style.display;
    const apply = (allowed: boolean) => {
      el.style.display = allowed ? display : 'none';
      if (allowed) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', 'true');
    };
    const stop = watch(() => auth.can(key.value ?? ''), apply, { immediate: true });
    holders.set(el, { key, stop, display });
  },
  updated(el, binding) {
    const h = holders.get(el);
    if (h) h.key.value = binding.value;
  },
  unmounted(el) {
    holders.get(el)?.stop();
    holders.delete(el);
  },
};
