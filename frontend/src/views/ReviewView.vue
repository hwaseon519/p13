<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ApiError } from '@/api/client';
import { reviewApi } from '@/api/endpoints';
import type { CourseSpot, ReviewForm, ReviewResult } from '@/api/types';
import { COMMENT_MAX, REVIEW_ERRORS, toSubmission, validateReview, type ReviewDraft } from '@/lib/review-form';
import { humanizeGate } from '@/lib/gate-actions';
import { won } from '@/lib/status';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import GateBlock from '@/components/GateBlock.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import SegmentedControl from '@/components/SegmentedControl.vue';
import StarRating from '@/components/StarRating.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** S6 이용 후 평가(FR-060~065). 보류(G3)면 "검수 중"만 보이고 해제 수단은 없다(FR-063, FR-092). */
const props = defineProps<{ courseCode: string }>();
const ui = useUiStore();

const form = ref<ReviewForm | null>(null);
const loading = ref(true);
const loadError = ref('');
const loadBlocked = ref('');
const notFound = ref(false);
const result = ref<ReviewResult | null>(null);
const draft = ref<ReviewDraft>({ spots: [], satisfaction: 0, routeSatisfaction: 0, budgetFit: 0, revisitIntent: null });
const errors = ref<Record<string, string>>({});
const topError = ref('');
const busy = ref(false);

