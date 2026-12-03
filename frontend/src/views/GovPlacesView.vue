<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ApiError } from '@/api/client';
import { govApi } from '@/api/endpoints';
import type { PlaceView } from '@/api/types';
import { GOV_CATEGORIES, emptyGovForm, eventEnded, missingItems, toGovPayload, validateGov, type GovForm } from '@/lib/gov-form';
import { kstNow } from '@/lib/modify';
import { NEXT_ACTION_TEXT } from '@/lib/gate-actions';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import SegmentedControl from '@/components/SegmentedControl.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** S8 지역 관광 정보 등록(FR-075~078). 지자체 등록 장소도 광고 표시 없이 같은 기준으로 추천된다. */
const ui = useUiStore();
const form = ref<GovForm>(emptyGovForm());
const errors = ref<Record<string, string>>({});
const topError = ref('');
const busy = ref(false);
const list = ref<PlaceView[]>([]);
const listLoading = ref(true);
const listError = ref('');
const dup = ref<{ existing: PlaceView; candidates: PlaceView[] } | null>(null);
const mergeTarget = ref<number | null>(null);
const done = ref<{ merged: boolean; name: string } | null>(null);
const today = kstNow().date;

async function loadList() {
  listLoading.value = true;
  listError.value = '';
  try {
    list.value = await govApi.list();
  } catch (e) {
    listError.value = e instanceof ApiError ? e.message : '등록 목록을 불러오지 못했습니다';
  } finally {
    listLoading.value = false;
  }
}
onMounted(loadList);

const missing = computed(() => missingItems(form.value));
const IO = [{ value: 'indoor', label: '실내' }, { value: 'outdoor', label: '실외' }, { value: 'both', label: '실내·실외' }];

