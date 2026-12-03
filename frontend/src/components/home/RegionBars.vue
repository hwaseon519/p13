<script setup lang="ts">
import { computed } from 'vue';
import type { RegionBar } from '@/lib/ui-types';
import StatusBadge from '../StatusBadge.vue';

const props = withDefaults(defineProps<{ regions: RegionBar[]; threshold?: number }>(), { threshold: 30 });
const max = computed(() => Math.max(props.threshold, ...props.regions.map((r) => r.activePlaceCount), 1));
const pct = (n: number) => Math.round((n / max.value) * 100);
const mark = computed(() => Math.round((props.threshold / max.value) * 100));
</script>
<template>
  <ul class="rbars" aria-label="지역별 등록 장소 수">
    <li v-for="r in regions" :key="r.regionCode" class="rbar">
      <div class="rbar-name">{{ r.name }}</div>
      <div class="rbar-track" aria-hidden="true">
        <div class="rbar-fill" :class="r.passed ? 'ok' : 'low'" :style="{ width: `${pct(r.activePlaceCount)}%` }" />
        <span class="rbar-mark" :style="{ left: `${mark}%` }" />
      </div>
      <div class="rbar-n num">{{ r.activePlaceCount }}곳</div>
      <StatusBadge v-if="r.passed" kind="success" label="코스 생성 가능" />
      <StatusBadge v-else kind="warning" label="장소 부족" />
    </li>
  </ul>
</template>
<style>
.rbars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s3); }
.rbar { display: grid; grid-template-columns: 110px 1fr 56px 130px; gap: var(--s3); align-items: center; }
.rbar-name { font-weight: 600; }
.rbar-track { position: relative; height: 10px; border-radius: var(--r-full); background: var(--surface-2); }
.rbar-fill { height: 100%; border-radius: var(--r-full); }
.rbar-fill.ok { background: var(--success-500); }
.rbar-fill.low { background: var(--warning-500); }
.rbar-mark { position: absolute; top: -4px; width: 2px; height: 18px; background: var(--text-3); }
.rbar-n { text-align: right; font-weight: 700; }
@media (max-width: 640px) { .rbar { grid-template-columns: 1fr auto; } .rbar-track { grid-column: 1 / -1; order: 3; } }
</style>
