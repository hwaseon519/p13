<script setup lang="ts">
/** 2차 R2-3·R2-10 (FR-234): 좁은 화면에서만 하단에 붙는 총비용·남은 예산 요약. 본문 하단에 같은 높이의 여백을 둬 카드 버튼을 가리지 않는다. */
import { computed } from 'vue';
import { won } from '@/lib/status';

const props = defineProps<{ total: number; spent: number; perPerson?: { cost: number; remaining: number } | null }>();
const left = computed(() => props.total - props.spent);
</script>
<template>
  <div class="msum-spacer" aria-hidden="true" />
  <div class="msum" role="region" aria-label="비용 요약" data-testid="mobile-summary">
    <div><span class="small muted">총비용</span><b class="num">{{ won(spent) }}</b><span v-if="perPerson" class="small muted"> · 1인 {{ won(perPerson.cost) }}</span></div>
    <div :class="{ over: left < 0 }">
      <span class="small muted">{{ left < 0 ? '예산 초과' : '남은 예산' }}</span>
      <b class="num">{{ left < 0 ? `✕ ${won(-left)}` : won(left) }}</b>
    </div>
  </div>
</template>
<style>
.msum, .msum-spacer { display: none; }
@media (max-width: 860px) {
  .msum-spacer { display: block; height: calc(64px + env(safe-area-inset-bottom)); }
  .msum {
    display: flex; justify-content: space-between; gap: var(--s4); align-items: center;
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
    padding: var(--s3) var(--s4) calc(var(--s3) + env(safe-area-inset-bottom));
    background: var(--surface); border-top: 1px solid var(--border); box-shadow: var(--e2);
  }
  .msum > div { display: flex; flex-direction: column; }
  .msum b { font-size: 17px; }
  .msum .over b { color: var(--danger-600); }
}
</style>
