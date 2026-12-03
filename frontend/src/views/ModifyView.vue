<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '@/api/client';
import { courseApi, modifyApi } from '@/api/endpoints';
import type { AffectedReservation, Alternative, AlternativesResult, Comparison, Course } from '@/api/types';
import { writeDraft } from '@/composables/useDraft';
import { formFromCourse } from '@/lib/course-form';
import { delta } from '@/lib/compare';
import { MODIFY_ERRORS, PASSED_REASON, estimateStarts, notModifiableReason, passedSpotIds } from '@/lib/modify';
import { GOV_CATEGORIES } from '@/lib/gov-form';
import { COURSE_STATUS, minutes, won } from '@/lib/status';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppIcon from '@/components/AppIcon.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import CompareTable from '@/components/CompareTable.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import PlacePhoto from '@/components/PlacePhoto.vue';

/** S3 코스 수정(FR-030~036): 장소 선택 → 대안 검색 → 전후 비교 → 확인(예산 초과·예약 취소) → 변경. */
const props = defineProps<{ courseCode: string }>();
const router = useRouter();
const route = useRoute();
const ui = useUiStore();

const course = ref<Course | null>(null);
const loading = ref(true);
const loadError = ref('');
const notFound = ref(false);

const selectedId = ref<number | null>(null);
const q = ref('');
const category = ref('');
const nearby = ref(false);
/** 2차 R2-8 (FR-283): 실내 대체 장소만 */
const indoorOnly = ref(false);
const alts = ref<AlternativesResult | null>(null);
const altLoading = ref(false);
const altError = ref('');
const searched = ref(false);

const pickedId = ref<number | null>(null);
const cmp = ref<Comparison | null>(null);
const cmpLoading = ref(false);
const cmpError = ref('');

const serverPassed = ref(new Set<number>());
const busy = ref(false);
const changeError = ref('');
const overDlg = ref(false);
const overAmount = ref(0);
const cancelDlg = ref(false);
const cancelList = ref<AffectedReservation[]>([]);
const acceptOver = ref(false);
const regenBusy = ref(false);

let alive = true;
onBeforeUnmount(() => { alive = false; });

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const c = await courseApi.get(props.courseCode);
    if (!alive) return;
    course.value = c;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else loadError.value = e instanceof ApiError ? e.message : '코스를 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, () => { notFound.value = false; selectedId.value = null; void load(); }, { immediate: true });

const spots = computed(() => [...(course.value?.spots ?? [])].sort((a, b) => a.visitOrder - b.visitOrder));
const starts = computed(() => (course.value ? estimateStarts(course.value) : new Map<number, number>()));
const passed = computed(() => {
  const s = course.value ? passedSpotIds(course.value) : new Set<number>();
  for (const id of serverPassed.value) s.add(id);
  return s;
});
const blockedReason = computed(() => (course.value ? notModifiableReason(course.value) : null));
const selectedSpot = computed(() => spots.value.find((s) => s.spotId === selectedId.value) ?? null);
const spotName = (s: { spotType: string; place?: { name: string } | null }) => (s.spotType === 'free_time' ? '자유 시간' : (s.place?.name ?? '이름 없는 장소'));
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pickedAlt = computed(() => alts.value?.items.find((a) => a.placeId === pickedId.value) ?? null);
const catOptions = GOV_CATEGORIES;

