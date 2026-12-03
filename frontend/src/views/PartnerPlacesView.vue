<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, GateError } from '@/api/client';
import { partnerApi } from '@/api/endpoints';
import type { ChangeLog, GateInfo, PlaceUpdateResult, PlaceView } from '@/api/types';
import { humanizeGate } from '@/lib/gate-actions';
import { DAYS, FIELD_LABEL, LOG_STATUS, buildPatch, formFromPlace, formatLogValue, priceNeedsReview, validatePartner, type PartnerForm } from '@/lib/partner-form';
import { kstNow } from '@/lib/modify';
import { won } from '@/lib/status';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppIcon from '@/components/AppIcon.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import GateBlock from '@/components/GateBlock.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** S7 제휴 매장 정보 관리(FR-070~074, FR-079). */
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const places = ref<PlaceView[]>([]);
const loading = ref(true);
const loadError = ref('');
const forbidden = ref('');
const placeId = ref<number | null>(null);
const place = ref<PlaceView | null>(null);
const logs = ref<ChangeLog[]>([]);
const logsError = ref('');
const form = ref<PartnerForm | null>(null);
const serverGate = ref<GateInfo | null>(null);
const serverFields = ref<Record<string, string>>({});
const topError = ref('');
const saving = ref(false);
const result = ref<PlaceUpdateResult | null>(null);
const tempInput = ref('');
const today = kstNow().date;

