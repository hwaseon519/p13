<script setup lang="ts">
import { nextTick, ref } from 'vue';
import AppIcon from './AppIcon.vue';

/** 별점 라디오 그룹(1~5). 화살표·Home·End로 이동하고 선택값은 기호와 숫자로도 표시한다. */
const props = defineProps<{ modelValue: number; label: string; disabled?: boolean; error?: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>();
const btns = ref<HTMLButtonElement[]>([]);

function pick(v: number) {
  emit('update:modelValue', v);
  void nextTick(() => btns.value[v - 1]?.focus());
}
function onKey(e: KeyboardEvent, v: number) {
  if (props.disabled) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') pick(Math.min(5, v + 1));
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') pick(Math.max(1, v - 1));
  else if (e.key === 'Home') pick(1);
  else if (e.key === 'End') pick(5);
  else return;
  e.preventDefault();
}
const tab = (v: number) => (props.modelValue === v || (props.modelValue < 1 && v === 1) ? 0 : -1);
</script>
<template>
  <div class="starrow">
    <div class="stars" role="radiogroup" :aria-label="label" :aria-invalid="error ? 'true' : undefined" :aria-disabled="disabled ? 'true' : undefined">
      <button
        v-for="v in 5"
        :key="v"
        :ref="(el) => (btns[v - 1] = el as HTMLButtonElement)"
        type="button"
        role="radio"
        :aria-checked="modelValue === v"
        :aria-label="`${v}점`"
        :tabindex="tab(v)"
        :disabled="disabled"
        :class="{ on: v <= modelValue }"
        @click="emit('update:modelValue', v)"
        @keydown="onKey($event, v)"
      >
        <AppIcon name="star" />
      </button>
    </div>
    <span class="small num" aria-hidden="true">{{ modelValue >= 1 ? `${modelValue}점` : '선택 안 함' }}</span>
    <span v-if="error" class="err" role="alert" style="color: var(--danger-600); font-size: 13px; font-weight: 600">⚠ {{ error }}</span>
  </div>
</template>
<style>
.starrow { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
.stars button.on svg { fill: currentColor; }
.stars button:disabled { cursor: not-allowed; opacity: 0.5; }
</style>
