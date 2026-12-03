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
import CourseMap from '@/components/CourseMap.vue';
import MobileSummaryBar from '@/components/MobileSummaryBar.vue';
import WeatherSummary from '@/components/WeatherSummary.vue';
import SaveCourseButton from '@/components/SaveCourseButton.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import PlacePhoto from '@/components/PlacePhoto.vue';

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

// 2차 R2-5 (FR-253, FR-254): 지도 번호를 누르면 해당 카드로 이동하고 강조한다.
const selectedSpotId = ref<number | null>(null);
function selectSpot(spotId: number) {
  selectedSpotId.value = spotId;
  const card = document.querySelector<HTMLElement>(`[data-spot-id="${spotId}"]`);
  card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
watch(() => course.value?.versionNo, () => (selectedSpotId.value = null));
const perPerson = computed(() =>
  course.value?.perPersonCost != null ? { cost: course.value.perPersonCost, remaining: course.value.perPersonRemaining ?? 0 } : null,
);
const showResult = computed(() => !!course.value && !['generating', 'failed'].includes(course.value.status));

// 2차 R2-7 (FR-274, FR-275): 내 목록에서 삭제
const confirmDelete = ref(false);
const deleting = ref(false);
async function doDelete() {
  deleting.value = true;
  try {
    await courseApi.remove(props.courseCode);
    ui.toast('코스를 내 목록에서 삭제했어요', 'success');
    void router.push('/my/courses');
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '삭제하지 못했어요', 'danger', 6000);
  } finally {
    deleting.value = false;
    confirmDelete.value = false;
  }
}