onMounted(async () => {
  try {
    places.value = await partnerApi.list();
    const want = Number(route.query.placeId);
    // 목록에 없는 매장이 주소로 지정되면 그대로 조회해 서버의 403을 보여 준다.
    if (want) await select(want);
    else if (places.value.length) await select(places.value[0].placeId);
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : '담당 매장을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
});

async function select(id: number) {
  placeId.value = id;
  forbidden.value = '';
  result.value = null;
  serverGate.value = null;
  serverFields.value = {};
  topError.value = '';
  try {
    const [p, l] = await Promise.all([partnerApi.get(id), partnerApi.logs(id).catch((e) => { logsError.value = e instanceof ApiError ? e.message : '이력을 불러오지 못했습니다'; return [] as ChangeLog[]; })]);
    place.value = p;
    logs.value = l;
    if (l.length) logsError.value = '';
    form.value = formFromPlace(p);
  } catch (e) {
    place.value = null;
    form.value = null;
    if (e instanceof ApiError && e.status === 403) forbidden.value = e.message || '담당 매장이 아닙니다';
    else if (e instanceof ApiError && e.status === 404) forbidden.value = '매장을 찾을 수 없습니다';
    else topError.value = e instanceof ApiError ? e.message : '매장 정보를 불러오지 못했습니다';
  }
}
function onPick(v: string) {
  if (!v) return;
  void router.replace({ query: { placeId: v } });
  void select(Number(v));
}
watch(() => route.query.placeId, (v) => { if (v && Number(v) !== placeId.value) void select(Number(v)); });

const errors = computed(() => (form.value ? { ...validatePartner(form.value, today), ...serverFields.value } : {}));
const localErrors = computed(() => (form.value ? validatePartner(form.value, today) : {}));
const patch = computed(() => (place.value && form.value ? buildPatch(place.value, form.value) : null));
const g4Info = computed<GateInfo | null>(() => {
  const first = Object.values(localErrors.value)[0];
  if (!first) return serverGate.value;
  return humanizeGate({ gate: 'G4', reason: first, releaseActor: 'store_admin', nextActions: ['fix_input'] });
});
const reasonMissing = computed(() => !form.value?.changeReason.trim());
const saveDisabledReason = computed(() => {
  if (!form.value) return '';
  if (Object.keys(localErrors.value).length) return `입력 오류가 있어요: ${Object.values(localErrors.value)[0]}`;
  if (!patch.value && reasonMissing.value) return '바꾼 항목이 없어요';
  if (!patch.value) return '바꾼 항목이 없어요. 값을 고친 뒤 저장해 주세요';
  if (reasonMissing.value) return '변경 사유를 입력하면 저장할 수 있어요';
  return '';
});
const pricePreview = computed(() => (place.value && form.value && form.value.avgPrice !== '' && Number(form.value.avgPrice) !== place.value.avgPrice ? priceNeedsReview(place.value.avgPrice, Number(form.value.avgPrice)) : false));

function toggleDay(d: number) {
  if (!form.value) return;
  form.value.weeklyClosures = form.value.weeklyClosures.includes(d) ? form.value.weeklyClosures.filter((x) => x !== d) : [...form.value.weeklyClosures, d].sort();
}
function addTemp() {
  if (!form.value || !tempInput.value) return;
  if (!form.value.tempClosures.includes(tempInput.value)) form.value.tempClosures = [...form.value.tempClosures, tempInput.value].sort();
  tempInput.value = '';
}
function removeTemp(d: string) {
  if (form.value) form.value.tempClosures = form.value.tempClosures.filter((x) => x !== d);
}

async function save() {
  if (!place.value || !form.value || !patch.value || saveDisabledReason.value) return;
  saving.value = true;
  topError.value = '';
  serverGate.value = null;
  serverFields.value = {};
  try {
    const r = await partnerApi.update(place.value.placeId, patch.value);
    result.value = r;
    place.value = r;
    form.value = formFromPlace(r);
    logs.value = await partnerApi.logs(r.placeId).catch(() => logs.value);
    const pend = r.review?.pending.length ?? 0;
    ui.toast(pend ? '저장했어요. 가격 변경은 검수 중이에요' : '저장했어요', pend ? 'warning' : 'success');
  } catch (e) {
    if (e instanceof GateError) {
      serverGate.value = humanizeGate(e.toInfo());
      serverFields.value = { ...(e.fields ?? {}) };
    } else if (e instanceof ApiError && e.status === 403) forbidden.value = e.message || '담당 매장이 아닙니다';
    else if (e instanceof ApiError && e.fields) {
      serverFields.value = { ...e.fields };
      topError.value = e.message;
    } else topError.value = e instanceof ApiError ? e.message : '저장하지 못했습니다. 입력한 내용은 그대로 두었어요. 잠시 후 다시 시도해 주세요';
  } finally {
    saving.value = false;
  }
}
const when = (s: string) => new Date(s.replace(' ', 'T')).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
const placeOptions = computed(() => places.value.map((p) => ({ value: p.placeId, label: p.name })));
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">S7 · 제휴 매장 관리</p>
        <h1>내 매장 정보</h1>
        <p>영업시간·휴무·평균 가격을 직접 고치면 이 매장이 들어간 코스 사용자에게 변동이 알려져요.</p>
      </div>
    </div>

    <p v-if="loadError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ loadError }}</p>
    <div v-if="loading" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 72px" /><div class="skel" style="height: 240px" /></div>

    <div v-else-if="!places.length && !forbidden" class="panel stack" role="status"><h2 style="margin: 0">담당 매장이 없어요</h2><p class="muted" style="margin: 0">운영자가 계정에 매장을 연결하면 이곳에 나타나요. 연결이 필요하면 운영자에게 문의해 주세요.</p></div>

    <template v-else>
      <div style="max-width: 360px; margin-bottom: var(--s4)">
        <AppSelect :model-value="placeId" label="담당 매장" :options="placeOptions" placeholder="매장을 선택하세요" @update:model-value="onPick" />
      </div>

      <section v-if="forbidden" class="gate gate-block" role="alert" data-testid="forbidden">
        <div class="gi"><AppIcon name="lock" /></div>
        <h5><span>접근할 수 없는 매장이에요</span></h5>
        <dl><dt>사유</dt><dd>{{ forbidden }}</dd><dt>해제 방법</dt><dd>담당 매장은 운영자가 연결해 줘요. 위에서 내 매장을 선택하거나 운영자에게 연결을 요청하세요.</dd></dl>
      </section>

      <div v-if="place && form" class="stack">
        <p v-if="place.staleWarning" class="gate gate-warn" role="note" style="grid-template-columns: 1fr" data-testid="stale">▲ 영업시간이나 가격이 30일 넘게 갱신되지 않았어요. 사용자에게 &ldquo;정보 갱신 오래됨&rdquo;으로 표시돼요. 변경이 없어도 내용을 확인하고 저장해 주세요.</p>

        <section v-if="place.pendingPrice != null" class="gate gate-review" role="status" data-testid="pending-price">
          <div class="gi"><AppIcon name="hourglass" /></div>
          <h5><span>가격 변경 검수 중</span></h5>
          <dl><dt>요청 가격</dt><dd>{{ won(place.pendingPrice) }}</dd><dt>현재 적용 가격</dt><dd>{{ won(place.avgPrice) }} (판정 전까지 기존 가격을 유지해요)</dd><dt>해제 주체</dt><dd>운영자(직접 해제할 수 없어요)</dd></dl>
        </section>

        <div class="panel stack">
          <div class="row" style="justify-content: space-between"><h2 style="margin: 0">{{ place.name }}</h2><StatusBadge :kind="place.isActive ? 'success' : 'neutral'" :label="place.isActive ? '운영 중' : '비활성'" /></div>
          <p class="small muted" style="margin: 0">{{ place.address }} · 현재 평균 가격 {{ won(place.avgPrice) }}</p>
        </div>

        <form class="panel stack" novalidate aria-labelledby="h-edit" @submit.prevent="save">
          <h2 id="h-edit" style="margin: 0">정보 수정</h2>
          <GateBlock v-if="g4Info" :info="g4Info" />
          <p v-if="topError" class="err" role="alert" style="color: var(--danger-600); font-weight: 600; margin: 0">⚠ {{ topError }}</p>

          <fieldset class="pf"><legend>영업시간</legend>
            <div class="grid g2"><AppInput v-model="form.openTime" label="영업 시작" type="time" :error="errors.openTime" /><AppInput v-model="form.closeTime" label="영업 종료" type="time" :error="errors.closeTime" /></div>
          </fieldset>
          <fieldset class="pf"><legend>브레이크타임</legend>
            <div class="grid g2"><AppInput v-model="form.breakStart" label="시작" type="time" :error="errors.breakStart" help="없으면 비워 두세요" /><AppInput v-model="form.breakEnd" label="종료" type="time" :error="errors.breakEnd" /></div>
          </fieldset>
          <fieldset class="pf"><legend>정기휴무 요일</legend>
            <div class="daygrid" role="group" aria-label="정기휴무 요일">
              <button v-for="(n, d) in DAYS" :key="d" type="button" :aria-pressed="form.weeklyClosures.includes(d)" :aria-label="`${n}요일 ${form.weeklyClosures.includes(d) ? '휴무' : '영업'}`" @click="toggleDay(d)">{{ n }}</button>
            </div>
            <p class="small muted" style="margin: var(--s2) 0 0">눌러서 쉬는 요일을 표시해요(✓ 표시가 붙은 요일이 휴무).</p>
            <p v-if="form.weeklyClosures.length" class="small" style="margin: 0">✓ 휴무: {{ form.weeklyClosures.map((d) => `${DAYS[d]}요일`).join(', ') }}</p>
          </fieldset>
          <fieldset class="pf"><legend>임시휴무 (오늘 이후)</legend>
            <div class="row" style="align-items: flex-end">
              <div style="max-width: 220px"><AppInput v-model="tempInput" label="날짜 추가" type="date" :min="today" /></div>
              <AppButton size="sm" variant="tertiary" :disabled="!tempInput" disabled-reason="추가할 날짜를 먼저 선택해 주세요" @click="addTemp">추가</AppButton>
            </div>
            <ul class="row" style="list-style: none; padding: 0; margin: var(--s2) 0 0">
              <li v-for="d in form.tempClosures" :key="d"><span class="badge b-warning">{{ d }} <button type="button" class="btn btn-ghost btn-sm" :aria-label="`${d} 임시휴무 삭제`" @click="removeTemp(d)">✕</button></span></li>
              <li v-if="!form.tempClosures.length" class="small muted">등록된 임시휴무가 없어요</li>
            </ul>
            <p v-if="errors.tempClosures" class="err" role="alert" style="color: var(--danger-600); font-size: 13px; font-weight: 600">⚠ {{ errors.tempClosures }}</p>
          </fieldset>
          <fieldset class="pf"><legend>평균 가격</legend>
            <div style="max-width: 280px"><AppInput v-model="form.avgPrice" label="평균 가격" type="number" min="0" step="100" suffix="원" :error="errors.avgPrice" /></div>
            <p v-if="pricePreview" class="gate gate-warn" role="note" style="grid-template-columns: 1fr; margin-top: var(--s2)" data-testid="price-review-hint">▲ 기존보다 30% 넘게 오르거나 50% 넘게 내리면 &ldquo;검수 중&rdquo;으로 기록돼요. 운영자가 판정하기 전까지는 기존 가격 {{ won(place.avgPrice) }}이(가) 유지돼요.</p>
          </fieldset>

          <AppInput v-model="form.changeReason" label="변경 사유" multiline required maxlength="500" help="이력에 항목별로 남아요" :error="errors.changeReason" />

          <div class="row" style="justify-content: flex-end">
            <AppButton type="submit" size="lg" :loading="saving" :disabled="!!saveDisabledReason" :disabled-reason="saveDisabledReason">저장</AppButton>
          </div>
          <p v-if="saveDisabledReason" class="small muted" style="text-align: right; margin: 0" role="status">{{ saveDisabledReason }}</p>
        </form>

        <section v-if="result?.review?.pending.length" class="gate gate-review" role="status" data-testid="saved-pending">
          <div class="gi"><AppIcon name="hourglass" /></div>
          <h5><span>가격 변경은 검수 중이에요</span></h5>
          <dl><dt>안내</dt><dd>새 가격 {{ won(Number(result.review.pending[0].newValue)) }}은(는) 운영자가 판정하기 전까지 적용되지 않아요. 기존 가격 {{ won(place.avgPrice) }}이(가) 유지돼요. 다른 항목은 바로 반영됐어요.</dd></dl>
        </section>

        <section class="panel stack" aria-labelledby="h-logs">
          <h2 id="h-logs" style="margin: 0">변경 이력</h2>
          <p v-if="logsError" class="err" role="alert" style="color: var(--danger-600)">⚠ {{ logsError }}</p>
          <p v-if="!logs.length && !logsError" class="muted" style="margin: 0">아직 변경 이력이 없어요.</p>
          <div v-else class="scroll-x">
            <table class="t">
              <caption class="sr-only">매장 정보 변경 이력</caption>
              <thead><tr><th scope="col">시각</th><th scope="col">항목</th><th scope="col">변경 전</th><th scope="col">변경 후</th><th scope="col">사유</th><th scope="col">상태</th></tr></thead>
              <tbody>
                <tr v-for="l in logs" :key="l.logId">
                  <td>{{ when(l.changedAt) }}</td>
                  <td>{{ FIELD_LABEL[l.fieldName] ?? l.fieldName }}</td>
                  <td>{{ formatLogValue(l.fieldName, l.oldValue) }}</td>
                  <td>{{ formatLogValue(l.fieldName, l.newValue) }}</td>
                  <td>{{ l.changeReason }}<span v-if="l.changedByRole === 'admin'" class="small" style="display: block; color: var(--warning-600); font-weight: 700" data-testid="admin-edit">▲ 운영자 수정</span></td>
                  <td><StatusBadge :kind="LOG_STATUS[l.reviewStatus]?.kind ?? 'neutral'" :label="LOG_STATUS[l.reviewStatus]?.label ?? l.reviewStatus" /><span v-if="l.reviewNote" class="small muted" style="display: block">{{ l.reviewNote }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
<style>
.pf { border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--s4); margin: 0; }
.pf legend { font-weight: 700; padding: 0 var(--s2); }
</style>