async function load() {
  loading.value = true;
  loadError.value = '';
  loadBlocked.value = '';
  try {
    const f = await reviewApi.form(props.courseCode);
    form.value = f;
    result.value = f.result;
    draft.value = { spots: f.spots.map((s) => ({ placeId: s.place?.placeId ?? 0, visited: true, rating: 0, comment: '' })), satisfaction: 0, routeSatisfaction: 0, budgetFit: 0, revisitIntent: null };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else if (e instanceof ApiError && e.status === 409) loadBlocked.value = REVIEW_ERRORS[e.code] ?? e.message;
    else loadError.value = e instanceof ApiError ? e.message : '평가 화면을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, () => { notFound.value = false; void load(); }, { immediate: true });

const spotOf = (placeId: number): CourseSpot | undefined => form.value?.spots.find((s) => s.place?.placeId === placeId);
const visitedCount = computed(() => draft.value.spots.filter((s) => s.visited).length);
const revisit = computed({
  get: () => (draft.value.revisitIntent === null ? '' : draft.value.revisitIntent ? 'yes' : 'no'),
  set: (v: string) => { draft.value.revisitIntent = v === 'yes'; },
});
const deadline = computed(() => (form.value ? new Date(form.value.deadline).toLocaleDateString('ko-KR', { dateStyle: 'long' }) : ''));

async function submit() {
  topError.value = '';
  errors.value = validateReview(draft.value);
  if (Object.keys(errors.value).length) {
    await Promise.resolve();
    (document.querySelector('[aria-invalid="true"], .err') as HTMLElement | null)?.scrollIntoView({ block: 'center' });
    return;
  }
  busy.value = true;
  try {
    result.value = await reviewApi.submit(props.courseCode, toSubmission(draft.value));
    if (result.value.status === 'normal') ui.toast('평가를 남겼어요. 고마워요!', 'success');
  } catch (e) {
    if (e instanceof ApiError && e.fields) errors.value = { ...e.fields };
    topError.value = e instanceof ApiError ? (REVIEW_ERRORS[e.code] ?? e.message) : '평가를 제출하지 못했어요. 입력한 내용은 그대로 두었어요. 잠시 후 다시 시도해 주세요';
  } finally {
    busy.value = false;
  }
}
const heldInfo = computed(() => humanizeGate(result.value?.block ?? { gate: 'G3' as const, reason: '검수 중입니다. 운영자가 확인한 뒤 반영 여부가 결정됩니다', releaseActor: 'admin' as const, nextActions: ['wait_for_review'] }));
</script>
<template>
  <div class="container page">
    <div v-if="notFound" class="panel stack" style="max-width: 560px; margin: 0 auto"><h1>코스를 찾을 수 없어요</h1><AppButton to="/my/courses">내 코스</AppButton></div>
    <template v-else>
      <div class="page-head">
        <div>
          <p class="eyebrow">S6 · 이용 후 평가 · {{ courseCode }}</p>
          <h1>다녀온 하루는 어땠나요?</h1>
          <p v-if="form && !result">평가 기한 {{ deadline }}까지. 방문한 장소만 평가해도 돼요.</p>
        </div>
        <AppButton variant="tertiary" :to="`/courses/${courseCode}`">코스 결과로</AppButton>
      </div>

      <p v-if="loadError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ loadError }} <AppButton size="sm" variant="tertiary" @click="load">다시 불러오기</AppButton></p>
      <div v-if="loadBlocked" class="panel stack" role="alert"><h2 style="margin: 0">평가할 수 없어요</h2><p style="margin: 0">{{ loadBlocked }}</p><div class="row"><AppButton to="/my/courses">내 코스</AppButton></div></div>
      <div v-if="loading" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 120px" /><div class="skel" style="height: 120px" /></div>

      <template v-if="form && !loading">
        <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="5" :label="`코스 #${courseCode}`" />

        <!-- 보류: "검수 중"만 표시. 해제 수단(버튼·링크)을 두지 않는다 -->
        <div v-if="result?.status === 'held'" style="margin-top: var(--s4)" data-testid="held">
          <GateBlock :info="heldInfo" />
          <p class="small muted" style="margin-top: var(--s2)">제출한 평가는 잘 접수됐어요. 운영자 확인이 끝나면 반영돼요.</p>
        </div>
        <div v-else-if="result" class="panel stack" style="margin-top: var(--s4)" role="status" data-testid="done">
          <h2 style="margin: 0"><StatusBadge :kind="result.status === 'normal' ? 'success' : 'neutral'" :label="result.status === 'normal' ? '평가 완료' : '반영되지 않음'" /></h2>
          <p style="margin: 0">{{ result.status === 'normal' ? '평가를 남겨 주셔서 고마워요. 다음 추천에 반영돼요.' : '검수 결과 이 평가는 반영되지 않았어요.' }}</p>
          <!-- 2차 R2-9 (FR-291~293): 이번 평가로 바뀐 취향 -->
          <section v-if="result.status === 'normal' && result.tasteChanges?.length" class="stack" aria-labelledby="h-taste" data-testid="taste-changes">
            <h3 id="h-taste" style="margin: 0">이번 평가로 바뀐 취향</h3>
            <ul style="margin: 0; padding-left: var(--s5)">
              <li v-for="t in result.tasteChanges" :key="`${t.prefCategory}-${t.prefCode}`">
                <strong :style="{ color: t.direction === 'up' ? 'var(--success-600)' : 'var(--warning-600)' }">{{ t.direction === 'up' ? '▲' : '▼' }} {{ t.label }}</strong> — {{ t.message }}
              </li>
            </ul>
            <p class="small muted" style="margin: 0">다음 코스부터 반영되며, 추천 이유에 함께 표시돼요.</p>
          </section>
          <p v-else-if="result.status === 'normal' && result.learningConsent === false" class="small muted" style="margin: 0" data-testid="taste-off">
            취향 학습에 동의하지 않아 추천 취향은 바뀌지 않았어요. <RouterLink to="/my/account">내 계정에서 동의 바꾸기</RouterLink>
          </p>
          <div class="row"><AppButton to="/courses/new">새 코스 만들기</AppButton><AppButton variant="tertiary" to="/my/courses">내 코스</AppButton></div>
        </div>

        <form v-else class="stack" style="margin-top: var(--s4)" novalidate @submit.prevent="submit">
          <p v-if="topError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ topError }}</p>
          <p v-if="errors.spots" class="err" role="alert" style="color: var(--danger-600); font-weight: 600">⚠ {{ errors.spots }}</p>

          <section class="stack" aria-labelledby="h-spots">
            <h2 id="h-spots" style="margin: 0">1. 장소별 평가 <span class="small muted">방문 {{ visitedCount }}곳</span></h2>
            <article v-for="(d, i) in draft.spots" :key="d.placeId || i" class="panel stack" :class="{ skipped: !d.visited }">
              <div class="row" style="justify-content: space-between">
                <div>
                  <h3 style="margin: 0">{{ spotOf(d.placeId)?.visitOrder }}. {{ spotOf(d.placeId)?.place?.name }}</h3>
                  <p class="small muted" style="margin: 0">{{ spotOf(d.placeId)?.place?.category }} · {{ won(spotOf(d.placeId)?.estimatedCost) }}</p>
                </div>
                <label class="consent" style="display: flex; gap: var(--s2); align-items: center; cursor: pointer">
                  <input v-model="d.visited" type="checkbox" :true-value="false" :false-value="true" style="width: 20px; height: 20px; accent-color: var(--action)" />
                  <span>방문 안 함</span>
                </label>
              </div>
              <template v-if="d.visited">
                <StarRating v-model="d.rating" :label="`${spotOf(d.placeId)?.place?.name} 별점`" :error="errors[`spot-${d.placeId}`]" />
                <AppInput v-model="d.comment" label="후기(선택)" multiline :maxlength="COMMENT_MAX" :error="errors[`comment-${d.placeId}`]" />
              </template>
              <p v-else class="small muted" style="margin: 0">방문하지 않은 장소는 평가에서 빠져요.</p>
            </article>
          </section>

          <section class="panel stack" aria-labelledby="h-course">
            <h2 id="h-course" style="margin: 0">2. 코스 전체는 어땠나요?</h2>
            <div class="field"><span class="lbl">코스 만족도</span><StarRating v-model="draft.satisfaction" label="코스 만족도" :error="errors.satisfaction" /></div>
            <div class="field"><span class="lbl">동선 만족도</span><StarRating v-model="draft.routeSatisfaction" label="동선 만족도" :error="errors.routeSatisfaction" /></div>
            <div class="field"><span class="lbl">예산 적합도</span><StarRating v-model="draft.budgetFit" label="예산 적합도" :error="errors.budgetFit" /></div>
            <div class="field">
              <span class="lbl">이 코스를 다시 이용할 의사가 있나요?</span>
              <SegmentedControl v-model="revisit" label="재방문 의사" :options="[{ value: 'yes', label: '있어요' }, { value: 'no', label: '없어요' }]" />
              <span v-if="errors.revisitIntent" class="err" role="alert">⚠ {{ errors.revisitIntent }}</span>
            </div>
          </section>

          <div class="row" style="justify-content: flex-end"><AppButton type="submit" size="lg" :loading="busy">평가 제출</AppButton></div>
        </form>
      </template>
    </template>
  </div>
</template>
<style>
.field .lbl { font-size: 14px; font-weight: 700; }
.panel.skipped { background: var(--surface-2); }
</style>