let altSeq = 0;
async function search() {
  const sp = selectedSpot.value;
  if (!sp) return;
  const my = ++altSeq;
  altLoading.value = true;
  altError.value = '';
  pickedId.value = null;
  cmp.value = null;
  try {
    const r = await modifyApi.alternatives(props.courseCode, sp.spotId, { q: q.value.trim() || undefined, includeNearby: nearby.value || undefined, category: category.value || undefined, indoorOnly: indoorOnly.value || undefined });
    if (my !== altSeq) return;
    alts.value = r;
    searched.value = true;
  } catch (e) {
    if (my !== altSeq) return;
    if (e instanceof ApiError && e.code === 'SPOT_ALREADY_PASSED') {
      serverPassed.value = new Set([...serverPassed.value, sp.spotId]);
      selectedId.value = null;
      alts.value = null;
    } else altError.value = e instanceof ApiError ? (MODIFY_ERRORS[e.code] ?? e.message) : '대안을 불러오지 못했습니다';
  } finally {
    if (my === altSeq) altLoading.value = false;
  }
}
function selectSpot(id: number, indoor = false) {
  if (passed.value.has(id)) return;
  selectedId.value = id;
  q.value = '';
  category.value = '';
  nearby.value = false;
  indoorOnly.value = indoor;
  skipWatch = true; // 아래 필터 감시가 같은 검색을 한 번 더 보내지 않도록
  alts.value = null;
  searched.value = false;
  changeError.value = '';
  void search();
  void nextTick(() => (skipWatch = false));
}
let skipWatch = false;
watch([category, nearby, indoorOnly], () => {
  if (skipWatch) return void (skipWatch = false);
  if (selectedId.value != null) void search();
});

// 2차 R2-4 (FR-241): 결과 화면 카드의 "이 장소 바꾸기"(?spot=)·"실내 대체 장소 보기"(&indoor=1)로 들어오면 그 장소를 바로 고른다.
let preselected = false;
watch(course, (c) => {
  if (!c || preselected) return;
  preselected = true;
  const id = Number(route.query.spot);
  if (Number.isInteger(id) && c.spots.some((s) => s.spotId === id) && !passed.value.has(id)) selectSpot(id, route.query.indoor === '1');
});
const travelDelta = (m?: number) => (m == null || m === 0 ? { kind: 'same', text: '이동 변화 없음' } : m > 0 ? { kind: 'up', text: `이동 +${m}분` } : { kind: 'down', text: `이동 ${m}분` });

async function compare(a: Alternative) {
  const sp = selectedSpot.value;
  if (!sp) return;
  pickedId.value = a.placeId;
  cmp.value = null;
  cmpError.value = '';
  changeError.value = '';
  cmpLoading.value = true;
  try {
    const r = await modifyApi.preview(props.courseCode, sp.spotId, { placeId: a.placeId });
    if (pickedId.value === a.placeId) cmp.value = r;
  } catch (e) {
    if (pickedId.value === a.placeId) cmpError.value = e instanceof ApiError ? (MODIFY_ERRORS[e.code] ?? e.message) : '비교를 만들지 못했습니다';
  } finally {
    cmpLoading.value = false;
  }
}

const changeDisabledReason = computed(() => {
  if (cmpLoading.value) return '비교를 만들고 있어요';
  if (!cmp.value) return '대안을 골라 비교를 확인하면 변경할 수 있어요';
  if (cmp.value.feasible === false) return `이 장소로 바꾸면 일정이 맞지 않아요: ${cmp.value.issues?.[0] ?? '시간 충돌'}. 다른 장소를 골라 주세요`;
  return '';
});

