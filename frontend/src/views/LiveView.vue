<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '@/api/client';
import { courseApi, disruptionApi } from '@/api/endpoints';
import type { AffectedReservation, Course, Disruption, ProblemType } from '@/api/types';
import { DECISION_BUTTON, DECISION_LABEL, DISRUPTION_ERRORS, DISRUPTION_LABEL, PROBLEM_TYPES, orderedOptions, pendingCount } from '@/lib/disruption';
import { COURSE_STATUS, minutes, won } from '@/lib/status';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppIcon from '@/components/AppIcon.vue';
import AppInput from '@/components/AppInput.vue';
import AppModal from '@/components/AppModal.vue';
import CompareTable from '@/components/CompareTable.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** S5 이용 중(FR-050~057): 변동 알림·비교·승인/거부, 현장 문제 신고, 이용 완료. */
const props = defineProps<{ courseCode: string }>();
const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();

const POLL_MS = 30_000;
const course = ref<Course | null>(null);
const items = ref<Disruption[]>([]);
const loading = ref(true);
const loadError = ref('');
const notFound = ref(false);
const busyId = ref<number | null>(null);
const notice = ref('');
const cancelDlg = ref<{ id: number; decision: 'approved' | 'skipped' | 'freetime'; list: AffectedReservation[] } | null>(null);
const reportOpen = ref(false);
const report = ref<{ spotId: number | ''; problemType: ProblemType; detail: string }>({ spotId: '', problemType: 'closed', detail: '' });
const reportErrors = ref<Record<string, string>>({});
const reportBusy = ref(false);
const completeBusy = ref(false);
const confirmBusy = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;
let alive = true;

