import { onBeforeUnmount, onMounted, type Ref } from 'vue';

/** 바깥 클릭·Escape로 드롭다운을 닫는다. Escape이면 호출 측이 포커스를 되돌린다. */
export function useDismiss(root: Ref<HTMLElement | null>, isOpen: () => boolean, close: (viaEscape: boolean) => void) {
  const onDown = (e: MouseEvent) => {
    if (isOpen() && root.value && !root.value.contains(e.target as Node)) close(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (isOpen() && e.key === 'Escape') close(true);
  };
  onMounted(() => {
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onDown);
    document.removeEventListener('keydown', onKey);
  });
}
