<script setup lang="ts">
import { computed } from 'vue';
import type { Comparison } from '@/api/types';
import { changedPositions, courseStats, delta } from '@/lib/compare';
import { minutes, won } from '@/lib/status';
import AppIcon from './AppIcon.vue';

/**
 * 수정 전후 비교(SD_04 U6 .cmp). 장소, 비용, 체류, 동선, 예산 초과액, 예약 영향을 나란히 보여 준다.
 * 증감은 색과 기호(▲ ▼ ＝)를 함께 쓴다.
 */
const props = defineProps<{ comparison: Comparison; beforeLabel?: string; afterLabel?: string }>();

const before = computed(() => courseStats(props.comparison.before));
const after = computed(() => courseStats(props.comparison.after));
const changed = computed(() => changedPositions(before.value.names, after.value.names));
const overBefore = computed(() => Math.max(0, props.comparison.before.budget.spent - props.comparison.before.budget.total));
const costDelta = computed(() => delta(props.comparison.costDiff, 'won'));
const stayDelta = computed(() => delta(props.comparison.stayDiff, 'min'));
const travelDelta = computed(() => delta(props.comparison.travelDiff, 'min'));
const warnings = computed(() => props.comparison.reservationWarnings ?? []);
</script>
<template>
  <div class="cmp-wrap" data-testid="compare-table">
    <div class="cmp">
      <section class="side" role="group" :aria-label="beforeLabel ?? '변경 전'">
        <h6>{{ beforeLabel ?? '변경 전' }}</h6>
        <div class="row"><span>장소</span><ol class="cmp-names"><li v-for="(n, i) in before.names" :key="i" :class="{ 'diff-hl': changed.before.includes(i) }">{{ n }}</li></ol></div>
        <div class="row"><span>비용</span><b class="num">{{ won(before.cost) }}</b></div>
        <div class="row"><span>체류</span><b class="num">{{ minutes(before.stay) }}</b></div>
        <div class="row"><span>동선(이동)</span><b class="num">{{ minutes(before.travel) }}</b></div>
        <div class="row"><span>예산 초과액</span><b class="num">{{ overBefore ? won(overBefore) : '없음' }}</b></div>
      </section>
      <div class="arrow" aria-hidden="true"><AppIcon name="arrow" /></div>
      <section class="side after" role="group" :aria-label="afterLabel ?? '변경 후'">
        <h6>{{ afterLabel ?? '변경 후' }}</h6>
        <div class="row"><span>장소</span><ol class="cmp-names"><li v-for="(n, i) in after.names" :key="i" :class="{ 'diff-hl': changed.after.includes(i) }">{{ n }}</li></ol></div>
        <div class="row"><span>비용</span><span><b class="num">{{ won(after.cost) }}</b><span class="delta" :class="costDelta.kind">{{ costDelta.symbol }} {{ costDelta.text }}</span></span></div>
        <div class="row"><span>체류</span><span><b class="num">{{ minutes(after.stay) }}</b><span class="delta" :class="stayDelta.kind">{{ stayDelta.symbol }} {{ stayDelta.text }}</span></span></div>
        <div class="row"><span>동선(이동)</span><span><b class="num">{{ minutes(after.travel) }}</b><span class="delta" :class="travelDelta.kind">{{ travelDelta.symbol }} {{ travelDelta.text }}</span></span></div>
        <div class="row">
          <span>예산 초과액</span>
          <span v-if="comparison.overBudgetBy > 0" class="cmp-bad" data-testid="over-budget">✕ <b class="num">{{ won(comparison.overBudgetBy) }}</b> 초과</span>
          <b v-else>없음</b>
        </div>
      </section>
    </div>
    <div class="cmp-resv" :class="{ warn: warnings.length }" data-testid="reservation-impact">
      <strong>예약 영향</strong>
      <ul v-if="warnings.length" role="alert">
        <li v-for="w in warnings" :key="w">▲ {{ w }}</li>
      </ul>
      <span v-else class="small muted">영향을 받는 예약이 없어요</span>
    </div>
  </div>
</template>
<style>
.cmp-wrap { display: flex; flex-direction: column; gap: var(--s3); }
.cmp-names { list-style: none; margin: 0; padding: 0; text-align: right; }
.cmp-bad { color: var(--danger-600); font-weight: 700; }
.cmp-resv { border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--s3) var(--s4); display: flex; flex-direction: column; gap: var(--s1); background: var(--surface); }
.cmp-resv.warn { background: var(--warning-50); border-color: var(--warning-600); }
.cmp-resv ul { margin: 0; padding-left: 0; list-style: none; color: var(--warning-600); font-weight: 600; font-size: 14px; }
@media (max-width: 640px) { .cmp { grid-template-columns: 1fr; gap: var(--s2); } .cmp .arrow { transform: rotate(90deg); padding: var(--s1) 0; } }
</style>