function startChange() {
  if (!cmp.value) return;
  if (cmp.value.overBudgetBy > 0) {
    overAmount.value = cmp.value.overBudgetBy;
    overDlg.value = true;
  } else void doChange(false, false);
}
async function doChange(accept: boolean, cancel: boolean) {
  const sp = selectedSpot.value;
  if (!sp || pickedId.value == null) return;
  busy.value = true;
  changeError.value = '';
  try {
    await modifyApi.change(props.courseCode, sp.spotId, { placeId: pickedId.value, acceptOverBudget: accept, cancelReservation: cancel });
    overDlg.value = false;
    cancelDlg.value = false;
    ui.toast('장소를 바꿨어요. 이전 버전은 변경 이력에 남아 있어요', 'success');
    await router.push(`/courses/${encodeURIComponent(props.courseCode)}`);
  } catch (e) {
    overDlg.value = false;
    cancelDlg.value = false;
    if (!(e instanceof ApiError)) {
      changeError.value = '변경하지 못했습니다. 잠시 후 다시 시도해 주세요';
    } else if (e.code === 'OVER_BUDGET') {
      overAmount.value = Number(e.extra.overBudgetAmount ?? e.extra.overBudgetBy ?? cmp.value?.overBudgetBy ?? 0);
      overDlg.value = true;
    } else if (e.code === 'RESERVATION_CANCEL_REQUIRED') {
      acceptOver.value = accept;
      cancelList.value = (e.extra.reservations ?? []) as AffectedReservation[];
      cancelDlg.value = true;
    } else if (e.code === 'SCHEDULE_CONFLICT') {
      changeError.value = `${e.message}`;
    } else if (e.code === 'SPOT_ALREADY_PASSED') {
      serverPassed.value = new Set([...serverPassed.value, sp.spotId]);
      selectedId.value = null;
      changeError.value = PASSED_REASON;
    } else if (e.code === 'STALE_VERSION') {
      changeError.value = MODIFY_ERRORS.STALE_VERSION;
      selectedId.value = null;
      await load();
    } else changeError.value = MODIFY_ERRORS[e.code] ?? e.message;
  } finally {
    busy.value = false;
  }
}

