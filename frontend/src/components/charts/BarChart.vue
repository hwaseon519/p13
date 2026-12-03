<script setup lang="ts">
/**
 * 2차 R2-11 (FR-313, FR-314): 단일 계열 막대 그래프(SVG). 범례 없이 제목이 계열을 말한다.
 * - 얇은 막대, 끝 4px 둥글게, 막대 사이 2px 이상 간격, 옅은 격자
 * - 마우스·키보드 초점 시 값 표시(툴팁), 표로 보기 전환(색·그림만으로 전달하지 않음)
 */
import { computed, ref } from 'vue';

const props = withDefaults(defineProps<{ title: string; data: { label: string; value: number }[]; unit?: string; horizontal?: boolean; height?: number }>(), { unit: '', height: 200 });
const asTable = ref(false);
const hover = ref<number | null>(null);
const max = computed(() => Math.max(1, ...props.data.map((d) => d.value)));
const nice = computed(() => {
  const m = max.value;
  const step = Math.pow(10, Math.floor(Math.log10(m)));
  return Math.ceil(m / step) * step;
});
const ticks = computed(() => [0, 0.5, 1].map((t) => Math.round(nice.value * t)));
const W = 600;
const padL = computed(() => (props.horizontal ? 120 : 36));
const padB = computed(() => (props.horizontal ? 20 : 28));
const H = computed(() => (props.horizontal ? Math.max(80, props.data.length * 28 + padB.value) : props.height));
const plotW = computed(() => W - padL.value - 12);
const plotH = computed(() => H.value - padB.value - 8);
const band = computed(() => (props.horizontal ? plotH.value : plotW.value) / Math.max(1, props.data.length));
const thick = computed(() => Math.max(2, Math.min(24, band.value - 4)));
const fmt = (v: number) => `${v.toLocaleString('ko-KR')}${props.unit}`;
const labelEvery = computed(() => (props.horizontal ? 1 : Math.ceil(props.data.length / 8)));
/** 끝만 둥근 막대 경로 */
function barPath(i: number, v: number) {
  const r = Math.min(4, thick.value / 2);
  if (props.horizontal) {
    const y = 8 + i * band.value + (band.value - thick.value) / 2;
    const w = (v / nice.value) * plotW.value;
    if (w <= 0) return '';
    const x = padL.value;
    const rr = Math.min(r, w);
    return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + thick.value - rr}Q${x + w},${y + thick.value} ${x + w - rr},${y + thick.value}H${x}Z`;
  }
  const x = padL.value + i * band.value + (band.value - thick.value) / 2;
  const h = (v / nice.value) * plotH.value;
  if (h <= 0) return '';
  const base = 8 + plotH.value;
  const rr = Math.min(r, h);
  return `M${x},${base}V${base - h + rr}Q${x},${base - h} ${x + rr},${base - h}H${x + thick.value - rr}Q${x + thick.value},${base - h} ${x + thick.value},${base - h + rr}V${base}Z`;
}
const tip = computed(() => {
  if (hover.value == null) return null;
  const d = props.data[hover.value];
  if (props.horizontal) return { x: padL.value + (d.value / nice.value) * plotW.value + 6, y: 8 + hover.value * band.value + band.value / 2, d };
  return { x: padL.value + hover.value * band.value + band.value / 2, y: 8 + plotH.value - (d.value / nice.value) * plotH.value - 8, d };
});
</script>
<template>
  <figure class="bchart">
    <figcaption class="row" style="justify-content: space-between">
      <strong>{{ title }}</strong>
      <button type="button" class="btn btn-ghost btn-sm" :aria-pressed="asTable" @click="asTable = !asTable">{{ asTable ? '그래프로 보기' : '표로 보기' }}</button>
    </figcaption>
    <p v-if="!data.length" class="muted small">이 기간에는 자료가 없어요.</p>
    <table v-else-if="asTable" class="adm-table">
      <thead><tr><th scope="col">항목</th><th scope="col">값</th></tr></thead>
      <tbody><tr v-for="d in data" :key="d.label"><td>{{ d.label }}</td><td class="num">{{ fmt(d.value) }}</td></tr></tbody>
    </table>
    <svg v-else :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`${title}: ${data.map((d) => `${d.label} ${fmt(d.value)}`).join(', ')}`" @mouseleave="hover = null">
      <g class="grid">
        <template v-for="t in ticks" :key="t">
          <line v-if="!horizontal" :x1="padL" :x2="W - 12" :y1="8 + plotH - (t / nice) * plotH" :y2="8 + plotH - (t / nice) * plotH" />
          <text v-if="!horizontal" :x="padL - 6" :y="8 + plotH - (t / nice) * plotH + 4" text-anchor="end">{{ t.toLocaleString('ko-KR') }}</text>
          <line v-else :x1="padL + (t / nice) * plotW" :x2="padL + (t / nice) * plotW" y1="8" :y2="8 + plotH" />
        </template>
      </g>
      <g>
        <g v-for="(d, i) in data" :key="d.label" tabindex="0" role="img" class="bar" :class="{ on: hover === i }" :aria-label="`${d.label} ${fmt(d.value)}`" @mouseenter="hover = i" @focus="hover = i" @blur="hover = null">
          <!-- 막대보다 넓은 감지 영역 -->
          <rect v-if="!horizontal" :x="padL + i * band" y="8" :width="band" :height="plotH" fill="transparent" />
          <rect v-else :x="padL" :y="8 + i * band" :width="plotW" :height="band" fill="transparent" />
          <path :d="barPath(i, d.value)" />
          <text v-if="horizontal" class="lbl" :x="padL - 8" :y="8 + i * band + band / 2 + 4" text-anchor="end">{{ d.label.length > 9 ? `${d.label.slice(0, 9)}…` : d.label }}</text>
          <text v-else-if="i % labelEvery === 0" class="lbl" :x="padL + i * band + band / 2" :y="H - 8" text-anchor="middle">{{ d.label }}</text>
        </g>
      </g>
      <g v-if="tip" class="tip" pointer-events="none">
        <text :x="tip.x" :y="tip.y" :text-anchor="horizontal ? 'start' : 'middle'">{{ tip.d.label }} · {{ fmt(tip.d.value) }}</text>
      </g>
    </svg>
  </figure>
</template>
<style>
.bchart { margin: 0; }
.bchart svg { width: 100%; height: auto; display: block; overflow: visible; }
.bchart .grid line { stroke: var(--border); stroke-width: 1; }
.bchart text { fill: var(--text-3); font-size: 11px; font-family: var(--font); }
.bchart .bar path { fill: var(--action); }
.bchart .bar.on path { fill: var(--primary-800); }
.bchart .bar:focus { outline: none; }
.bchart .bar:focus-visible path { stroke: var(--text); stroke-width: 2; }
.bchart .lbl { fill: var(--text-2); }
.bchart .tip text { fill: var(--text); font-weight: 700; font-size: 13px; paint-order: stroke; stroke: var(--surface); stroke-width: 4px; }
</style>
