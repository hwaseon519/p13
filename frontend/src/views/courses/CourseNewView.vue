<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, GateError } from '@/api/client';
import { regionApi, courseApi, modifyApi } from '@/api/endpoints';
import type { AffectedReservation, GateInfo, Province, Region, RegionAvailability } from '@/api/types';
import { needsDiagnosis } from '@/lib/taste';
import { clearDraft } from '@/composables/useDraft';
import { useDraft } from '@/composables/useDraft';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { ACTIVITIES, COMPANIONS, FOODS, MOODS, TRANSPORTS, defaultForm, localDate, toRequest, totalBudget, validateForm, type CourseForm } from '@/lib/course-form';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import RegionPicker from '@/components/RegionPicker.vue';
import GateBlock from '@/components/GateBlock.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import SegmentedControl from '@/components/SegmentedControl.vue';
import ChipGroup from '@/components/ChipGroup.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import TasteDiagnosis from '@/components/TasteDiagnosis.vue';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();
const route = useRoute();
/** "조건 다시 정하기"로 들어온 경우 코스 코드. 제출하면 새로 만들지 않고 같은 코드의 새 버전을 만든다(FR-034). */
const regenCode = typeof route.query.regenerate === 'string' ? route.query.regenerate : '';
const cancelList = ref<AffectedReservation[]>([]);
const cancelDlg = ref(false);
const showDiagnosis = computed(() => needsDiagnosis(auth.me));
function applyDiagnosis(v: { foods: string[]; activities: string[] }) {
  form.value.foods = [...new Set([...form.value.foods, ...v.foods])];
  form.value.activities = [...new Set([...form.value.activities, ...v.activities])];
}

const { form, restored } = useDraft<CourseForm>('course-new', defaultForm);
const regions = ref<Region[]>([]);
const provinces = ref<Province[]>([]);
const provinceNotReady = ref(false);
const regionsError = ref('');
const avail = ref<RegionAvailability | null>(null);
const checking = ref(false);
const gate = ref<GateInfo | null>(null); // G0 또는 제출 중 받은 게이트
const errors = ref<Record<string, string>>({});
const submitting = ref(false);
const topError = ref('');

// 로그인 회원이 이미 취향·동행자 정보에 동의했다면 동의 체크를 미리 켜 둔다.
onMounted(async () => {
  if (regenCode) ui.toast('이전 조건을 불러왔어요. 바꿀 항목만 고쳐 주세요(음식·활동 취향은 다시 골라 주세요)', 'info', 6000);
  else if (restored) ui.toast('입력하던 조건을 불러왔어요', 'info');
  if (auth.me && !form.value.consented && auth.me.consents.some((c) => c === 'preference' || c === 'companion')) form.value.consented = true;
  try {
    [regions.value, provinces.value] = await Promise.all([regionApi.list(), regionApi.provinces()]);
  } catch (e) {
    regionsError.value = e instanceof ApiError ? e.message : '지역 목록을 불러오지 못했습니다';
  }
  if (form.value.regionCode) void checkRegion();
});

let seq = 0;
/** 지역을 고르면 즉시 G0(활성 장소 수)을 판정한다. */
async function checkRegion() {
  const code = form.value.regionCode;
  const my = ++seq;
  avail.value = null;
  gate.value = null;
  if (!code) return;
  checking.value = true;
  try {
    const a = await regionApi.availability(code, form.value.includeNearby);
    if (my !== seq) return;
    avail.value = a;
    if (!a.passed) {
      gate.value = a.block ?? {
        gate: 'G0',
        reason: `선택한 지역의 등록 장소가 ${a.activePlaceCount}곳뿐이라 코스를 만들 수 없습니다`,
        releaseActor: 'user',
        nextActions: ['인근 지역을 포함해 다시 확인하거나 다른 지역을 선택하세요'],
      };
    }
  } catch (e) {
    if (my === seq) topError.value = e instanceof ApiError ? e.message : '지역 정보를 확인하지 못했습니다';
  } finally {
    if (my === seq) checking.value = false;
  }
}
watch(() => form.value.regionCode, () => {
  form.value.includeNearby = false;
  void checkRegion();
});

function includeNearby() {
  form.value.includeNearby = true;
  void checkRegion();
}
function chooseOther() {
  form.value.regionCode = '';
  form.value.includeNearby = false;
  document.getElementById('sec-region')?.scrollIntoView({ block: 'center' });
  (document.querySelector('#sec-region [data-testid="district"]') as HTMLElement | null)?.focus();
}

const blocked = computed(() => !!gate.value && gate.value.gate === 'G0');
const regionName = computed(() => regions.value.find((r) => r.regionCode === form.value.regionCode)?.name ?? '');
const disabledReason = computed(() => {
  if (provinceNotReady.value) return '고른 시·도는 아직 준비 중이에요. 다른 시·도를 고르면 해제돼요';
  if (checking.value) return '지역의 장소 수를 확인하고 있어요';
  if (blocked.value) return '선택한 지역의 장소가 부족해 코스를 만들 수 없어요. 인근 지역을 포함하거나 다른 지역을 고르면 해제돼요';
  if (!form.value.consented) return '취향·동행자 정보 사용에 동의하면 만들 수 있어요';
  return '';
});

