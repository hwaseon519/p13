<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { ApiError, GateError } from '@/api/client';
import { courseApi, reservationApi } from '@/api/endpoints';
import type { BookingOptions, Course, CourseSpot, GateInfo, Reservation } from '@/api/types';
import { humanizeGate, telHref } from '@/lib/gate-actions';
import { RESERVATION_STATUS, readReceipts, toReservedTime, validateReservation, writeReceipts, type StoredReceipt } from '@/lib/reservation';
import { COURSE_STATUS, won } from '@/lib/status';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import GateBlock from '@/components/GateBlock.vue';
import ProgressRail from '@/components/ProgressRail.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** S4 코스 내 장소 예약(FR-040~046). 모든 예약은 시뮬레이션이다. */
const props = defineProps<{ courseCode: string }>();
const auth = useAuthStore();
const ui = useUiStore();

interface SpotState {
  opts: BookingOptions | null;
  loading: boolean;
  error: string;
  gate: GateInfo | null;
  time: string;
  partySize: number | '';
  errors: Record<string, string>;
  busy: boolean;
  full: boolean;
}
const course = ref<Course | null>(null);
const loading = ref(true);
const loadError = ref('');
const notFound = ref(false);
const st = reactive<Record<number, SpotState>>({});
const receipts = ref<Record<number, StoredReceipt>>({});
const cancelTarget = ref<{ spot: CourseSpot; receipt: StoredReceipt } | null>(null);
const cancelBusy = ref(false);
let alive = true;
onBeforeUnmount(() => { alive = false; });

const blank = (party: number): SpotState => ({ opts: null, loading: false, error: '', gate: null, time: '', partySize: party, errors: {}, busy: false, full: false });

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const c = await courseApi.get(props.courseCode);
    if (!alive) return;
    course.value = c;
    receipts.value = readReceipts(props.courseCode);
    for (const s of c.spots) {
      if (!st[s.spotId]) st[s.spotId] = blank(c.request?.partySize ?? 1);
    }
    for (const s of bookable.value) if (s.reservationStatus === 'none') void loadOptions(s);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true;
    else loadError.value = e instanceof ApiError ? e.message : '코스를 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
watch(() => props.courseCode, () => { notFound.value = false; void load(); }, { immediate: true });

const spots = computed(() => [...(course.value?.spots ?? [])].sort((a, b) => a.visitOrder - b.visitOrder));
const bookable = computed(() => spots.value.filter((s) => s.spotType === 'place' && s.place?.bookingAvailable));
const others = computed(() => spots.value.filter((s) => s.spotType === 'place' && !s.place?.bookingAvailable));
const reservable = computed(() => course.value && (course.value.status === 'active' || course.value.status === 'in_use'));
const visitDate = computed(() => course.value?.visitDate ?? course.value?.request?.visitDate ?? '');

async function loadOptions(s: CourseSpot) {
  const x = st[s.spotId];
  x.loading = true;
  x.error = '';
  x.gate = null;
  try {
    const o = await reservationApi.options(props.courseCode, s.spotId, Number(x.partySize) || undefined);
    x.opts = o;
    if (!x.time) x.time = o.slots.find((sl) => sl.available)?.time ?? o.suggestedTime;
  } catch (e) {
    if (e instanceof GateError) x.gate = humanizeGate(e.toInfo());
    else x.error = e instanceof ApiError ? e.message : '예약 정보를 불러오지 못했습니다';
  } finally {
    x.loading = false;
  }
}