async function loadCourse() {
  course.value = await courseApi.get(props.courseCode);
}
async function loadList() {
  items.value = await disruptionApi.list(props.courseCode);
}
async function load(first = false) {
  if (first) loading.value = true;
  try {
    await Promise.all([loadCourse(), loadList()]);
    if (!alive) return;
    loadError.value = '';
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else loadError.value = e instanceof ApiError ? e.message : '불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, () => { notFound.value = false; void load(true); }, { immediate: true });
onMounted(() => {
  timer = setInterval(() => { if (!document.hidden && !busyId.value) void load(); }, POLL_MS);
});
onBeforeUnmount(() => { alive = false; if (timer) clearInterval(timer); });

const spots = computed(() => [...(course.value?.spots ?? [])].sort((a, b) => a.visitOrder - b.visitOrder));
const pending = computed(() => items.value.filter((d) => d.decision === 'pending'));
const decided = computed(() => items.value.filter((d) => d.decision !== 'pending'));
const nPending = computed(() => pendingCount(items.value));
const inUse = computed(() => course.value?.status === 'in_use');
const spotLabel = (s: { spotType: string; place?: { name: string } | null }) => (s.spotType === 'free_time' ? '자유 시간' : (s.place?.name ?? '장소'));
const reportable = computed(() => spots.value.filter((s) => s.spotType === 'place'));
const when = (s?: string | null) => (s ? new Date(s.replace(' ', 'T')).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');

async function decide(d: Disruption, decision: 'approved' | 'rejected' | 'skipped' | 'freetime', cancelReservation = false) {
  busyId.value = d.disruptionId;
  notice.value = '';
  try {
    await disruptionApi.decide(d.disruptionId, { decision, ...(cancelReservation ? { cancelReservation: true } : {}) });
    cancelDlg.value = null;
    ui.toast(decision === 'approved' ? '대체 코스로 바꿨어요' : decision === 'rejected' ? '원래 코스를 유지해요' : decision === 'skipped' ? '구간을 건너뛰도록 바꿨어요' : '자유시간으로 바꿨어요', 'success');
    await load();
  } catch (e) {
    cancelDlg.value = null;
    if (e instanceof ApiError && e.code === 'RESERVATION_CANCEL_REQUIRED' && decision !== 'rejected') {
      cancelDlg.value = { id: d.disruptionId, decision: decision as 'approved' | 'skipped' | 'freetime', list: (e.extra.reservations ?? []) as AffectedReservation[] };
    } else if (e instanceof ApiError) {
      notice.value = DISRUPTION_ERRORS[e.code] ?? e.message;
      if (['STALE_PROPOSAL', 'PROPOSAL_EXPIRED', 'ALREADY_DECIDED', 'NO_SPOT'].includes(e.code)) await load();
    } else notice.value = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    busyId.value = null;
  }
}

function openReport() {
  report.value = { spotId: '', problemType: 'closed', detail: '' };
  reportErrors.value = {};
  reportOpen.value = true;
}
async function submitReport() {
  reportErrors.value = {};
  if (report.value.spotId === '') reportErrors.value.spotId = '문제가 있는 장소를 선택해 주세요';
  if (report.value.detail.length > 500) reportErrors.value.detail = '설명은 500자 이하입니다';
  if (Object.keys(reportErrors.value).length) return;
  reportBusy.value = true;
  try {
    const d = await disruptionApi.report(props.courseCode, { spotId: Number(report.value.spotId), problemType: report.value.problemType, ...(report.value.detail.trim() ? { detail: report.value.detail.trim() } : {}) });
    reportOpen.value = false;
    ui.toast(d.noAlternative ? '신고를 받았어요. 대체 장소가 없어 건너뛰기·자유시간을 고를 수 있어요' : '신고를 받았어요. 대체 코스를 확인해 주세요', 'success', 6000);
    await load();
  } catch (e) {
    reportErrors.value.form = e instanceof ApiError ? (DISRUPTION_ERRORS[e.code] ?? e.message) : '신고하지 못했습니다';
  } finally {
    reportBusy.value = false;
  }
}

async function confirmCourse() {
  confirmBusy.value = true;
  try {
    course.value = await courseApi.confirm(props.courseCode);
    ui.toast('코스를 확정했어요. 이제부터 일정 변동을 확인해 드려요', 'success');
    await loadList();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '확정하지 못했습니다', 'danger', 6000);
  } finally {
    confirmBusy.value = false;
  }
}
async function complete() {
  completeBusy.value = true;
  try {
    await courseApi.complete(props.courseCode);
    ui.toast('이용을 완료했어요', 'success');
    await router.push(auth.role === 'user' ? `/courses/${props.courseCode}/review` : `/courses/${props.courseCode}`);
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '처리하지 못했습니다', 'danger', 6000);
  } finally {
    completeBusy.value = false;
  }
}
</script>
<template>
  <div class="container page">
    <div v-if="notFound" class="panel stack" style="max-width: 560px; margin: 0 auto"><h1>코스를 찾을 수 없어요</h1><AppButton to="/my/courses">내 코스</AppButton></div>
    <template v-else>
      <div class="page-head">
        <div>
          <p class="eyebrow">S5 · 이용 중 · {{ courseCode }}</p>
          <h1>오늘의 코스</h1>
          <p v-if="course" class="row">
            <StatusBadge :kind="COURSE_STATUS[course.status].kind" :label="COURSE_STATUS[course.status].label" />
            <span class="muted">{{ course.visitDate }} · 버전 {{ course.versionNo }}</span>
            <StatusBadge v-if="nPending" kind="warning" :label="`변동 ${nPending}건 결정 필요`" data-testid="pending-badge" />
            <StatusBadge v-else-if="inUse" kind="success" label="변동 없음" />
          </p>
        </div>
        <div class="row">
          <AppButton variant="tertiary" :to="`/courses/${courseCode}`">코스 결과로</AppButton>
          <AppButton variant="tertiary" :disabled="!inUse" disabled-reason="코스를 확정한 뒤에 문제를 알릴 수 있어요. 코스 결과에서 '이대로 확정'을 눌러 주세요" @click="openReport">문제 알리기</AppButton>
          <AppButton :loading="completeBusy" :disabled="!inUse" disabled-reason="이용 중인 코스만 완료할 수 있어요. 코스를 확정하면 켜져요" @click="complete">이용 완료</AppButton>
        </div>
      </div>

      <p v-if="loadError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr; margin-bottom: var(--s4)">✕ {{ loadError }} <AppButton size="sm" variant="tertiary" @click="load(true)">다시 불러오기</AppButton></p>
      <div v-if="loading && !course" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 72px" /><div class="skel" style="height: 200px" /></div>

      <template v-if="course">
        <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="course.status === 'completed' ? 5 : 4" :label="`코스 #${course.courseCode}`" :budget="course.budget" />

        <section v-if="course.status === 'active'" class="gate gate-warn" role="note" style="margin-top: var(--s4)">
          <div class="gi"><AppIcon name="info" /></div>
          <h5><span>아직 확정하지 않은 코스예요</span></h5>
          <dl><dt>안내</dt><dd>확정하면 방문일 전에도 영업 상태와 날씨 예보를 확인해 변동을 알려 드려요.</dd></dl>
          <div class="acts"><AppButton size="sm" :loading="confirmBusy" @click="confirmCourse">이대로 확정</AppButton></div>
        </section>
        <section v-else-if="course.status === 'completed'" class="gate gate-review" role="note" style="margin-top: var(--s4)">
          <div class="gi"><AppIcon name="check" /></div>
          <h5><span>이용을 마친 코스예요</span></h5>
          <dl><dt>다음</dt><dd>평가를 남기면 다음 추천이 더 정확해져요.</dd></dl>
          <div class="acts"><AppButton size="sm" :to="`/courses/${courseCode}/review`" :disabled="auth.role !== 'user'" disabled-reason="평가는 사용자(회원) 계정에서만 남길 수 있어요. 로그인하면 쓸 수 있어요">평가하기</AppButton></div>
        </section>
        <p v-else-if="course.status !== 'in_use'" class="gate gate-block" role="alert" style="grid-template-columns: 1fr; margin-top: var(--s4)">✕ 이용 중인 코스가 아니에요({{ COURSE_STATUS[course.status].label }}).</p>

        <p v-if="notice" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr; margin-top: var(--s4)" data-testid="live-notice">▲ {{ notice }}</p>

        <div class="grid g2 live-grid" style="align-items: start; margin-top: var(--s4)">
          <section class="stack" aria-labelledby="h-now">
            <h2 id="h-now" style="margin: 0">일정 변동 <span class="small muted">{{ items.length }}건</span></h2>
            <div v-if="!items.length" class="panel muted" role="status">변동이 없어요. 새 변동이 생기면 이곳과 알림에 표시돼요.</div>

            <article v-for="d in pending" :key="d.disruptionId" class="panel stack disr pending" :aria-labelledby="`d-${d.disruptionId}`" data-testid="disruption-pending">
              <div class="row" style="justify-content: space-between">
                <h3 :id="`d-${d.disruptionId}`" style="margin: 0"><StatusBadge kind="warning" :label="DISRUPTION_LABEL[d.type]" /> {{ d.affectedPlaceName ?? '일정' }}</h3>
                <StatusBadge :kind="DECISION_LABEL.pending.kind" :label="DECISION_LABEL.pending.label" />
              </div>
              <p style="margin: 0">{{ d.reason }}</p>
              <p class="small muted" style="margin: 0">감지 {{ when(d.detectedAt ?? d.createdAt) }}<template v-if="d.expiresAt"> · {{ when(d.expiresAt) }}까지 결정하지 않으면 원래 코스를 유지해요</template></p>
              <CompareTable v-if="d.comparison" :comparison="d.comparison" before-label="지금 코스" after-label="대체 코스" />
              <p v-else-if="d.noAlternative" class="gate gate-warn" role="note" style="grid-template-columns: 1fr" data-testid="no-alternative">▲ 조건에 맞는 대체 장소가 없어요. 이 구간을 건너뛰거나 자유시간으로 바꿀 수 있어요.</p>
              <div class="row">
                <AppButton
                  v-for="o in orderedOptions(d.options)"
                  :key="o"
                  size="sm"
                  :variant="o === 'approved' ? 'primary' : 'tertiary'"
                  :loading="busyId === d.disruptionId"
                  :disabled="!inUse"
                  disabled-reason="이용 중인 코스에서만 결정할 수 있어요"
                  @click="decide(d, o)"
                >{{ DECISION_BUTTON[o] }}</AppButton>
              </div>
            </article>

            <article v-for="d in decided" :key="d.disruptionId" class="panel disr" :aria-label="`${DISRUPTION_LABEL[d.type]} ${d.affectedPlaceName ?? ''} 처리됨`">
              <div class="row" style="justify-content: space-between">
                <strong><StatusBadge kind="neutral" :label="DISRUPTION_LABEL[d.type]" /> {{ d.affectedPlaceName ?? '일정' }}</strong>
                <StatusBadge :kind="DECISION_LABEL[d.decision].kind" :label="DECISION_LABEL[d.decision].label" />
              </div>
              <p class="small muted" style="margin: var(--s1) 0 0">{{ d.reason }}</p>
            </article>
          </section>

          <aside class="stack" aria-labelledby="h-plan">
            <h2 id="h-plan" style="margin: 0">현재 일정</h2>
            <ol class="spotlist" aria-label="현재 일정">
              <li v-for="s in spots" :key="s.spotId" class="panel" style="padding: var(--s3) var(--s4)">
                <div class="row" style="justify-content: space-between">
                  <strong>{{ s.visitOrder }}. {{ spotLabel(s) }}</strong>
                  <span class="row" style="gap: var(--s1)">
                    <StatusBadge v-if="s.closed" kind="danger" label="휴무" />
                    <StatusBadge v-if="s.weatherWarning" kind="warning" label="날씨 주의" />
                    <StatusBadge v-if="s.reservationStatus === 'reserved'" kind="success" label="예약 확정" />
                    <StatusBadge v-else-if="s.reservationStatus === 'waiting'" kind="warning" label="대기 중" symbol="◔" />
                  </span>
                </div>
                <span v-if="s.startTime" class="small num" data-testid="live-spot-time" style="color: var(--action-text); font-weight: 700">{{ s.startTime }} ~ {{ s.endTime }}<template v-if="course?.timesEstimated"> (예상)</template></span>
                <span class="small muted">체류 {{ minutes(s.stayMinutes) }} · {{ won(s.estimatedCost) }}<template v-if="s.remainingBudget != null"> · 남은 예산 {{ won(s.remainingBudget) }}</template></span>
              </li>
            </ol>
            <div class="row"><AppButton size="sm" variant="tertiary" :to="`/courses/${courseCode}/modify`">장소 직접 수정</AppButton><AppButton size="sm" variant="tertiary" :to="`/courses/${courseCode}/history`">변경 이력</AppButton></div>
          </aside>
        </div>
      </template>
    </template>

    <AppModal :open="reportOpen" title="문제 알리기" @close="reportOpen = false">
      <form class="stack" novalidate @submit.prevent="submitReport">
        <p class="small muted" style="margin: 0">현장 상황을 알려 주면 대체 코스를 찾아 드려요.</p>
        <p v-if="reportErrors.form" class="err" role="alert" style="color: var(--danger-600); font-weight: 600; margin: 0">⚠ {{ reportErrors.form }}</p>
        <div class="field">
          <label for="rp-spot">문제가 있는 장소<span class="req" aria-hidden="true">*</span></label>
          <select id="rp-spot" v-model="report.spotId" class="select" required :aria-invalid="reportErrors.spotId ? 'true' : undefined" data-autofocus>
            <option value="">장소를 선택하세요</option>
            <option v-for="s in reportable" :key="s.spotId" :value="s.spotId">{{ s.visitOrder }}. {{ spotLabel(s) }}</option>
          </select>
          <div v-if="reportErrors.spotId" class="err" role="alert">⚠ {{ reportErrors.spotId }}</div>
        </div>
        <fieldset class="slots">
          <legend>어떤 문제인가요?</legend>
          <div class="stack" style="gap: var(--s2)">
            <label v-for="p in PROBLEM_TYPES" :key="p.value" class="consent" style="display: flex; gap: var(--s3); align-items: center; cursor: pointer">
              <input v-model="report.problemType" type="radio" name="problem" :value="p.value" style="width: 20px; height: 20px; accent-color: var(--action)" />
              <span>{{ p.label }}</span>
            </label>
          </div>
        </fieldset>
        <AppInput v-model="report.detail" label="자세한 내용(선택)" multiline maxlength="500" :error="reportErrors.detail" />
        <div class="row" style="justify-content: flex-end"><AppButton variant="tertiary" @click="reportOpen = false">닫기</AppButton><AppButton type="submit" :loading="reportBusy">신고하기</AppButton></div>
      </form>
    </AppModal>

    <ConfirmDialog :open="!!cancelDlg" title="예약이 취소돼요" confirm-label="예약을 취소하고 진행" danger require-check="예약 취소를 확인했어요" :busy="busyId !== null" @cancel="cancelDlg = null" @confirm="cancelDlg && decide(pending.find((p) => p.disruptionId === cancelDlg!.id) ?? items.find((p) => p.disruptionId === cancelDlg!.id)!, cancelDlg.decision, true)">
      <p style="margin: 0">바뀌는 장소에 예약이 있어요. 진행하면 아래 예약이 취소돼요.</p>
      <ul style="margin: 0; padding-left: 18px"><li v-for="r in cancelDlg?.list ?? []" :key="r.reservationId">{{ r.placeName }} ({{ r.status === 'waiting' ? '대기 중' : '예약 확정' }})</li></ul>
    </ConfirmDialog>
  </div>
</template>
<style>
.disr.pending { border: 2px solid var(--warning-600); }
@media (max-width: 860px) { .live-grid { grid-template-columns: 1fr; } }
</style>
