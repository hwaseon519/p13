<script setup lang="ts">
import { computed } from 'vue';
import { won } from '@/lib/status';

/** 2차 R2-3 (FR-233): perPerson이 있으면 1인 금액을 함께 보인다. 1차 경고 규칙은 그대로다. */
const props = defineProps<{ total: number; spent: number; remaining?: number; perPerson?: { cost: number; remaining: number } | null }>();
const left = computed(() => props.remaining ?? props.total - props.spent);
const pct = computed(() => (props.total > 0 ? Math.min(100, Math.max(0, Math.round((props.spent / props.total) * 100))) : 0));
// FR-090: 잔여가 0 이하이면 경고, 10% 이하이면 주의
const state = computed(() => (left.value <= 0 ? 'over' : props.total > 0 && left.value / props.total <= 0.1 ? 'warn' : 'ok'));
</script>
<template>
  <div class="budget" :class="state" data-testid="budget-bar">
    <div class="budget-row">
      <span>예산 잔여</span>
      <b class="num">{{ won(left) }}<span v-if="perPerson" class="small muted" data-testid="budget-per-person"> (1인 {{ won(perPerson.remaining) }})</span></b>
    </div>
    <div class="budget-track" role="progressbar" aria-label="예산 사용률" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="pct" :aria-valuetext="`${pct}% 사용`">
      <div class="budget-fill" :style="{ width: `${pct}%` }" />
    </div>
    <div class="budget-row small muted">
      <span>사용 {{ won(spent) }} / 전체 {{ won(total) }}<template v-if="perPerson"> · 1인 {{ won(perPerson.cost) }}</template></span>
      <span v-if="state === 'over'" data-testid="budget-warning" style="color: var(--danger-600); font-weight: 700">✕ 예산을 초과했습니다</span>
      <span v-else-if="state === 'warn'" style="color: var(--warning-600); font-weight: 700">▲ 예산이 거의 남지 않았습니다</span>
    </div>
  </div>
</template>
