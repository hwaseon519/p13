<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ApiError } from '@/api/client';
import { modifyApi } from '@/api/endpoints';
import type { CourseSummary } from '@/api/types';
import { COURSE_STATUS, won } from '@/lib/status';
import AppButton from '@/components/AppButton.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** 버전 이력(FR-035): 수정·재구성한 이전 코스와 변경 사유를 하나의 코스로 이어서 보여 준다. */
const props = defineProps<{ courseCode: string }>();
const items = ref<CourseSummary[]>([]);
const loading = ref(true);
const error = ref('');
const notFound = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    items.value = await modifyApi.versions(props.courseCode);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else error.value = e instanceof ApiError ? e.message : '이력을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, load, { immediate: true });

const sorted = computed(() => [...items.value].sort((a, b) => b.versionNo - a.versionNo));
const when = (s?: string) => (s ? new Date(s).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '');
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">변경 이력 · {{ courseCode }}</p>
        <h1>이 코스가 바뀐 과정</h1>
        <p>수정하거나 다시 만든 버전이 최신 순서로 이어져 있어요. 이전 버전은 보관만 하고 되돌릴 수는 없어요.</p>
      </div>
      <AppButton variant="tertiary" :to="`/courses/${courseCode}`">코스 결과로</AppButton>
    </div>

    <div v-if="notFound" class="panel stack"><h2 style="margin: 0">코스를 찾을 수 없어요</h2><AppButton to="/my/courses">내 코스</AppButton></div>
    <p v-else-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ error }} <AppButton size="sm" variant="tertiary" @click="load">다시 시도</AppButton></p>
    <div v-else-if="loading" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 80px" /><div class="skel" style="height: 80px" /></div>
    <ol v-else class="history" aria-label="버전 이력">
      <li v-for="(v, i) in sorted" :key="v.versionNo" class="panel" :class="{ current: i === 0 }">
        <div class="row" style="justify-content: space-between">
          <div class="row">
            <strong>버전 {{ v.versionNo }}</strong>
            <StatusBadge v-if="i === 0" kind="info" label="현재" symbol="●" />
            <StatusBadge :kind="COURSE_STATUS[v.status].kind" :label="COURSE_STATUS[v.status].label" />
          </div>
          <span class="small muted">{{ when(v.createdAt) }}</span>
        </div>
        <p style="margin: var(--s2) 0 0">{{ v.changeReason ?? (v.versionNo === 1 ? '처음 만든 코스' : '변경 사유가 기록되지 않았어요') }}</p>
        <p class="small muted" style="margin: var(--s1) 0 0">총 {{ won(v.totalCost) }}<template v-if="v.visitDate"> · 방문일 {{ v.visitDate }}</template></p>
      </li>
      <li v-if="!sorted.length" class="muted">이력이 없어요.</li>
    </ol>
  </div>
</template>
<style>
.history { list-style: none; margin: 0; padding: 0 0 0 var(--s5); display: flex; flex-direction: column; gap: var(--s3); border-left: 3px solid var(--border-strong); }
.history li.current { border: 2px solid var(--action); }
</style>
