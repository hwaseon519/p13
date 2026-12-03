<script setup lang="ts">
/** 2차 R2-8 (FR-284, FR-285): 날씨 반영 요약. 강수 형태를 기호와 글로 함께 보인다(색만으로 구분하지 않음). */
import { computed } from 'vue';
import type { WeatherSummaryInfo } from '@/api/types';

const props = defineProps<{ weather?: WeatherSummaryInfo | null; weatherApplied?: boolean }>();
const SYMBOL: Record<string, string> = { rain: '☂', snow: '❄', mixed: '☂❄', none: '☀' };
const kind = computed(() => {
  if (!props.weather) return props.weatherApplied === false ? 'off' : null;
  if (!props.weather.applied) return 'off';
  return props.weather.precipType && props.weather.precipType !== 'none' ? 'wet' : 'dry';
});
</script>
<template>
  <p v-if="kind === 'off'" class="gate gate-warn" role="note" style="grid-template-columns: 1fr" data-testid="weather-summary">
    <span>▲ 날씨 정보를 가져오지 못해 이번 코스에는 날씨를 반영하지 못했어요. 방문 전에 예보를 한 번 더 확인해 주세요.</span>
  </p>
  <p v-else-if="kind" class="wsum" :class="kind" role="note" data-testid="weather-summary">
    <span aria-hidden="true" class="wsum-ic">{{ SYMBOL[weather!.precipType ?? 'none'] }}</span>
    <span>{{ weather!.message }}</span>
  </p>
</template>
<style>
.wsum { display: flex; gap: var(--s2); align-items: center; margin: 0; padding: var(--s2) var(--s3); border-radius: var(--r-md); font-weight: 600; }
.wsum.wet { background: var(--warning-50); color: var(--warning-600); }
.wsum.dry { background: var(--success-50); color: var(--success-600); }
.wsum-ic { font-size: 18px; }
</style>
