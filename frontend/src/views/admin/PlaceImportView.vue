<script setup lang="ts">
/**
 * 2차 R2-12 (FR-327~329): CSV 장소 일괄 등록. 양식 내려받기 → 파일 올려 미리보기(행별 오류·경고) → 확정.
 * 오류 행은 저장하지 않는다. 미리보기는 정해진 시간이 지나면 만료되어 다시 올려야 한다.
 */
import { computed, ref } from 'vue';
import { ApiError } from '@/api/client';
import { adminPlaceApi } from '@/api/endpoints';
import type { ImportJob } from '@/api/types';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import StatusBadge from '@/components/StatusBadge.vue';

const ui = useUiStore();
const fileName = ref('');
const csv = ref('');
const job = ref<ImportJob | null>(null);
const busy = ref<'' | 'preview' | 'commit'>('');
const error = ref('');
const onlyProblems = ref(false);
const MAX_BYTES = 2 * 1024 * 1024;

async function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  job.value = null;
  error.value = '';
  csv.value = '';
  fileName.value = file?.name ?? '';
  if (!file) return;
  if (file.size > MAX_BYTES) {
    error.value = '파일이 2MB를 넘어요. 나눠서 올려 주세요';
    return;
  }
  csv.value = await file.text();
}
async function preview() {
  busy.value = 'preview';
  error.value = '';
  try {
    job.value = await adminPlaceApi.preview(csv.value);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '파일을 확인하지 못했어요';
  } finally {
    busy.value = '';
  }
}
async function commit() {
  if (!job.value) return;
  busy.value = 'commit';
  error.value = '';
  try {
    job.value = await adminPlaceApi.commit(job.value.jobId);
    ui.toast(`${job.value.successRows ?? 0}곳을 등록했어요`, 'success');
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '등록하지 못했어요';
  } finally {
    busy.value = '';
  }
}
const rows = computed(() => (job.value?.rows ?? []).filter((r) => !onlyProblems.value || r.status !== 'valid'));
const commitBlocked = computed(() => {
  if (!job.value) return '먼저 파일을 올려 확인해 주세요';
  if (job.value.status === 'committed') return '이미 등록을 마친 작업이에요';
  if (job.value.status === 'expired') return '미리보기 시간이 지났어요. 파일을 다시 올려 주세요';
  if (!job.value.validRows) return '등록할 수 있는 행이 없어요. 오류를 고쳐 다시 올려 주세요';
  return '';
});
const KIND = { valid: 'success', warning: 'warning', error: 'danger' } as const;
const LABEL = { valid: '정상', warning: '경고', error: '오류' } as const;
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">운영 · 장소 관리</p>
        <h1>CSV 일괄 등록</h1>
        <p>양식에 맞춰 작성한 CSV 파일을 올리면 저장 전에 행마다 검사 결과를 보여 줘요.</p>
      </div>
      <a class="btn btn-tertiary" :href="adminPlaceApi.templateUrl()" download data-testid="template-link">양식 내려받기</a>
    </div>

    <section class="panel stack" aria-labelledby="h-up">
      <h2 id="h-up" style="margin: 0">1. 파일 올리기</h2>
      <label class="stack" style="gap: var(--s1)">
        <span class="small" style="font-weight: 700">CSV 파일 (UTF-8, 2MB 이하)</span>
        <input type="file" accept=".csv,text/csv" data-testid="csv-file" @change="onFile" />
      </label>
      <p v-if="fileName" class="small muted" style="margin: 0">{{ fileName }}</p>
      <div class="row">
        <AppButton :loading="busy === 'preview'" :disabled="!csv" disabled-reason="CSV 파일을 고르면 확인할 수 있어요" data-testid="preview" @click="preview">확인하기</AppButton>
      </div>
      <p v-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ error }}</p>
    </section>

    <section v-if="job" class="panel stack" aria-labelledby="h-res" style="margin-top: var(--s4)" data-testid="import-result">
      <h2 id="h-res" style="margin: 0">2. 검사 결과</h2>
      <p style="margin: 0" role="status">
        전체 <b>{{ job.totalRows }}</b>행 · 등록 가능 <b>{{ job.validRows }}</b>행(경고 {{ job.warningRows }}) · 오류 <b>{{ job.errorRows }}</b>행
        <template v-if="job.status === 'committed'"> · <strong style="color: var(--success-600)">✓ 등록 {{ job.successRows }}곳, 실패 {{ job.failedRows ?? 0 }}곳</strong></template>
      </p>
      <label class="row small"><input v-model="onlyProblems" type="checkbox" /> 오류·경고 행만 보기</label>
      <div class="adm-table-wrap">
        <table class="adm-table" aria-label="행별 검사 결과">
          <thead><tr><th scope="col">행</th><th scope="col">장소</th><th scope="col">결과</th><th scope="col">내용</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.line">
              <td class="num">{{ r.line }}</td>
              <td>{{ r.name || '(이름 없음)' }}</td>
              <td><StatusBadge :kind="KIND[r.status]" :label="LABEL[r.status]" /></td>
              <td><ul v-if="r.messages.length" style="margin: 0; padding-left: var(--s4)"><li v-for="m in r.messages" :key="m">{{ m }}</li></ul><span v-else class="muted">-</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <h2 style="margin: 0">3. 등록</h2>
      <p class="small muted" style="margin: 0">오류 행은 건너뛰고 정상·경고 행만 등록해요.</p>
      <div class="row">
        <AppButton :loading="busy === 'commit'" :disabled="!!commitBlocked" :disabled-reason="commitBlocked" data-testid="commit" @click="commit">{{ job.validRows }}곳 등록</AppButton>
        <AppButton variant="tertiary" to="/admin/places">장소 관리로</AppButton>
      </div>
      <p v-if="commitBlocked && job.status !== 'previewed'" class="small muted" style="margin: 0">{{ commitBlocked }}</p>
    </section>
  </div>
</template>
