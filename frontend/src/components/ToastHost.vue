<script setup lang="ts">
import { useUiStore } from '@/stores/ui';
import { KIND_SYMBOL } from '@/lib/status';

const ui = useUiStore();
</script>
<template>
  <div class="toast-host" role="region" aria-label="알림 메시지" aria-live="polite">
    <div v-for="t in ui.toasts" :key="t.id" class="toast" :class="`toast-${t.kind}`">
      <span aria-hidden="true" class="toast-sym">{{ KIND_SYMBOL[t.kind] }}</span>
      <span>{{ t.message }}</span>
      <button type="button" class="toast-x" aria-label="메시지 닫기" @click="ui.dismiss(t.id)">✕</button>
    </div>
  </div>
</template>
<style>
.toast-host { position: fixed; right: var(--s4); bottom: var(--s4); display: flex; flex-direction: column; gap: var(--s2); z-index: 60; max-width: calc(100vw - var(--s8)); }
.toast-x { background: none; border: 0; color: inherit; cursor: pointer; font: inherit; padding: 0 var(--s1); }
.toast-sym { font-weight: 800; }
</style>