async function regenerate() {
  if (!course.value?.request) return;
  regenBusy.value = true;
  writeDraft('course-new', formFromCourse(course.value.request));
  await router.push({ path: '/courses/new', query: { regenerate: props.courseCode } });
  regenBusy.value = false;
}
</script>
<template>
  <div class="container page">
    <div v-if="notFound" class="panel stack" style="max-width: 560px; margin: 0 auto">
      <h1>코스를 찾을 수 없어요</h1>
      <p>다른 기기에서 만든 비회원 코스이거나 보관 기간이 지났을 수 있어요.</p>
      <div class="row"><AppButton to="/my/courses">내 코스</AppButton></div>
    </div>
    <template v-else>
      <div class="page-head">
        <div>
          <p class="eyebrow">S3 · 코스 수정 · {{ courseCode }}</p>
          <h1>마음에 안 드는 장소를 바꿔 볼까요?</h1>
          <p v-if="course"><StatusBadge :kind="COURSE_STATUS[course.status].kind" :label="COURSE_STATUS[course.status].label" /> <span class="muted">{{ course.visitDate }} · 버전 {{ course.versionNo }}</span></p>
        </div>
        <AppButton variant="tertiary" :to="`/courses/${courseCode}`">코스 결과로</AppButton>
      </div>

      <p v-if="loadError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr; margin-bottom: var(--s4)">✕ {{ loadError }} <AppButton size="sm" variant="tertiary" @click="load">다시 불러오기</AppButton></p>
      <div v-if="loading && !course" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 72px" /><div class="skel" style="height: 200px" /></div>

      <template v-if="course">
        <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="3" :label="`코스 #${course.courseCode}`" :budget="course.budget" />

        <section v-if="blockedReason" class="gate gate-block" role="alert" style="margin-top: var(--s4)">
          <div class="gi"><AppIcon name="ban" /></div>
          <h5><span>수정할 수 없어요</span></h5>
          <dl>
            <dt>사유</dt><dd>{{ blockedReason }}</dd>
            <dt>해제 방법</dt><dd>새 코스를 만들어 다시 시작할 수 있어요</dd>
          </dl>
          <div class="acts"><AppButton size="sm" to="/courses/new">새 코스 만들기</AppButton><AppButton size="sm" variant="tertiary" :to="`/courses/${courseCode}/history`">변경 이력 보기</AppButton></div>
        </section>

        <div v-else class="grid g2 mod-grid" style="align-items: start; margin-top: var(--s4)">
          <section class="stack" aria-labelledby="h-spots">
            <h2 id="h-spots" style="margin: 0">1. 바꿀 장소 고르기</h2>
            <p v-if="course.status === 'in_use'" class="small muted" style="margin: 0">방문일 당일에는 시작 시각이 지난 구간은 바꿀 수 없어요.</p>
            <ol class="spotlist" aria-label="코스 일정">
              <li v-for="s in spots" :key="s.spotId">
                <button
                  type="button"
                  class="spotpick"
                  :aria-pressed="selectedId === s.spotId"
                  :aria-disabled="passed.has(s.spotId) ? 'true' : undefined"
                  :aria-describedby="passed.has(s.spotId) ? `passed-${s.spotId}` : undefined"
                  @click="selectSpot(s.spotId)"
                >
                  <span class="ord" aria-hidden="true">{{ s.visitOrder }}</span>
                  <span class="spotinfo">
                    <strong>{{ spotName(s) }}</strong>
                    <span class="small muted">{{ s.place?.category ?? '' }} · {{ starts.get(s.spotId) != null ? `${hhmm(starts.get(s.spotId)!)} 시작 · ` : '' }}체류 {{ minutes(s.stayMinutes) }} · {{ won(s.estimatedCost) }}</span>
                    <span class="row" style="gap: var(--s1)">
                      <StatusBadge v-if="s.reservationStatus === 'reserved'" kind="success" label="예약 확정" />
                      <StatusBadge v-else-if="s.reservationStatus === 'waiting'" kind="warning" label="대기 중" symbol="◔" />
                      <StatusBadge v-if="s.closed" kind="danger" label="휴무" />
                      <StatusBadge v-if="selectedId === s.spotId" kind="info" label="선택됨" symbol="✓" />
                    </span>
                    <span v-if="passed.has(s.spotId)" :id="`passed-${s.spotId}`" class="small" style="color: var(--danger-600); font-weight: 600">✕ {{ PASSED_REASON }}</span>
                  </span>
                </button>
              </li>
            </ol>

            <div class="panel stack">
              <h3 style="margin: 0">조건부터 다시 정하고 싶다면</h3>
              <p class="small muted" style="margin: 0">지역·시간·예산을 바꿔 코스 전체를 새로 만들어요. 이전 버전은 이력에 남아요.</p>
              <AppButton variant="tertiary" :loading="regenBusy" :disabled="!course.request" disabled-reason="코스 조건을 불러오지 못했어요. 새로 고침해 주세요" @click="regenerate">조건 다시 정하기</AppButton>
            </div>
          </section>

          <section class="stack" aria-labelledby="h-alt" aria-live="polite">
            <h2 id="h-alt" style="margin: 0">2. 대안 비교하고 바꾸기</h2>
            <div v-if="!selectedSpot" class="panel muted" role="status">왼쪽에서 바꿀 장소를 고르면 대안이 나타나요.</div>
            <template v-else>
              <form class="panel stack" role="search" aria-label="대안 검색" @submit.prevent="search">
                <p style="margin: 0"><strong>{{ spotName(selectedSpot) }}</strong> 대신 갈 곳</p>
                <div class="grid g2">
                  <AppInput v-model="q" label="장소 검색" placeholder="이름·주소·업종" maxlength="100" />
                  <AppSelect v-model="category" label="업종" placeholder="전체" :options="catOptions" />
                </div>
                <label class="consent" style="display: flex; gap: var(--s3); align-items: center">
                  <input v-model="nearby" type="checkbox" style="width: 20px; height: 20px; accent-color: var(--action)" />
                  <span>인근 지역도 포함</span>
                </label>
                <label class="consent" style="display: flex; gap: var(--s3); align-items: center">
                  <input v-model="indoorOnly" type="checkbox" data-testid="indoor-only" style="width: 20px; height: 20px; accent-color: var(--action)" />
                  <span>실내 장소만 (비·눈 대비)</span>
                </label>
                <div class="row"><AppButton type="submit" size="sm" :loading="altLoading">검색</AppButton></div>
              </form>

              <p v-if="altError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ altError }}</p>
              <div v-if="altLoading && !alts" class="stack" role="status" aria-busy="true"><span class="sr-only">대안을 찾는 중</span><div class="skel" style="height: 80px" /><div class="skel" style="height: 80px" /></div>

              <div v-if="searched && alts && !alts.items.length" class="panel stack" role="status" data-testid="no-alternatives">
                <h3 style="margin: 0">조건에 맞는 대안이 없어요</h3>
                <p class="muted" style="margin: 0">같은 시간대에 갈 수 있는 곳이 없어요. 아래 방법을 시도해 보세요.</p>
                <div class="row">
                  <AppButton v-if="alts.suggestions.includes('expand_region')" size="sm" @click="nearby = true">인근 지역까지 넓혀 찾기</AppButton>
                  <AppButton v-if="alts.suggestions.includes('change_category')" size="sm" variant="tertiary" @click="category = ''; q = ''; search()">업종·검색어 바꿔 찾기</AppButton>
                  <AppButton size="sm" variant="tertiary" @click="regenerate">조건 다시 정하기</AppButton>
                </div>
              </div>

              <ul v-if="alts?.items.length" class="stack" style="list-style: none; padding: 0; margin: 0" aria-label="대안 목록">
                <li v-for="a in alts.items" :key="a.placeId" class="panel altitem" :class="{ picked: pickedId === a.placeId }">
                  <PlacePhoto :name="a.name" :category="a.category" :photo="a.photo" size="sm" class="altphoto" />
                  <div class="altmain">
                    <strong>{{ a.name }}</strong>
                    <span class="small muted">{{ a.categoryLabel ?? a.category }}<template v-if="a.address"> · {{ a.address }}</template></span>
                    <span class="row" style="gap: var(--s2)">
                      <StatusBadge v-if="a.indoorOutdoor === 'indoor'" kind="indoor" label="실내" />
                      <StatusBadge v-else-if="a.indoorOutdoor === 'outdoor'" kind="outdoor" label="실외" />
                      <span v-if="a.avgRating != null" class="small"><AppIcon name="star" small /> {{ a.avgRating.toFixed(1) }}</span>
                      <span class="small num">예상 {{ won(a.estimatedCost) }}</span>
                      <span class="delta" :class="delta(a.costDiff, 'won').kind">{{ delta(a.costDiff, 'won').symbol }} {{ delta(a.costDiff, 'won').text }}</span>
                      <span v-if="a.distanceKm != null" class="small muted">{{ a.distanceKm }}km</span>
                      <span v-if="a.travelDiffMinutes != null" class="small" data-testid="travel-diff">{{ a.travelDiffMinutes > 0 ? '▲' : a.travelDiffMinutes < 0 ? '▼' : '=' }} {{ travelDelta(a.travelDiffMinutes).text }}</span>
                      <StatusBadge v-if="a.overBudget" kind="danger" label="예산 초과" />
                      <StatusBadge v-if="a.staleWarning" kind="warning" label="정보 갱신 오래됨" />
                    </span>
                  </div>
                  <AppButton size="sm" :variant="pickedId === a.placeId ? 'primary' : 'tertiary'" :aria-pressed="pickedId === a.placeId" @click="compare(a)">{{ pickedId === a.placeId ? '비교 중' : '비교하기' }}</AppButton>
                </li>
              </ul>

              <div v-if="pickedAlt" class="panel stack" aria-labelledby="h-cmp">
                <h3 id="h-cmp" style="margin: 0">{{ pickedAlt.name }}(으)로 바꾸면</h3>
                <div v-if="cmpLoading" class="skel" style="height: 160px" role="status" aria-busy="true"><span class="sr-only">비교를 만드는 중</span></div>
                <p v-if="cmpError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ cmpError }}</p>
                <template v-if="cmp">
                  <CompareTable :comparison="cmp" />
                  <p v-if="cmp.feasible === false" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">
                    <span>✕ 일정이 맞지 않아요: {{ (cmp.issues ?? []).join(' / ') }}</span>
                  </p>
                  <p v-if="cmp.overBudgetBy > 0" class="gate gate-warn" role="note" style="grid-template-columns: 1fr">▲ 예산을 {{ won(cmp.overBudgetBy) }} 넘어요. 변경하려면 초과 승인이 필요해요.</p>
                  <p v-if="changeError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr" data-testid="change-error">✕ {{ changeError }}</p>
                  <div class="row">
                    <AppButton :loading="busy" :disabled="!!changeDisabledReason" :disabled-reason="changeDisabledReason" @click="startChange">이 장소로 변경</AppButton>
                    <AppButton variant="tertiary" @click="pickedId = null; cmp = null">비교 닫기</AppButton>
                  </div>
                </template>
              </div>
              <p v-if="changeError && !cmp" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ changeError }}</p>
            </template>
          </section>
        </div>
      </template>
    </template>

    <ConfirmDialog :open="overDlg" title="예산을 초과해요" confirm-label="초과를 승인하고 변경" require-check="초과 금액을 확인했고 이대로 변경할게요" :busy="busy" @cancel="overDlg = false" @confirm="doChange(true, false)">
      <p style="margin: 0">이 장소로 바꾸면 예산을 <strong class="num">{{ won(overAmount) }}</strong> 넘어요.</p>
      <p class="small muted" style="margin: 0">승인하지 않으려면 돌아가서 다른 장소를 고르세요.</p>
    </ConfirmDialog>
    <ConfirmDialog :open="cancelDlg" title="예약이 취소돼요" confirm-label="예약을 취소하고 변경" danger require-check="예약 취소를 확인했어요" :busy="busy" @cancel="cancelDlg = false" @confirm="doChange(acceptOver || (cmp?.overBudgetBy ?? 0) > 0, true)">
      <p style="margin: 0">바뀌는 장소에 예약이 있어요. 변경하면 아래 예약이 취소돼요.</p>
      <ul style="margin: 0; padding-left: 18px">
        <li v-for="r in cancelList" :key="r.reservationId">{{ r.placeName }} ({{ r.status === 'waiting' ? '대기 중' : '예약 확정' }})</li>
      </ul>
    </ConfirmDialog>
  </div>