const sections = computed(() => {
  const f = form.value;
  const e = validateForm(f);
  return [
    { id: 'sec-region', label: '지역', done: !!f.regionCode && !blocked.value },
    { id: 'sec-when', label: '일시', done: !e.visitDate && !e.time },
    { id: 'sec-budget', label: '예산', done: !e.budgetAmount },
    { id: 'sec-who', label: '동행', done: !e.partySize },
    { id: 'sec-taste', label: '취향', done: f.foods.length + f.activities.length > 0 || !!f.mood },
    { id: 'sec-move', label: '이동수단', done: !!f.transport },
  ];
});

const companionOptions = COMPANIONS;
async function submit(cancelReservation = false) {
  topError.value = '';
  errors.value = validateForm(form.value);
  if (Object.keys(errors.value).length) {
    const first = document.querySelector('[aria-invalid="true"]') as HTMLElement | null;
    first?.focus();
    return;
  }
  submitting.value = true;
  try {
    if (regenCode) {
      await modifyApi.regenerate(regenCode, { ...toRequest(form.value), ...(cancelReservation ? { cancelReservation: true } : {}) });
      cancelDlg.value = false;
      clearDraft('course-new');
      await router.push(`/courses/${encodeURIComponent(regenCode)}`);
      return;
    }
    const created = await courseApi.create(toRequest(form.value));
    await router.push(`/courses/${encodeURIComponent(created.courseCode)}`);
  } catch (e) {
    cancelDlg.value = false;
    if (e instanceof GateError) {
      gate.value = e.toInfo();
    } else if (e instanceof ApiError && e.code === 'RESERVATION_CANCEL_REQUIRED') {
      cancelList.value = (e.extra.reservations ?? []) as AffectedReservation[];
      cancelDlg.value = true;
    } else if (e instanceof ApiError) {
      if (e.fields) errors.value = { ...e.fields };
      topError.value = e.message;
    } else topError.value = '코스를 만들지 못했습니다. 입력한 조건은 그대로 두었어요. 잠시 후 다시 시도해 주세요';
  } finally {
    submitting.value = false;
  }
}
const today = localDate(0);
const budgetTotal = computed(() => totalBudget(form.value));
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">S1 · 방문 조건 입력<template v-if="regenCode"> · 코스 {{ regenCode }} 다시 정하기</template></p>
        <h1>어떤 하루를 보내고 싶으세요?</h1>
        <p v-if="regenCode">조건을 바꿔 제출하면 같은 코스의 새 버전이 만들어지고, 이전 버전은 이력에 남아요.</p>
        <p v-else>지역·일시·예산·동행·취향·이동수단을 알려 주세요. 비회원도 이용할 수 있어요.</p>
      </div>
    </div>

    <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="1" label="새 코스" :budget="{ total: budgetTotal, spent: 0 }" />

    <nav class="secnav" aria-label="입력 단계">
      <a v-for="(s, i) in sections" :key="s.id" :href="`#${s.id}`" :class="{ done: s.done }"><span aria-hidden="true">{{ s.done ? '✓' : i + 1 }}</span>{{ s.label }}<span class="sr-only">{{ s.done ? ' (입력됨)' : '' }}</span></a>
    </nav>

    <form class="stack" novalidate @submit.prevent="submit()">
      <div v-if="topError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ topError }}</div>

      <section id="sec-region" class="panel stack" aria-labelledby="h-region">
        <h2 id="h-region">1. 어디로 가세요?</h2>
        <p v-if="regionsError" class="err" role="alert" style="color: var(--danger-600)">⚠ {{ regionsError }}</p>
        <RegionPicker v-model="form.regionCode" :provinces="provinces" :regions="regions" :error="errors.regionCode" @blocked="provinceNotReady = $event" />
        <p v-if="checking" role="status" class="small muted">◔ {{ regionName }}의 장소를 확인하고 있어요…</p>
        <p v-else-if="avail?.passed" role="status" class="small" style="color: var(--success-600)">✓ {{ regionName }}에는 장소가 {{ avail.activePlaceCount }}곳 있어요<template v-if="form.includeNearby"> (인근 지역 포함)</template>.</p>
        <GateBlock v-if="gate" :info="gate">
          <template v-if="gate.gate === 'G0'" #release>
            <AppButton v-if="!form.includeNearby" size="sm" @click="includeNearby">인근 지역 포함</AppButton>
            <AppButton size="sm" variant="tertiary" @click="chooseOther">다른 지역 선택</AppButton>
          </template>
        </GateBlock>
      </section>

      <section id="sec-when" class="panel" aria-labelledby="h-when">
        <h2 id="h-when">2. 언제 가세요?</h2>
        <div class="grid g3">
          <AppInput v-model="form.visitDate" label="방문일" type="date" required :min="today" :error="errors.visitDate" />
          <AppInput v-model="form.timeFrom" label="시작 시각" type="time" required :error="errors.time" />
          <AppInput v-model="form.timeTo" label="종료 시각" type="time" required />
        </div>
      </section>

      <section id="sec-budget" class="panel stack" aria-labelledby="h-budget">
        <h2 id="h-budget">3. 예산은 얼마인가요?</h2>
        <SegmentedControl v-model="form.budgetType" label="예산 기준" :options="[{ value: 'total', label: '총액' }, { value: 'per_person', label: '1인당' }]" />
        <AppInput v-model="form.budgetAmount" label="예산" type="number" min="1" step="1000" inputmode="numeric" suffix="원" required :error="errors.budgetAmount" :help="form.budgetType === 'per_person' ? `인원 ${form.partySize || 1}명 기준 총 ${budgetTotal.toLocaleString('ko-KR')}원` : undefined" />
      </section>

      <section id="sec-who" class="panel stack" aria-labelledby="h-who">
        <h2 id="h-who">4. 누구와 가세요?</h2>
        <SegmentedControl v-model="form.companionType" label="동행 유형" :options="companionOptions" />
        <div style="max-width: 200px"><AppInput v-model="form.partySize" label="인원" type="number" min="1" step="1" suffix="명" required :error="errors.partySize" /></div>
      </section>

      <section id="sec-taste" class="panel stack" aria-labelledby="h-taste">
        <h2 id="h-taste">5. 어떤 걸 좋아하세요?</h2>
        <TasteDiagnosis v-if="showDiagnosis" @apply="applyDiagnosis" />
        <div><h4>음식</h4><ChipGroup v-model="form.foods" label="선호 음식" :options="FOODS" /></div>
        <div><h4>활동</h4><ChipGroup v-model="form.activities" label="선호 활동" :options="ACTIVITIES" /></div>
        <div><h4>분위기</h4><SegmentedControl v-model="form.mood" label="분위기" :options="MOODS" /></div>
        <div><h4>실내·실외</h4><SegmentedControl v-model="form.indoorOutdoorPref" label="실내외 선호" :options="[{ value: 'any', label: '상관없음' }, { value: 'indoor', label: '실내' }, { value: 'outdoor', label: '실외' }]" /></div>
      </section>

      <section id="sec-move" class="panel stack" aria-labelledby="h-move">
        <h2 id="h-move">6. 어떻게 이동하세요?</h2>
        <SegmentedControl v-model="form.transport" label="이동수단" :options="TRANSPORTS" />
        <label class="consent" style="margin-top: var(--s2)">
          <input v-model="form.consented" type="checkbox" />
          <span>취향·동행자 정보를 이번 코스 추천에 사용하는 것에 동의합니다. <span class="small muted" style="display: block">동의하지 않으면 해당 정보는 저장하지 않으며, 코스를 만들 수 없어요. (회원이 아니어도 동의할 수 있어요)</span></span>
        </label>
      </section>

      <div class="row" style="justify-content: flex-end">
        <AppButton type="submit" size="lg" :loading="submitting" :disabled="!!disabledReason" :disabled-reason="disabledReason">{{ submitting ? '코스 만드는 중…' : regenCode ? '조건을 바꿔 다시 만들기' : '코스 만들기' }}</AppButton>
      </div>
      <p v-if="disabledReason" class="small muted" style="text-align: right; margin: 0" role="status">{{ disabledReason }}</p>
    </form>

    <ConfirmDialog :open="cancelDlg" title="예약이 취소돼요" confirm-label="예약을 취소하고 다시 만들기" danger require-check="예약 취소를 확인했어요" :busy="submitting" @cancel="cancelDlg = false" @confirm="submit(true)">
      <p style="margin: 0">새 조건에서 빠지는 장소에 예약이 있어요. 다시 만들면 아래 예약이 취소돼요.</p>
      <ul style="margin: 0; padding-left: 18px"><li v-for="r in cancelList" :key="r.reservationId">{{ r.placeName }} ({{ r.status === 'waiting' ? '대기 중' : '예약 확정' }})</li></ul>
    </ConfirmDialog>
  </div>
</template>
<style>
.secnav { display: flex; gap: var(--s2); flex-wrap: wrap; margin: var(--s4) 0; }
.secnav a { display: inline-flex; gap: var(--s2); align-items: center; padding: var(--s1) var(--s3); border-radius: var(--r-full); border: 1px solid var(--border-strong); color: var(--text-2); text-decoration: none; font-size: 13px; font-weight: 600; background: var(--surface); }
.secnav a.done { color: var(--success-600); border-color: var(--success-600); }
</style>
