<script setup lang="ts">
import BudgetBar from './BudgetBar.vue';

/**
 * C1 진행 레일. FR-090: 현재 단계와 잔여 예산을 상시 표시하고,
 * 완료 단계로는 돌아갈 수 있으며 미진입 단계는 선택할 수 없다.
 */
const props = withDefaults(
  defineProps<{
    steps: string[];
    current: number; // 1부터
    maxReached?: number; // 도달한 가장 먼 단계. 기본은 current
    label?: string;
    budget?: { total: number; spent: number; remaining?: number } | null;
  }>(),
  { maxReached: undefined, label: undefined, budget: null },
);
const emit = defineEmits<{ (e: 'go', step: number): void }>();
const reached = () => Math.max(props.maxReached ?? props.current, props.current);
</script>
<template>
  <nav class="rail" aria-label="진행 단계">
    <div class="rail-top">
      <span v-if="label" class="rail-id">{{ label }}</span>
      <ol class="steps">
        <li v-for="(s, i) in steps" :key="s">
          <button
            type="button"
            class="step"
            :class="{ done: i + 1 < current, cur: i + 1 === current }"
            :aria-current="i + 1 === current ? 'step' : undefined"
            :aria-disabled="i + 1 > reached() ? 'true' : undefined"
            :disabled="i + 1 > reached()"
            @click="i + 1 < current && emit('go', i + 1)"
          >
            <span class="n" aria-hidden="true">{{ i + 1 < current ? '✓' : i + 1 }}</span>
            <span class="lbl">{{ s }}<span class="sr-only">{{ i + 1 < current ? ' (완료)' : i + 1 === current ? ' (현재 단계)' : i + 1 > reached() ? ' (아직 진입 전)' : '' }}</span></span>
          </button>
          <span v-if="i < steps.length - 1" class="ln" :class="{ done: i + 1 < current }" aria-hidden="true" />
        </li>
      </ol>
    </div>
    <BudgetBar v-if="budget" v-bind="budget" />
  </nav>
</template>
<style scoped>
.step:disabled { cursor: not-allowed; }
</style>
