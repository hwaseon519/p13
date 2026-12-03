<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { dashboardApi, regionApi } from '@/api/endpoints';
import type { DashboardOverview } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { FEATURES } from '@/lib/features';
import AppButton from '@/components/AppButton.vue';
import StatCard from '@/components/home/StatCard.vue';
import RegionBars from '@/components/home/RegionBars.vue';
import type { RegionBar } from '@/lib/ui-types';
import FeatureCard from '@/components/home/FeatureCard.vue';
import FlowDiagram from '@/components/home/FlowDiagram.vue';
import MyPanel from '@/components/home/MyPanel.vue';

const auth = useAuthStore();
const overview = ref<DashboardOverview | null>(null);
const regions = ref<RegionBar[]>([]);
const loading = ref(true);
const error = ref(false);

async function load() {
  loading.value = true;
  error.value = false;
  try {
    overview.value = await dashboardApi.overview();
    regions.value = overview.value.regions ?? [];
  } catch {
    error.value = true;
  }
  // 요약에 지역 목록이 없으면 지역 API로 대신 채운다.
  if (!regions.value.length) {
    try {
      const list = await regionApi.list();
      const av = await Promise.all(list.map((r) => regionApi.availability(r.regionCode).catch(() => null)));
      regions.value = list.map((r, i) => ({ regionCode: r.regionCode, name: r.name, activePlaceCount: av[i]?.activePlaceCount ?? 0, passed: av[i]?.passed ?? false }));
      if (error.value && regions.value.length) error.value = false;
    } catch {
      /* 아래 오류 안내가 보인다 */
    }
  }
  loading.value = false;
}
onMounted(load);

const o = computed(() => overview.value);
const num = (v: number | null | undefined) => (v == null ? '-' : v.toLocaleString('ko-KR'));
const stats = computed(() => [
  { label: '지역 수', icon: 'pin', value: num(o.value?.regionCount ?? (regions.value.length || null)) },
  { label: '등록 장소 수', icon: 'store', value: num(o.value?.placeCount ?? (regions.value.length ? regions.value.reduce((s, r) => s + r.activePlaceCount, 0) : null)) },
  { label: '생성된 코스', icon: 'sparkle', value: num(o.value?.courseCount) },
  { label: '평균 평점', icon: 'star', value: o.value?.avgRating != null ? o.value.avgRating.toFixed(1) : '-' },
  { label: '후기 수', icon: 'heart', value: num(o.value?.reviewCount) },
]);
</script>
<template>
  <div>
    <section class="home-hero" aria-labelledby="hero-h">
      <div class="container home-hero-in">
        <div>
          <p class="eyebrow">AI 맞춤 하루코스</p>
          <!-- 2차 R2-1 (FR-211~213): 슬로건과 보조 문구 -->
          <h1 id="hero-h" class="slogan" data-testid="slogan">끝내주는 하루를 선사해줄게.</h1>
          <p class="lead" data-testid="slogan-lead">당신의 취향과 지갑 사정까지 고려해, 예산 안에서 최고의 하루를 설계해 드립니다.</p>
          <div class="row">
            <AppButton to="/courses/new" size="lg">코스 만들기</AppButton>
            <AppButton v-if="!auth.isLoggedIn" to="/my/courses" size="lg" variant="tertiary">내 코스 보기</AppButton>
          </div>
        </div>
      </div>
    </section>

    <div class="container page stack" style="gap: var(--s10)">
      <MyPanel v-if="auth.isLoggedIn" />

      <section aria-labelledby="stat-h">
        <h2 id="stat-h" class="sr-only">서비스 현황</h2>
        <div class="grid g5">
          <StatCard v-for="s in stats" :key="s.label" v-bind="s" :loading="loading" />
        </div>
        <p v-if="error && !loading" class="small" role="status" style="color: var(--warning-600); margin-top: var(--s3)">
          ▲ 서비스 현황 일부를 불러오지 못했어요. <button type="button" class="btn btn-ghost btn-sm" @click="load">다시 시도</button>
        </p>
      </section>

      <section class="panel" aria-labelledby="reg-h">
        <h2 id="reg-h">지역별 장소 수</h2>
        <p class="small muted">세로 선은 코스를 만들 수 있는 최소 장소 수(30곳)예요. 그보다 적은 지역은 코스를 만들 수 없어요.</p>
        <p v-if="loading" class="muted" role="status">불러오는 중…</p>
        <RegionBars v-else-if="regions.length" :regions="regions" />
        <p v-else class="muted">표시할 지역이 아직 없어요.</p>
      </section>

      <section aria-labelledby="feat-h">
        <h2 id="feat-h">주요 기능</h2>
        <div class="grid g4">
          <FeatureCard v-for="f in FEATURES" :key="f.id" :feature="f" />
        </div>
      </section>

      <section aria-labelledby="flow-h">
        <h2 id="flow-h">서비스 흐름</h2>
        <FlowDiagram />
      </section>
    </div>
  </div>
</template>
<style>
.home-hero { background: linear-gradient(135deg, var(--primary-50), var(--surface) 55%, var(--accent-50)); border-bottom: 1px solid var(--border); padding: var(--s16) 0 var(--s12); }
.home-hero h1 { font-size: var(--fs-slogan); font-weight: 800; color: var(--action-text); margin-top: var(--s2); word-break: keep-all; }
.home-hero .lead { font-size: 17px; color: var(--text-2); max-width: 560px; margin-bottom: var(--s6); }
@media (max-width: 640px) { .home-hero { padding: var(--s8) 0; } }
</style>