</template>
<style>
.spotlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
.spotpick { display: grid; grid-template-columns: 36px 1fr; gap: var(--s3); width: 100%; text-align: left; font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: var(--s3) var(--s4); cursor: pointer; }
.spotpick:hover { box-shadow: var(--e2); }
.spotpick[aria-pressed="true"] .muted { color: var(--text-2); }
.spotpick[aria-pressed="true"] { border: 2px solid var(--action); background: var(--action-soft); padding: calc(var(--s3) - 1px) calc(var(--s4) - 1px); }
.spotpick[aria-disabled="true"] { background: var(--surface-2); color: var(--text-3); cursor: not-allowed; box-shadow: none; }
.spotpick .ord { width: 32px; height: 32px; border-radius: 50%; background: var(--action); color: var(--on-solid); font-weight: 800; display: flex; align-items: center; justify-content: center; }
.spotpick[aria-disabled="true"] .ord { background: var(--gray-400); }
.spotinfo { display: flex; flex-direction: column; gap: var(--s1); min-width: 0; }
.altitem { display: flex; justify-content: space-between; gap: var(--s4); align-items: center; padding: var(--s4); flex-wrap: wrap; }
.altitem .altphoto { width: 120px; flex: none; }
@media (max-width: 640px) { .altitem .altphoto { width: 100%; } }
.altitem.picked { border: 2px solid var(--action); padding: calc(var(--s4) - 1px); }
.altmain { display: flex; flex-direction: column; gap: var(--s1); min-width: 0; flex: 1; }
@media (max-width: 860px) { .mod-grid { grid-template-columns: 1fr; } }
</style>
