<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, GateError } from '@/api/client';
import { courseApi } from '@/api/endpoints';
import type { Course, CourseSpot, GateInfo } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { clearDraft } from '@/composables/useDraft';
import { COURSE_STATUS, minutes, won } from '@/lib/status';
import AppButton from '@/components/AppButton.vue';
import AppModal from '@/components/AppModal.vue';
import BudgetBar from '@/components/BudgetBar.vue';
import CourseCard from '@/components/CourseCard.vue';
import GateBlock from '@/components/GateBlock.vue';
import LegRow from '@/components/LegRow.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import CourseActions from '@/components/CourseActions.vue';
import AppIcon from '@/components/AppIcon.vue';

const props = defineProps<{ courseCode: string }>();
const router = useRouter();
const auth = useAuthStore();
const ui = useUiStore();

const course = ref<Course | null>(null);
const loading = ref(true);
const loadError = ref('');
const notFound = ref(false);
const gate = ref<GateInfo | null>(null);
const busy = ref<'' | 'confirm' | 'complete' | 'retry'>('');
const detail = ref<CourseSpot | null>(null);
const POLL_MS = 2000;
let timer: ReturnType<typeof setTimeout> | null = null;
let alive = true;

function stopPoll() {
  if (timer) clearTimeout(timer);
  timer = null;
}
/** 생성 중에는 2초 간격으로 다시 조회한다. */
async function load(first = false) {
  stopPoll();
  if (first) {
    loading.value = true;
    course.value = null;
  }
  try {
    const c = await courseApi.get(props.courseCode);
    if (!alive) return;
    course.value = c;
    loadError.value = '';
    gate.value = c.status === 'failed' ? (c.block ?? { gate: 'G1', reason: '코스를 만들지 못했습니다', releaseActor: 'user', nextActions: ['다시 시도하거나 조건을 바꿔 보세요'] }) : null;
    if (c.status === 'generating') timer = setTimeout(() => void load(), POLL_MS);
  } catch (e) {
    if (!alive) return;
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else {
      loadError.value = e instanceof ApiError ? e.message : '코스를 불러오지 못했습니다';
      // 네트워크 문제로 끊겨도 생성 중이었다면 계속 시도한다.
      if (course.value?.status === 'generating') timer = setTimeout(() => void load(), POLL_MS * 2);
    }
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, () => { notFound.value = false; void load(true); }, { immediate: true });
onBeforeUnmount(() => {
  alive = false;
  stopPoll();
});

const status = computed(() => course.value?.status);
const step = computed(() => {
  switch (status.value) {
    case 'in_use': return 4;
    case 'completed': return 5;
    default: return 2;
  }
});
const sortedSpots = computed(() => [...(course.value?.spots ?? [])].sort((a, b) => a.visitOrder - b.visitOrder));
const legAfter = (spotId: number) => course.value?.legs.find((l) => l.fromSpotId === spotId);
const totalStay = computed(() => sortedSpots.value.reduce((s, x) => s + x.stayMinutes, 0));

function onGo(n: number) {
  if (n === 1) void router.push('/courses/new');
}

async function run(kind: 'confirm' | 'complete' | 'retry') {
  busy.value = kind;
  gate.value = kind === 'retry' ? null : gate.value;
  try {
    if (kind === 'confirm') {
      course.value = await courseApi.confirm(props.courseCode);
      clearDraft('course-new');
      ui.toast('코스를 확정했어요. 즐거운 하루 보내세요!', 'success');
    } else if (kind === 'complete') {
      course.value = await courseApi.complete(props.courseCode);
      ui.toast('이용을 완료했어요', 'success');
    } else {
      await courseApi.retry(props.courseCode);
      await load(true);
    }
  } catch (e) {
    if (e instanceof GateError) gate.value = e.toInfo();
    else ui.toast(e instanceof ApiError ? e.message : '처리하지 못했습니다. 잠시 후 다시 시도해 주세요', 'danger', 6000);
  } finally {
    busy.value = '';
  }
}
const PARKING = (v: boolean | null | undefined) => (v == null ? '정보 없음' : v ? '주차 가능' : '주차 불가');
</script>
<template>
  <div class="container page">
    <div v-if="notFound" class="panel stack" style="max-width: 560px; margin: 0 auto">
      <h1>코스를 찾을 수 없어요</h1>
      <p>다른 기기에서 만든 비회원 코스이거나 보관 기간이 지났을 수 있어요.</p>
      <div class="row"><AppButton to="/courses/new">새 코스 만들기</AppButton><AppButton to="/my/courses" variant="tertiary">내 코스</AppButton></div>
    </div>

    <template v-else>
      <div class="page-head">
        <div>
          <p class="eyebrow">S2 · 코스 결과 · {{ courseCode }}</p>
          <h1>{{ course?.regionName ? `${course.regionName}에서의 하루` : '코스 결과' }}</h1>
          <p v-if="course"><StatusBadge :kind="COURSE_STATUS[course.status].kind" :label="COURSE_STATUS[course.status].label" /> <span v-if="course.visitDate" class="muted"> {{ course.visitDate }} · 버전 {{ course.versionNo }}</span></p>
        </div>
      </div>

      <p v-if="loadError" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr; margin-bottom: var(--s4)">
        ▲ {{ loadError }} <AppButton size="sm" variant="tertiary" @click="load(true)">다시 불러오기</AppButton>
      </p>
      <div v-if="loading && !course" class="stack" aria-busy="true" role="status"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 72px" /><div class="skel" style="height: 160px" /><div class="skel" style="height: 160px" /></div>

      <template v-if="course">
        <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="step" :label="`코스 #${course.courseCode}`" :budget="course.budget" @go="onGo" />

        <!-- 생성 중 -->
        <div v-if="course.status === 'generating'" class="panel ai-loading" role="status" aria-live="polite" style="margin-top: var(--s4)">
          <div class="ai-dots" aria-hidden="true"><i /><i /><i /></div>
          <strong>AI가 하루 코스를 짜고 있어요</strong>
          <span class="small muted">보통 몇 초 걸려요. 이 화면을 닫지 않아도 자동으로 갱신돼요.</span>
        </div>

        <!-- G1 생성 실패 -->
        <div v-else-if="course.status === 'failed' && gate" style="margin-top: var(--s4)">
          <GateBlock :info="gate">
            <template #actions><AppButton size="sm" variant="tertiary" to="/courses/new">조건으로 돌아가기</AppButton></template>
            <template #release><AppButton size="sm" :loading="busy === 'retry'" @click="run('retry')">다시 시도</AppButton></template>
          </GateBlock>
          <p class="small muted" style="margin-top: var(--s2)">입력한 조건은 그대로 보존되어 있어요.</p>
        </div>

        <!-- 결과 -->
        <template v-else>
          <div class="stack" style="margin-top: var(--s4)">
            <p v-if="course.weatherApplied === false" class="gate gate-warn" role="note" style="grid-template-columns: 1fr">
              <span><AppIcon name="rain" small /> 날씨 정보를 가져오지 못해 이번 코스에는 날씨를 반영하지 못했어요. 방문 전에 예보를 한 번 더 확인해 주세요.</span>
            </p>
            <p v-if="course.changeReason" class="small muted">변경 사유: {{ course.changeReason }}</p>
            <GateBlock v-if="gate" :info="gate" />
            <p v-if="course.pendingDisruptionCount" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr">
              ▲ 확인하지 않은 일정 변동이 {{ course.pendingDisruptionCount }}건 있어요. <RouterLink :to="`/courses/${course.courseCode}/live`">변동 확인하기</RouterLink>
            </p>

            <div class="grid g2" style="align-items: start">
              <ol class="course" style="list-style: none; margin: 0; padding: 0" aria-label="코스 일정">
                <li v-for="s in sortedSpots" :key="s.spotId">
                  <CourseCard :spot="s" @open="detail = $event" />
                  <LegRow v-if="legAfter(s.spotId)" :leg="legAfter(s.spotId)!" />
                </li>
                <li v-if="!sortedSpots.length" class="muted">이 코스에는 아직 장소가 없어요.</li>
              </ol>
              <aside class="stack" aria-label="코스 요약" style="position: sticky; top: 80px">
                <div class="panel stack">
                  <h2 style="margin: 0">요약</h2>
                  <div class="cmp-rows">
                    <div class="row" style="justify-content: space-between"><span class="muted">총 비용</span><strong class="num">{{ won(course.totalCost ?? course.budget.spent) }}</strong></div>
                    <div class="row" style="justify-content: space-between"><span class="muted">장소</span><strong class="num">{{ sortedSpots.length }}곳</strong></div>
                    <div class="row" style="justify-content: space-between"><span class="muted">총 체류</span><strong class="num">{{ minutes(totalStay) }}</strong></div>
                  </div>
                  <BudgetBar v-bind="course.budget" />
                </div>
                <div class="panel stack">
                  <h2 style="margin: 0">다음 단계</h2>
                  <template v-if="course.status === 'active'">
                    <AppButton size="lg" block :loading="busy === 'confirm'" @click="run('confirm')">이대로 확정</AppButton>
                    <CourseActions :course-code="course.courseCode" :status="course.status" block />
                  </template>
                  <template v-else-if="course.status === 'in_use'">
                    <AppButton size="lg" block :loading="busy === 'complete'" @click="run('complete')">이용 완료</AppButton>
                    <CourseActions :course-code="course.courseCode" :status="course.status" block />
                  </template>
                  <template v-else-if="course.status === 'completed'">
                    <p class="small" style="margin: 0">이용을 마쳤어요. 평가를 남기면 다음 추천이 더 정확해져요.</p>
                    <CourseActions :course-code="course.courseCode" :status="course.status" block />
                    <AppButton variant="tertiary" block to="/courses/new">새 코스 만들기</AppButton>
                  </template>
                  <template v-else>
                    <p class="small muted" style="margin: 0">이 버전은 더 이상 수정할 수 없어요.</p>
                    <AppButton variant="tertiary" block to="/my/courses">내 코스로</AppButton>
                  </template>
                </div>
              </aside>
            </div>
          </div>
        </template>
      </template>
    </template>

    <AppModal :open="!!detail" :title="detail?.place?.name ?? '장소 상세'" variant="sheet" width="440px" @close="detail = null">
      <dl v-if="detail?.place" class="detail-dl">
        <dt>업종</dt><dd>{{ detail.place.category }}</dd>
        <dt>실내·실외</dt><dd>{{ { indoor: '⌂ 실내', outdoor: '☀ 실외', both: '실내·실외' }[detail.place.indoorOutdoor] }}</dd>
        <dt>주소</dt><dd>{{ detail.place.address ?? '정보 없음' }}</dd>
        <dt>평점</dt><dd>{{ detail.place.avgRating != null ? `★ ${detail.place.avgRating.toFixed(1)}` : '아직 없음' }}</dd>
        <dt>평균 가격</dt><dd>{{ won(detail.place.avgPrice) }}</dd>
        <dt>리뷰 요약</dt><dd>{{ detail.place.reviewSummary ?? '아직 리뷰가 없어요' }}</dd>
        <dt>주차</dt><dd>{{ PARKING(detail.place.parkingAvailable) }}</dd>
        <dt>예약</dt><dd>{{ detail.place.bookingAvailable ? '예약 가능' : '예약 불가' }}</dd>
      </dl>
      <p v-if="detail?.place?.staleWarning" class="gate gate-warn" role="note" style="grid-template-columns: 1fr">▲ 영업시간이나 가격이 30일 넘게 갱신되지 않았어요. 방문 전 확인해 주세요.</p>
    </AppModal>
  </div>
</template>
<style>
.detail-dl { display: grid; grid-template-columns: auto 1fr; gap: var(--s2) var(--s4); margin: 0; }
.detail-dl dt { color: var(--text-3); font-weight: 600; }
.detail-dl dd { margin: 0; }
@media (max-width: 860px) { .g2 > aside { position: static !important; } }
</style>