async function submit(resolution?: 'merge' | 'separate') {
  topError.value = '';
  done.value = null;
  errors.value = validateGov(form.value);
  if (Object.keys(errors.value).length) {
    (document.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus();
    return;
  }
  busy.value = true;
  try {
    const body = { ...toGovPayload(form.value), ...(resolution ? { duplicateResolution: resolution } : {}), ...(resolution === 'merge' && mergeTarget.value ? { mergeTargetPlaceId: mergeTarget.value } : {}) };
    await govApi.register(body);
    done.value = { merged: resolution === 'merge', name: form.value.name };
    ui.toast(resolution === 'merge' ? '기존 장소에 병합했어요' : '관광 정보를 등록했어요', 'success');
    dup.value = null;
    form.value = emptyGovForm();
    await loadList();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'DUPLICATE_PLACE') {
      const cands = (e.extra.candidates ?? (e.extra.existing ? [e.extra.existing] : [])) as PlaceView[];
      dup.value = { existing: (e.extra.existing ?? cands[0]) as PlaceView, candidates: cands };
      mergeTarget.value = cands[0]?.placeId ?? null;
    } else if (e instanceof ApiError) {
      if (e.fields) errors.value = { ...e.fields };
      topError.value = e.message;
    } else topError.value = '등록하지 못했습니다. 입력한 내용은 그대로 두었어요. 잠시 후 다시 시도해 주세요';
  } finally {
    busy.value = false;
  }
}
const hours = (p: { openTime?: string | null; closeTime?: string | null }) => (p.openTime && p.closeTime ? `${p.openTime}~${p.closeTime}` : '입력 없음');
const event = (p: { eventStart?: string | null; eventEnd?: string | null }) => (p.eventStart && p.eventEnd ? `${p.eventStart}~${p.eventEnd}` : '상시');
const catLabel = (c: string) => GOV_CATEGORIES.find((x) => x.value === c)?.label ?? c;
const rows = computed(() => {
  const d = dup.value?.candidates.find((c) => c.placeId === mergeTarget.value) ?? dup.value?.existing;
  if (!d) return [];
  const f = form.value;
  return [
    { k: '장소명', mine: f.name, theirs: d.name },
    { k: '주소', mine: f.address, theirs: d.address ?? '' },
    { k: '업종', mine: catLabel(f.category), theirs: d.categoryLabel ?? catLabel(d.category) },
    { k: '영업시간', mine: f.openTime && f.closeTime ? `${f.openTime}~${f.closeTime}` : '입력 없음', theirs: hours(d) },
    { k: '행사 기간', mine: f.eventStart && f.eventEnd ? `${f.eventStart}~${f.eventEnd}` : '상시', theirs: event(d) },
    { k: '설명', mine: f.description || '입력 없음', theirs: d.description || '없음' },
  ];
});
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">S8 · 지역 관광 정보</p>
        <h1>관광 정보 등록</h1>
        <p>우리 지역의 관광지·행사를 등록해요. 등록한 장소는 광고 표시 없이 다른 장소와 같은 기준으로 추천돼요.</p>
      </div>
    </div>

    <div class="grid g2 gov-grid" style="align-items: start">
      <form class="stack" novalidate aria-labelledby="h-gov" @submit.prevent="submit()">
        <h2 id="h-gov" style="margin: 0">새 장소 등록</h2>
        <p v-if="topError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ topError }}</p>
        <div v-if="done" class="gate gate-review" role="status" style="grid-template-columns: 1fr" data-testid="done"><span>✓ {{ done.merged ? `${done.name}: 기존 장소의 빈 항목에 병합했어요` : `${done.name}을(를) 등록했어요` }}. 추천 후보로 바로 쓰여요.</span></div>

        <section class="panel stack" aria-labelledby="h-g1">
          <h3 id="h-g1" style="margin: 0">기본 정보</h3>
          <AppInput v-model="form.name" label="장소명" required maxlength="100" :error="errors.name" />
          <AppSelect v-model="form.category" label="업종" required placeholder="업종을 선택하세요" :options="GOV_CATEGORIES" :error="errors.category" />
          <div class="field">
            <span class="lbl">실내·실외 <span class="req" aria-hidden="true">*</span></span>
            <SegmentedControl v-model="form.indoorOutdoor" label="실내·실외" :options="IO" />
            <span v-if="errors.indoorOutdoor" class="err" role="alert">⚠ {{ errors.indoorOutdoor }}</span>
          </div>
          <AppInput v-model="form.description" label="설명" multiline maxlength="2000" />
        </section>

        <section class="panel stack" aria-labelledby="h-g2">
          <h3 id="h-g2" style="margin: 0">위치</h3>
          <AppInput v-model="form.address" label="주소" required maxlength="300" :error="errors.address" />
          <div class="grid g2">
            <AppInput v-model="form.latitude" label="위도" type="number" step="any" inputmode="decimal" required placeholder="예: 37.5665" :error="errors.latitude" />
            <AppInput v-model="form.longitude" label="경도" type="number" step="any" inputmode="decimal" required placeholder="예: 126.9780" :error="errors.longitude" />
          </div>
          <p class="small muted" style="margin: 0">지도에서 위치 찾기는 아직 지원하지 않아요. 주소와 함께 위도·경도를 직접 입력해 주세요.</p>
        </section>

        <section class="panel stack" aria-labelledby="h-g3">
          <h3 id="h-g3" style="margin: 0">운영 정보</h3>
          <div class="grid g2"><AppInput v-model="form.openTime" label="영업 시작" type="time" :error="errors.openTime" /><AppInput v-model="form.closeTime" label="영업 종료" type="time" :error="errors.closeTime" /></div>
          <div class="grid g2"><AppInput v-model="form.eventStart" label="행사 시작일" type="date" :error="errors.eventStart" /><AppInput v-model="form.eventEnd" label="행사 종료일" type="date" :error="errors.eventEnd" help="종료일 다음 날부터 추천에서 빠져요" /></div>
          <AppInput v-model="form.phone" label="전화번호" type="tel" maxlength="20" />
        </section>

        <div class="panel" aria-live="polite" data-testid="missing">
          <h3>입력 점검</h3>
          <p v-if="!missing.required.length" class="small" style="color: var(--success-600); margin: 0">✓ 필수 항목을 모두 입력했어요.</p>
          <p v-else class="small" style="color: var(--danger-600); font-weight: 600; margin: 0">✕ 비어 있는 필수 항목: {{ missing.required.join(', ') }}</p>
          <p v-if="missing.optional.length" class="small muted" style="margin: var(--s1) 0 0">▲ 비어 있는 선택 항목: {{ missing.optional.join(', ') }}</p>
        </div>

        <div class="row" style="justify-content: flex-end">
          <AppButton type="submit" size="lg" :loading="busy">등록</AppButton>
        </div>
      </form>

      <section class="stack" aria-labelledby="h-list">
        <h2 id="h-list" style="margin: 0">우리 기관이 등록한 장소</h2>
        <p v-if="listError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ listError }} <AppButton size="sm" variant="tertiary" @click="loadList">다시 시도</AppButton></p>
        <div v-else-if="listLoading" class="skel" style="height: 120px" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span></div>
        <p v-else-if="!list.length" class="panel muted">아직 등록한 장소가 없어요.</p>
        <ul v-else class="stack" style="list-style: none; padding: 0; margin: 0" aria-label="등록한 장소">
          <li v-for="p in list" :key="p.placeId" class="panel">
            <div class="row" style="justify-content: space-between">
              <strong>{{ p.name }}</strong>
              <span class="row" style="gap: var(--s1)">
                <StatusBadge v-if="eventEnded(p.eventEnd, today)" kind="neutral" label="행사 종료(추천 제외)" />
                <StatusBadge v-else kind="success" label="추천 후보" />
                <StatusBadge v-if="p.staleWarning" kind="warning" label="정보 갱신 오래됨" />
              </span>
            </div>
            <p class="small muted" style="margin: var(--s1) 0 0">{{ p.categoryLabel ?? catLabel(p.category) }} · {{ p.address }}</p>
            <p class="small muted" style="margin: 0">영업 {{ hours(p) }} · 행사 {{ event(p) }}</p>
          </li>
        </ul>
      </section>
    </div>

    <!-- 중복 비교(FR-076) -->
    <div v-if="dup" class="panel stack" style="margin-top: var(--s6); border: 2px solid var(--warning-600)" role="alertdialog" aria-labelledby="h-dup" data-testid="duplicate">
      <h2 id="h-dup" style="margin: 0">같은 장소가 이미 있어요</h2>
      <p style="margin: 0">같은 이름과 위치(50m 안)의 장소가 등록돼 있어요. 기존 정보와 비교하고 방법을 골라 주세요.</p>
      <fieldset v-if="dup.candidates.length > 1" class="slots">
        <legend>병합할 기존 장소</legend>
        <label v-for="c in dup.candidates" :key="c.placeId" style="display: flex; gap: var(--s3); align-items: center; cursor: pointer">
          <input v-model="mergeTarget" type="radio" name="merge" :value="c.placeId" style="width: 20px; height: 20px; accent-color: var(--action)" /><span>{{ c.name }} · {{ c.address }}</span>
        </label>
      </fieldset>
      <div class="scroll-x">
        <table class="t">
          <caption class="sr-only">입력한 정보와 기존 정보 비교</caption>
          <thead><tr><th scope="col">항목</th><th scope="col">내가 입력한 값</th><th scope="col">기존 값</th></tr></thead>
          <tbody><tr v-for="r in rows" :key="r.k"><th scope="row">{{ r.k }}</th><td>{{ r.mine }}</td><td>{{ r.theirs }}</td></tr></tbody>
        </table>
      </div>
      <p class="small muted" style="margin: 0">{{ NEXT_ACTION_TEXT.merge }}: 기존 장소의 비어 있는 항목만 채우고, 이미 있는 값(특히 매장이 직접 입력한 영업정보)은 덮어쓰지 않아요. {{ NEXT_ACTION_TEXT.separate }}: 같은 이름의 새 장소가 따로 생겨요.</p>
      <div class="row">
        <AppButton :loading="busy" :disabled="!mergeTarget" disabled-reason="병합할 기존 장소를 선택해 주세요" @click="submit('merge')">기존 장소에 병합</AppButton>
        <AppButton variant="tertiary" :loading="busy" @click="submit('separate')">별도로 등록</AppButton>
        <AppButton variant="ghost" @click="dup = null">입력으로 돌아가기</AppButton>
      </div>
    </div>
  </div>
</template>
<style>
@media (max-width: 860px) { .gov-grid { grid-template-columns: 1fr; } }
</style>
