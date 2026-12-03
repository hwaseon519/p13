<script setup lang="ts">
import { nextTick, ref } from 'vue';

/** 단일 선택(SD_04 .seg). 라디오 그룹 의미와 화살표 키 이동을 지원한다. */
const props = defineProps<{ modelValue: string; options: { value: string; label: string }[]; label: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const btns = ref<HTMLButtonElement[]>([]);

function pick(i: number) {
  emit('update:modelValue', props.options[i].value);
  void nextTick(() => btns.value[i]?.focus());
}
function onKey(e: KeyboardEvent, i: number) {
  const n = props.options.length;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') pick((i + 1) % n);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') pick((i - 1 + n) % n);
  else return;
  e.preventDefault();
}
</script>
<template>
  <div class="seg" role="radiogroup" :aria-label="label">
    <button
      v-for="(o, i) in options"
      :key="o.value"
      :ref="(el) => (btns[i] = el as HTMLButtonElement)"
      type="button"
      role="radio"
      :aria-checked="modelValue === o.value"
      :tabindex="modelValue === o.value || (!options.some((x) => x.value === modelValue) && i === 0) ? 0 : -1"
      @click="emit('update:modelValue', o.value)"
      @keydown="onKey($event, i)"
    >
      <span v-if="modelValue === o.value" aria-hidden="true">✓</span>{{ o.label }}
    </button>
  </div>
</template>
<style>
.seg { flex-wrap: wrap; }
</style>