// 2차 R2-6 (FR-263): 상세 창 보조
const DAY = ['일', '월', '화', '수', '목', '금', '토'];
const closedDays = (d?: number[]) => (d?.length ? d.map((x) => `${DAY[x]}요일`).join(', ') : '없음');
async function copyAddress(addr?: string) {
  if (!addr) return;
  try {
    await navigator.clipboard.writeText(addr);
    ui.toast('주소를 복사했어요', 'success');
  } catch {
    ui.toast('주소를 복사하지 못했어요. 길게 눌러 직접 복사해 주세요', 'danger');
  }
}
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
            <WeatherSummary :weather="course.weather" :weather-applied="course.weatherApplied" />
            <p v-if="course.changeReason" class="small muted">변경 사유: {{ course.changeReason }}</p>
            <GateBlock v-if="gate" :info="gate" />
            <p v-if="course.pendingDisruptionCount" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr">
              ▲ 확인하지 않은 일정 변동이 {{ course.pendingDisruptionCount }}건 있어요. <RouterLink :to="`/courses/${course.courseCode}/live`">변동 확인하기</RouterLink>
            </p>

            <div class="grid g2" style="align-items: start">
              <ol class="course" style="list-style: none; margin: 0; padding: 0" aria-label="코스 일정">
                <li v-for="s in sortedSpots" :key="s.spotId">
                  <CourseCard
                    :spot="s"
                    :selected="s.spotId === selectedSpotId"
                    :course-code="['active', 'in_use'].includes(course.status) ? course.courseCode : undefined"
                    :times-estimated="course.timesEstimated"
                    :precip-type="course.weather?.precipType"
                    @open="detail = $event"
                  />
                  <LegRow v-if="legAfter(s.spotId)" :leg="legAfter(s.spotId)!" />
                </li>
                <li v-if="!sortedSpots.length" class="muted">이 코스에는 아직 장소가 없어요.</li>
              </ol>
              <aside class="stack" aria-label="코스 요약" style="position: sticky; top: 80px">
                <CourseMap v-if="course.mapPoints" :points="course.mapPoints" :missing="course.missingMapPoints" :selected-spot-id="selectedSpotId" @select="selectSpot" />
                <div class="panel stack">
                  <h2 style="margin: 0">요약</h2>
                  <div class="cmp-rows">
                    <div class="row" style="justify-content: space-between"><span class="muted">총 비용</span><strong class="num">{{ won(course.totalCost ?? course.budget.spent) }}</strong></div>
                    <div class="row" style="justify-content: space-between"><span class="muted">장소</span><strong class="num">{{ sortedSpots.length }}곳</strong></div>
                    <div class="row" style="justify-content: space-between"><span class="muted">총 체류</span><strong class="num">{{ minutes(totalStay) }}</strong></div>
                  </div>
                  <BudgetBar v-bind="course.budget" :per-person="perPerson" />
                  <SaveCourseButton v-if="!auth.me || course.saved !== undefined" :course-code="course.courseCode" :saved="course.saved" @change="course.saved = $event" />
                  <template v-if="course.deletable !== undefined">
                    <AppButton variant="ghost" block :disabled="!course.deletable" :disabled-reason="course.deleteBlockedReason ?? undefined" data-testid="delete-course" @click="confirmDelete = true">코스 삭제</AppButton>
                    <p v-if="!course.deletable" class="small muted" style="margin: 0" data-testid="delete-blocked">
                      ✕ {{ course.deleteBlockedReason }} — {{ course.deleteHowTo }}
                      <RouterLink v-if="course.status === 'in_use'" :to="`/courses/${course.courseCode}/live`">이용 화면으로</RouterLink>
                      <RouterLink v-else :to="`/courses/${course.courseCode}/reservations`">예약 관리로</RouterLink>
                    </p>
                  </template>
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

    <MobileSummaryBar v-if="showResult && course" :total="course.budget.total" :spent="course.budget.spent" :per-person="perPerson" />
    <ConfirmDialog :open="confirmDelete" title="이 코스를 삭제할까요?" confirm-label="삭제" danger :busy="deleting" @confirm="doDelete" @cancel="confirmDelete = false">
      <p style="margin: 0">내 코스 목록과 저장 목록에서 사라지고 다시 열 수 없어요. 남긴 평가는 그대로 유지돼요.</p>
    </ConfirmDialog>

    <AppModal :open="!!detail" :title="detail?.place?.name ?? '장소 상세'" variant="sheet" width="440px" @close="detail = null">
      <p v-if="detail?.place && detail.place.active === false" class="gate gate-block" role="alert" style="grid-template-columns: 1fr" data-testid="place-inactive">✕ 더 이상 운영하지 않는 장소예요. "이 장소 바꾸기"로 다른 곳을 골라 주세요.</p>
      <PlacePhoto v-if="detail?.place" :name="detail.place.name" :category="detail.place.category" :photo="detail.place.photo" size="lg" style="margin-bottom: var(--s3)" />
      <dl v-if="detail?.place" class="detail-dl">
        <dt>업종</dt><dd>{{ detail.place.categoryLabel ?? detail.place.category }}</dd>
        <dt>실내·실외</dt><dd>{{ { indoor: '⌂ 실내', outdoor: '☀ 실외', both: '실내·실외' }[detail.place.indoorOutdoor] }}</dd>
        <dt>주소</dt>
        <dd>
          {{ detail.place.address ?? '정보 없음' }}
          <button v-if="detail.place.address" type="button" class="btn btn-ghost btn-sm" data-testid="copy-address" @click="copyAddress(detail.place.address)">주소 복사</button>
        </dd>
        <dt>영업시간</dt>
        <dd>
          <template v-if="detail.place.openTime">{{ detail.place.openTime }} ~ {{ detail.place.closeTime }}</template><template v-else>정보 없음</template>
          <template v-if="detail.place.closedOnVisitDate"> · <strong style="color: var(--danger-600)">✕ 방문일 휴무</strong></template>
        </dd>
        <dt>브레이크</dt><dd>{{ detail.place.breakStart ? `${detail.place.breakStart} ~ ${detail.place.breakEnd}` : '없음' }}</dd>
        <dt>정기 휴무</dt><dd>{{ closedDays(detail.place.weeklyClosedDays) }}</dd>
        <dt>전화</dt><dd><a v-if="detail.place.phone" :href="`tel:${detail.place.phone.replace(/[^0-9+]/g, '')}`">{{ detail.place.phone }}</a><template v-else>정보 없음</template></dd>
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
