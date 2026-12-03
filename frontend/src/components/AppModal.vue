<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import AppIcon from './AppIcon.vue';

/** 모달·시트. 포커스를 가두고 Escape로 닫으며, 닫히면 열기 전 위치로 포커스를 되돌린다. */
const props = withDefaults(defineProps<{ open: boolean; title: string; variant?: 'dialog' | 'sheet'; width?: string }>(), { variant: 'dialog', width: '480px' });
const emit = defineEmits<{ (e: 'close'): void }>();
const titleId = useId();
const panel = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    emit('close');
    return;
  }
  if (e.key !== 'Tab' || !panel.value) return;
  const els = [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!els.length) {
    e.preventDefault();
    return;
  }
  const first = els[0];
  const last = els[els.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

watch(
  () => props.open,
  async (o) => {
    if (o) {
      opener = document.activeElement as HTMLElement | null;
      document.body.style.overflow = 'hidden';
      await nextTick();
      const target = panel.value?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.value?.querySelector<HTMLElement>(FOCUSABLE);
      (target ?? panel.value)?.focus();
    } else {
      document.body.style.overflow = '';
      opener?.focus?.();
    }
  },
);
onBeforeUnmount(() => {
  if (props.open) document.body.style.overflow = '';
});
</script>
<template>
  <Teleport to="body">
    <div v-if="open" class="modal-back" :class="variant" @mousedown.self="emit('close')" @keydown="onKey">
      <div ref="panel" class="modal-panel" role="dialog" aria-modal="true" :aria-labelledby="titleId" tabindex="-1" :style="{ '--w': width }">
        <header class="modal-head">
          <h2 :id="titleId">{{ title }}</h2>
          <button type="button" class="btn btn-ghost btn-sm" aria-label="닫기" @click="emit('close')"><AppIcon name="close" /></button>
        </header>
        <div class="modal-body"><slot /></div>
        <footer v-if="$slots.footer" class="modal-foot"><slot name="footer" /></footer>
      </div>
    </div>
  </Teleport>
</template>
<style>
.modal-back { position: fixed; inset: 0; background: color-mix(in srgb, var(--gray-900) 55%, transparent); display: flex; align-items: center; justify-content: center; padding: var(--s4); z-index: 50; }
.modal-panel { background: var(--surface); color: var(--text); border-radius: var(--r-xl); box-shadow: var(--e3); width: min(var(--w), 100%); max-height: calc(100vh - var(--s8)); display: flex; flex-direction: column; }
.modal-panel:focus { outline: none; }
.modal-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); padding: var(--s5) var(--s6) var(--s2); }
.modal-head h2 { margin: 0; font-size: 20px; }
.modal-body { padding: var(--s2) var(--s6) var(--s5); overflow-y: auto; }
.modal-foot { padding: var(--s4) var(--s6) var(--s5); display: flex; gap: var(--s2); justify-content: flex-end; flex-wrap: wrap; border-top: 1px solid var(--border); }
.modal-back.sheet { align-items: flex-end; }
/* 2차 R2-10 (FR-303): 좁은 화면은 모든 창을 아래에서 올라오는 시트로, 하단 안전 영역 확보 */
@media (max-width: 640px) { .modal-back { align-items: flex-end; padding: 0; } .modal-back .modal-panel { width: 100% !important; max-width: 100%; border-radius: var(--r-xl) var(--r-xl) 0 0; max-height: 90vh; padding-bottom: env(safe-area-inset-bottom); } }
.modal-back.sheet .modal-panel { border-radius: var(--r-xl) var(--r-xl) 0 0; max-height: 85vh; width: min(var(--w), 100%); }
@media (min-width: 900px) { .modal-back.sheet { align-items: stretch; justify-content: flex-end; padding: 0; } .modal-back.sheet .modal-panel { border-radius: var(--r-xl) 0 0 var(--r-xl); max-height: 100vh; height: 100vh; } }
</style>