async function book(s: CourseSpot, joinWaitlist: boolean) {
  const x = st[s.spotId];
  x.errors = validateReservation({ time: x.time, partySize: x.partySize });
  if (Object.keys(x.errors).length) return;
  x.busy = true;
  x.error = '';
  x.gate = null;
  try {
    const r: Reservation = await reservationApi.create(props.courseCode, s.spotId, { reservedTime: toReservedTime(opts(s)?.date ?? visitDate.value, x.time), partySize: Number(x.partySize), joinWaitlist });
    receipts.value = { ...receipts.value, [s.spotId]: { reservationId: r.reservationId, status: r.status, reservedTime: r.reservedTime, partySize: r.partySize, externalBookingId: r.externalBookingId, isSimulated: r.isSimulated } };
    writeReceipts(props.courseCode, receipts.value);
    x.full = false;
    ui.toast(r.status === 'waiting' ? '대기 등록을 마쳤어요' : '예약을 확정했어요', 'success');
    course.value = await courseApi.get(props.courseCode);
  } catch (e) {
    if (e instanceof GateError) x.gate = humanizeGate(e.toInfo());
    else if (e instanceof ApiError && e.code === 'BOOKING_FULL') x.full = true;
    else if (e instanceof ApiError && e.fields) x.errors = { ...e.fields };
    else x.error = e instanceof ApiError ? e.message : '예약하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    x.busy = false;
  }
}
const opts = (s: CourseSpot) => st[s.spotId]?.opts ?? null;

