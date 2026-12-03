<script setup lang="ts">
/**
 * 2차 R2-11 (FR-311~317): 운영 현황판. 기간(기본 최근 30일)을 고르면 카드·일별 코스·지역별 코스·많이 포함된 장소를 보인다.
 */
import { computed, onMounted, ref } from 'vue';
import { ApiError } from '@/api/client';
import { adminDashboardApi } from '@/api/endpoints';
import type { AdminDashboard } from '@/api/types';
import { ROLE_LABEL } from '@/lib/permissions';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import BarChart from '@/components/charts/BarChart.vue';

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = new Date();
const from = ref(iso(new Date(today.getTime() - 29 * 86400000)));
const to = ref(iso(today));
const data = ref<AdminDashboard | null>(null);
const loading = ref(false);
const error = ref('');
async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await adminDashboardApi.get(from.value, to.value);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '현황을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
onMounted(load);
function preset(days: number) {
  to.value = iso(new Date());
  from.value = iso(new Date(Date.now() - (days - 1) * 86400000));
  void load();
}
const rangeError = computed(() => (from.value && to.value && from.value > to.value ? '시작일이 종료일보다 늦어요' : ''));
const score = (v: number | null) => (v == null ? '-' : v.toFixed(2));
const daily = computed(() => (data.value?.dailyCourses ?? []).map((d) => ({ label: d.date.slice(5).replace('-', '/'), value: d.count })));
const byRegion = computed(() => (data.value?.regionCourses ?? []).slice(0, 10).map((r) => ({ label: r.name, value: r.count })));
const roles = computed(() => Object.entries(data.value?.cards.membersByRole ?? {}).map(([r, n]) => `${ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r} ${n}`).join(' · '));
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">운영 · 현황</p>
        <h1>운영 현황판</h1>
        <p>회원·코스·만족도와 지역별 이용을 기간별로 확인해요.</p>
      </div>
    </div>
    <form class="panel row dash-filter" @submit.prevent="load">
      <AppInput v-model="from" label="시작일" type="date" />
      <AppInput v-model="to" label="종료일" type="date" :error="rangeError" />
      <AppButton type="submit" :loading="loading" :disabled="!!rangeError" :disabled-reason="rangeError">조회</AppButton>
      <div class="row" style="gap: var(--s1)">
        <AppButton size="sm" variant="ghost" @click="preset(7)">7일</AppButton>
        <AppButton size="sm" variant="ghost" @click="preset(30)">30일</AppButton>
        <AppButton size="sm" variant="ghost" @click="preset(90)">90일</AppButton>
      </div>
    </form>
    <p v-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ error }}</p>
    <div v-if="loading && !data" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 100px" /><div class="skel" style="height: 220px" /></div>
    <template v-if="data">
      <p v-if="data.empty" class="gate gate-warn" role="status" style="grid-template-columns: 1fr" data-testid="dash-empty">▲ 이 기간에는 만들어진 코스가 없어요. 기간을 넓혀 보세요.</p>
      <div class="grid g4 dash-cards" data-testid="dash-cards">
        <div class="panel"><span class="small muted">전체 회원</span><b class="num">{{ data.cards.totalMembers.toLocaleString('ko-KR') }}</b><span class="small muted">{{ roles }}</span></div>
        <div class="panel"><span class="small muted">기간 신규 회원</span><b class="num">{{ data.cards.newMembers.toLocaleString('ko-KR') }}</b></div>
        <div class="panel"><span class="small muted">기간 생성 코스</span><b class="num">{{ data.cards.courseCount.toLocaleString('ko-KR') }}</b></div>
        <div class="panel"><span class="small muted">평균 만족도 / 동선 만족도</span><b class="num">{{ score(data.cards.avgSatisfaction) }} / {{ score(data.cards.avgRouteSatisfaction) }}</b><span class="small muted">5점 만점</span></div>
      </div>
      <div class="grid g2" style="margin-top: var(--s4); align-items: start">
        <section class="panel"><BarChart title="일별 생성 코스" :data="daily" unit="건" /></section>
        <section class="panel"><BarChart title="지역별 코스 (상위 10)" :data="byRegion" unit="건" horizontal /></section>
      </div>
      <section class="panel stack" style="margin-top: var(--s4)" aria-labelledby="h-top">
        <h2 id="h-top" style="margin: 0">코스에 많이 들어간 장소</h2>
        <div class="adm-table-wrap">
          <table class="adm-table">
            <thead><tr><th scope="col">순위</th><th scope="col">장소</th><th scope="col">지역</th><th scope="col">포함 횟수</th><th scope="col">평점</th></tr></thead>
            <tbody>
              <tr v-for="(p, i) in data.topPlaces" :key="p.placeId"><td class="num">{{ i + 1 }}</td><td>{{ p.name }}</td><td>{{ p.regionName }}</td><td class="num">{{ p.includedCount }}</td><td class="num">{{ p.avgRating != null ? `★ ${p.avgRating.toFixed(1)}` : '-' }}</td></tr>
              <tr v-if="!data.topPlaces.length"><td colspan="5" class="muted">자료가 없어요.</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
<style>
.dash-filter { align-items: end; margin-bottom: var(--s4); }
.dash-cards .panel { display: flex; flex-direction: column; gap: var(--s1); }
.dash-cards b { font-size: 26px; }
</style>