async function doCancel() {
  const t = cancelTarget.value;
  if (!t) return;
  cancelBusy.value = true;
  try {
    await reservationApi.cancel(t.receipt.reservationId);
    const { [t.spot.spotId]: _gone, ...rest } = receipts.value;
    receipts.value = rest;
    writeReceipts(props.courseCode, rest);
    cancelTarget.value = null;
    ui.toast('예약을 취소했어요', 'success');
    course.value = await courseApi.get(props.courseCode);
    st[t.spot.spotId].time = '';
    void loadOptions(t.spot);
  } catch (e) {
    cancelTarget.value = null;
    if (e instanceof GateError) st[t.spot.spotId].gate = humanizeGate(e.toInfo());
    else if (e instanceof ApiError && (e.code === 'NOT_CANCELABLE' || e.status === 404)) {
      const { [t.spot.spotId]: _gone, ...rest } = receipts.value;
      receipts.value = rest;
      writeReceipts(props.courseCode, rest);
      ui.toast(e.message, 'warning', 6000);
      course.value = await courseApi.get(props.courseCode);
    } else ui.toast(e instanceof ApiError ? e.message : '취소하지 못했습니다', 'danger', 6000);
  } finally {
    cancelBusy.value = false;
  }
}
const when = (iso: string) => iso.replace('T', ' ').slice(0, 16);
const phoneOf = (s: CourseSpot, gate: GateInfo | null) => gate?.contactPhone ?? s.place?.phone ?? null;
</script>
<template>
  <div class="container page">
    <div v-if="notFound" class="panel stack" style="max-width: 560px; margin: 0 auto"><h1>코스를 찾을 수 없어요</h1><AppButton to="/my/courses">내 코스</AppButton></div>
    <template v-else>
      <div class="page-head">
        <div>
          <p class="eyebrow">S4 · 장소 예약 · {{ courseCode }}</p>
          <h1>가고 싶은 곳을 예약해요</h1>
          <p v-if="course"><StatusBadge :kind="COURSE_STATUS[course.status].kind" :label="COURSE_STATUS[course.status].label" /> <span class="muted">{{ visitDate }}</span></p>
        </div>
        <AppButton variant="tertiary" :to="`/courses/${courseCode}`">예약 없이 계속</AppButton>
      </div>

      <p v-if="!auth.isLoggedIn" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr; margin-bottom: var(--s4)">
        <span>▲ 예약은 회원만 할 수 있어요. 로그인하면 지금 코스가 계정으로 옮겨져요. <button type="button" class="btn btn-ghost btn-sm" @click="ui.openLogin($route.fullPath)">로그인</button></span>
      </p>
      <p class="gate gate-warn" role="note" style="grid-template-columns: 1fr; margin-bottom: var(--s4)"><span><StatusBadge kind="warning" label="시뮬레이션 예약" symbol="◔" /> 이 서비스의 예약은 시뮬레이션이에요. 실제 매장 예약이 아니에요.</span></p>
      <p v-if="loadError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ loadError }} <AppButton size="sm" variant="tertiary" @click="load">다시 불러오기</AppButton></p>
      <div v-if="loading && !course" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 72px" /><div class="skel" style="height: 200px" /></div>

      <template v-if="course">
        <ProgressRail :steps="['조건입력', '코스확인', '수정/예약', '이용', '평가']" :current="3" :label="`코스 #${course.courseCode}`" :budget="course.budget" />

        <p v-if="!reservable" class="gate gate-block" role="alert" style="grid-template-columns: 1fr; margin-top: var(--s4)">✕ 예약할 수 없는 상태의 코스예요({{ COURSE_STATUS[course.status].label }}). 확인 가능하거나 이용 중인 코스만 예약할 수 있어요.</p>

        <div class="stack" style="margin-top: var(--s4)">
          <p v-if="!bookable.length" class="panel muted">이 코스에는 예약을 받는 장소가 없어요.</p>

          <article v-for="s in bookable" :key="s.spotId" class="panel stack" :aria-labelledby="`rs-${s.spotId}`">
            <div class="row" style="justify-content: space-between">
              <div>
                <h2 :id="`rs-${s.spotId}`" style="margin: 0; font-size: 20px">{{ s.visitOrder }}. {{ s.place?.name }}</h2>
                <p class="small muted" style="margin: 0">{{ s.place?.category }} · 예상 {{ won(s.estimatedCost) }}</p>
              </div>
              <StatusBadge v-if="s.reservationStatus === 'reserved'" kind="success" label="예약 확정" />
              <StatusBadge v-else-if="s.reservationStatus === 'waiting'" kind="warning" label="대기 중" symbol="◔" />
              <StatusBadge v-else kind="neutral" label="예약 전" />
            </div>

            <GateBlock v-if="st[s.spotId]?.gate" :info="st[s.spotId].gate!">
              <template #release>
                <a v-if="telHref(phoneOf(s, st[s.spotId].gate))" class="btn btn-primary btn-sm" :href="telHref(phoneOf(s, st[s.spotId].gate))!">전화 걸기</a>
                <span v-else class="small muted">등록된 매장 연락처가 없어요</span>
                <AppButton size="sm" variant="tertiary" :to="`/courses/${courseCode}`">예약 없이 계속</AppButton>
              </template>
            </GateBlock>

            <!-- 예약 확정·대기 내역 -->
            <section v-if="s.reservationStatus !== 'none'" class="receipt" :aria-label="`${s.place?.name} 예약 내역`" data-testid="receipt">
              <template v-if="receipts[s.spotId]">
                <dl class="detail-dl">
                  <dt>상태</dt><dd>{{ RESERVATION_STATUS[receipts[s.spotId].status]?.label ?? receipts[s.spotId].status }}<StatusBadge v-if="receipts[s.spotId].isSimulated" kind="warning" label="시뮬레이션 예약" symbol="◔" style="margin-left: var(--s2)" /></dd>
                  <dt>예약번호</dt><dd class="mono">{{ receipts[s.spotId].externalBookingId ?? `#${receipts[s.spotId].reservationId}` }}</dd>
                  <dt>시간</dt><dd>{{ when(receipts[s.spotId].reservedTime) }}</dd>
                  <dt>인원</dt><dd>{{ receipts[s.spotId].partySize }}명</dd>
                </dl>
                <AppButton variant="tertiary" size="sm" @click="cancelTarget = { spot: s, receipt: receipts[s.spotId] }">예약 취소</AppButton>
              </template>
              <template v-else>
                <p class="small" style="margin: 0">이미 예약이 있어요. 이 기기에서 만든 예약이 아니라 예약 번호를 불러올 수 없어서 여기서는 취소할 수 없어요.</p>
                <a v-if="telHref(s.place?.phone)" class="btn btn-tertiary btn-sm" :href="telHref(s.place?.phone)!">매장에 전화 {{ s.place?.phone }}</a>
              </template>
            </section>

            <!-- 예약 폼 -->
            <form v-else-if="reservable && st[s.spotId]" class="stack" novalidate @submit.prevent="book(s, !!(st[s.spotId].opts && !st[s.spotId].opts!.available) || st[s.spotId].full)">
              <div v-if="st[s.spotId].loading" class="skel" style="height: 72px" role="status" aria-busy="true"><span class="sr-only">예약 가능 시간을 확인하는 중</span></div>
              <p v-if="st[s.spotId].error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ st[s.spotId].error }} <AppButton size="sm" variant="tertiary" @click="loadOptions(s)">다시 확인</AppButton></p>

              <template v-if="st[s.spotId].opts">
                <div class="row">
                  <StatusBadge v-if="st[s.spotId].opts!.available && !st[s.spotId].full" kind="success" label="예약 가능" />
                  <StatusBadge v-else kind="warning" label="만석" symbol="▲" />
                  <StatusBadge v-if="st[s.spotId].opts!.isSimulated" kind="warning" label="시뮬레이션 예약" symbol="◔" />
                </div>
                <fieldset class="slots">
                  <legend>시간대 ({{ st[s.spotId].opts!.date }})</legend>
                  <div class="chip-group" role="group" :aria-label="`${s.place?.name} 예약 시간대`">
                    <button
                      v-for="sl in st[s.spotId].opts!.slots"
                      :key="sl.time"
                      type="button"
                      class="chipx"
                      :aria-pressed="st[s.spotId].time === sl.time"
                      :aria-disabled="!sl.available ? 'true' : undefined"
                      @click="sl.available && (st[s.spotId].time = sl.time)"
                    >{{ sl.time }}<span class="small">{{ sl.available ? '' : ' ✕ 마감' }}</span></button>
                  </div>
                </fieldset>
                <p v-if="st[s.spotId].opts!.waitingTeams" class="small" role="status">▲ 현재 대기 {{ st[s.spotId].opts!.waitingTeams }}팀<template v-if="st[s.spotId].opts!.estimatedWaitMinutes"> · 예상 {{ st[s.spotId].opts!.estimatedWaitMinutes }}분</template></p>
                <p v-if="st[s.spotId].full" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr">▲ 만석이에요. 대기 등록을 하면 자리가 났을 때 순서대로 안내돼요.</p>
                <div class="grid g2" style="max-width: 420px">
                  <AppInput v-model="st[s.spotId].time" label="예약 시간" type="time" required :error="st[s.spotId].errors.reservedTime ?? st[s.spotId].errors.time" />
                  <AppInput v-model="st[s.spotId].partySize" label="인원" type="number" min="1" max="50" suffix="명" required :error="st[s.spotId].errors.partySize" />
                </div>
                <div class="row">
                  <AppButton v-if="st[s.spotId].opts!.available && !st[s.spotId].full" type="submit" :loading="st[s.spotId].busy">예약 확정</AppButton>
                  <AppButton v-else type="submit" :loading="st[s.spotId].busy">대기 등록</AppButton>
                </div>
              </template>
            </form>
          </article>

          <section v-if="others.length" class="panel" aria-label="예약을 받지 않는 장소">
            <h3>예약을 받지 않는 장소</h3>
            <ul class="small muted" style="margin: 0; padding-left: 18px"><li v-for="s in others" :key="s.spotId">{{ s.place?.name }}</li></ul>
          </section>
        </div>
      </template>
    </template>

    <ConfirmDialog :open="!!cancelTarget" title="예약을 취소할까요?" confirm-label="예약 취소" danger :busy="cancelBusy" @cancel="cancelTarget = null" @confirm="doCancel">
      <p style="margin: 0"><strong>{{ cancelTarget?.spot.place?.name }}</strong> 예약({{ cancelTarget ? when(cancelTarget.receipt.reservedTime) : '' }}, {{ cancelTarget?.receipt.partySize }}명)을 취소해요.</p>
      <p class="small muted" style="margin: 0">취소한 뒤에도 코스는 그대로 남아 있어요.</p>
    </ConfirmDialog>
  </div>
</template>
<style>
.receipt { background: var(--success-50); border: 1px solid var(--success-600); border-radius: var(--r-md); padding: var(--s4); display: flex; flex-direction: column; gap: var(--s3); align-items: flex-start; }
.slots { border: 0; padding: 0; margin: 0; }
.slots legend { font-size: 14px; font-weight: 700; padding: 0; margin-bottom: var(--s2); }
.chipx[aria-disabled="true"] { background: var(--surface-2); color: var(--text-disabled); cursor: not-allowed; }
</style>
