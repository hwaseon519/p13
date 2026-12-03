<script setup lang="ts">
/**
 * 2차 R2-12 (FR-321~326): 운영자 장소 관리. 전국 장소 검색·등록·수정·운영 종료·휴무 지정.
 * 같은 이름·가까운 위치의 장소가 있으면 서버가 409로 알려 주고, 합치기 또는 별도 등록을 고른다.
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ApiError, GateError } from '@/api/client';
import { adminPlaceApi, regionApi } from '@/api/endpoints';
import type { AdminPlace, AdminPlaceInput, Region } from '@/api/types';
import { GOV_CATEGORIES } from '@/lib/gov-form';
import { LICENSE_LABEL } from '@/lib/place-image';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import AppModal from '@/components/AppModal.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import PlacePhoto from '@/components/PlacePhoto.vue';

const ui = useUiStore();
const regions = ref<Region[]>([]);
const filter = reactive({ q: '', region: '', category: '', active: '' });
const page = ref(1);
const rows = ref<AdminPlace[]>([]);
const total = ref(0);
const pageSize = ref(20);
const loading = ref(false);
const listError = ref('');

async function load() {
  loading.value = true;
  listError.value = '';
  try {
    const r = await adminPlaceApi.search({ q: filter.q.trim() || undefined, region: filter.region || undefined, category: filter.category || undefined, active: filter.active === '' ? undefined : filter.active === 'true', page: page.value });
    rows.value = r.items;
    total.value = r.total;
    pageSize.value = r.pageSize;
  } catch (e) {
    listError.value = e instanceof ApiError ? e.message : '장소 목록을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
onMounted(async () => {
  regions.value = await regionApi.list().catch(() => []);
  await load();
});
watch(() => [filter.region, filter.category, filter.active], () => { page.value = 1; void load(); });
watch(page, load);
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const regionOpts = computed(() => regions.value.map((r) => ({ value: r.regionCode, label: r.name })));
const catLabel = (c: string) => GOV_CATEGORIES.find((x) => x.value === c)?.label ?? c;
const IO = [{ value: 'indoor', label: '실내' }, { value: 'outdoor', label: '실외' }, { value: 'both', label: '실내·실외' }];
const LICENSES = Object.entries(LICENSE_LABEL).map(([value, label]) => ({ value, label }));
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

/* ---------- 등록·수정 ---------- */
const editing = ref<AdminPlace | null>(null);
const formOpen = ref(false);
const saving = ref(false);
const errors = ref<Record<string, string>>({});
const formError = ref('');
const dup = ref<{ placeId: number; name: string } | null>(null);
const blank = () => ({ name: '', category: '', regionCode: '', address: '', lat: '', lng: '', avgPrice: '', openTime: '', closeTime: '', breakStart: '', breakEnd: '', avgStayMinutes: '', indoorOutdoor: '', parkingAvailable: '', bookingAvailable: '', phone: '', description: '', photoUrl: '', photoSource: '', photoLicense: '', changeReason: '' });
const f = reactive(blank());

function openNew() {
  editing.value = null;
  Object.assign(f, blank());
  errors.value = {};
  formError.value = '';
  dup.value = null;
  formOpen.value = true;
}
function openEdit(p: AdminPlace) {
  editing.value = p;
  Object.assign(f, blank(), {
    name: p.name, category: p.category, regionCode: p.regionCode, address: p.address ?? '', lat: String(p.lat ?? ''), lng: String(p.lng ?? ''),
    avgPrice: p.avgPrice != null ? String(p.avgPrice) : '', openTime: p.openTime ?? '', closeTime: p.closeTime ?? '', breakStart: p.breakStart ?? '', breakEnd: p.breakEnd ?? '',
    avgStayMinutes: p.avgStayMinutes != null ? String(p.avgStayMinutes) : '', indoorOutdoor: p.indoorOutdoor,
    parkingAvailable: p.parkingAvailable == null ? '' : String(p.parkingAvailable), bookingAvailable: p.bookingAvailable == null ? '' : String(p.bookingAvailable),
    phone: p.phone ?? '', description: p.description ?? '', photoUrl: p.photoUrl ?? '', photoSource: p.photoSource ?? '', photoLicense: p.photoLicense ?? '',
  });
  errors.value = {};
  formError.value = '';
  dup.value = null;
  formOpen.value = true;
}
const opt = (v: string) => (v.trim() === '' ? null : v.trim());
const optNum = (v: string) => (v.trim() === '' ? null : Number(v));
const optBool = (v: string) => (v === '' ? null : v === 'true');
function payload(): AdminPlaceInput {
  return {
    name: f.name.trim(), category: f.category, regionCode: f.regionCode, address: f.address.trim(), lat: Number(f.lat), lng: Number(f.lng),
    avgPrice: optNum(f.avgPrice), openTime: opt(f.openTime), closeTime: opt(f.closeTime), breakStart: opt(f.breakStart), breakEnd: opt(f.breakEnd),
    avgStayMinutes: optNum(f.avgStayMinutes), indoorOutdoor: f.indoorOutdoor as AdminPlaceInput['indoorOutdoor'],
    parkingAvailable: optBool(f.parkingAvailable), bookingAvailable: optBool(f.bookingAvailable), phone: opt(f.phone), description: opt(f.description),
    photoUrl: opt(f.photoUrl), photoSource: opt(f.photoSource), photoLicense: opt(f.photoLicense),
  };
}
function check(): boolean {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = '장소 이름을 입력해 주세요';
  if (!f.category) e.category = '업종을 골라 주세요';
  if (!f.regionCode) e.regionCode = '지역을 골라 주세요';
  if (!f.address.trim()) e.address = '주소를 입력해 주세요';
  if (f.lat === '' || Number.isNaN(Number(f.lat))) e.lat = '위도를 숫자로 입력해 주세요';
  if (f.lng === '' || Number.isNaN(Number(f.lng))) e.lng = '경도를 숫자로 입력해 주세요';
  if (!f.indoorOutdoor) e.indoorOutdoor = '실내·실외를 골라 주세요';
  if (f.photoUrl.trim() && (!f.photoSource.trim() || !f.photoLicense)) e.photoSource = '사진을 넣으려면 출처와 이용 유형을 함께 적어 주세요';
  if (editing.value && !f.changeReason.trim()) e.changeReason = '변경 사유를 적어 주세요';
  errors.value = e;
  return !Object.keys(e).length;
}
async function save(extra: Partial<AdminPlaceInput> = {}) {
  if (!check()) return;
  saving.value = true;
  formError.value = '';
  try {
    if (editing.value) {
      const r = await adminPlaceApi.update(editing.value.placeId, { ...payload(), changeReason: f.changeReason.trim() });
      ui.toast(r.notifiedCourses ? `수정했어요. 영향받는 코스 ${r.notifiedCourses}건에 알림을 보냈어요` : '수정했어요', 'success');
    } else {
      const r = await adminPlaceApi.create({ ...payload(), ...extra });
      ui.toast(r.merged ? `기존 장소 #${r.placeId}에 합쳤어요` : '장소를 등록했어요', 'success');
    }
    formOpen.value = false;
    dup.value = null;
    await load();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'DUPLICATE_PLACE') {
      const d = e.extra.existing ?? e.extra.candidates?.[0];
      dup.value = d ? { placeId: d.placeId, name: d.name } : { placeId: 0, name: '기존 장소' };
    } else if (e instanceof ApiError && e.fields) {
      errors.value = { ...e.fields };
      formError.value = e instanceof GateError ? e.reason : e.message;
    } else formError.value = e instanceof ApiError ? e.message : '저장하지 못했습니다';
  } finally {
    saving.value = false;
  }
}

/* ---------- 운영 종료·휴무 ---------- */
const actTarget = ref<AdminPlace | null>(null);
const actReason = ref('');
const actBusy = ref(false);
async function toggleActive() {
  const p = actTarget.value;
  if (!p || !actReason.value.trim()) return;
  actBusy.value = true;
  try {
    const r = await adminPlaceApi.setActive(p.placeId, !p.active, actReason.value.trim());
    ui.toast(r.active ? '운영을 다시 시작했어요' : `운영 종료로 바꿨어요${r.notifiedCourses ? ` (코스 ${r.notifiedCourses}건 알림)` : ''}`, 'success');
    actTarget.value = null;
    await load();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '바꾸지 못했습니다', 'danger', 6000);
  } finally {
    actBusy.value = false;
  }
}
const clTarget = ref<AdminPlace | null>(null);
const clDays = ref<number[]>([]);
const clDates = ref('');
const clReason = ref('');
const clBusy = ref(false);
function openClosures(p: AdminPlace) {
  clTarget.value = p;
  clDays.value = [...(p.weeklyClosures ?? [])];
  clDates.value = (p.tempClosures ?? []).join(', ');
  clReason.value = '';
}
async function saveClosures() {
  const p = clTarget.value;
  if (!p || !clReason.value.trim()) return;
  clBusy.value = true;
  try {
    const tempDates = clDates.value.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
    await adminPlaceApi.setClosures(p.placeId, { weeklyDays: [...clDays.value].sort(), tempDates, changeReason: clReason.value.trim() });
    ui.toast('휴무를 저장했어요', 'success');
    clTarget.value = null;
    await load();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '저장하지 못했습니다', 'danger', 6000);
  } finally {
    clBusy.value = false;
  }
}
const SOURCE: Record<string, string> = { partner: '제휴', gov: '지자체', public_api: '공공데이터', admin: '운영자', tourapi: '관광공사' };
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">운영 · 장소 관리</p>
        <h1>장소 관리</h1>
        <p>전국 장소를 찾아 고치고, 새 장소를 등록해요. 여러 곳은 CSV로 한 번에 올릴 수 있어요.</p>
      </div>
      <div class="row">
        <AppButton variant="tertiary" to="/admin/places/import">CSV 일괄 등록</AppButton>
        <AppButton data-testid="new-place" @click="openNew">장소 등록</AppButton>
      </div>
    </div>

    <form class="panel adm-filter" role="search" @submit.prevent="page = 1; load()">
      <AppInput v-model="filter.q" label="검색" placeholder="이름·주소" maxlength="50" />
      <AppSelect v-model="filter.region" label="지역" placeholder="전체" :options="regionOpts" />
      <AppSelect v-model="filter.category" label="업종" placeholder="전체" :options="GOV_CATEGORIES" />
      <AppSelect v-model="filter.active" label="운영" placeholder="전체" :options="[{ value: 'true', label: '운영 중' }, { value: 'false', label: '운영 종료' }]" />
      <div class="row" style="align-self: end"><AppButton type="submit" :loading="loading">찾기</AppButton></div>
    </form>

    <p v-if="listError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ listError }}</p>
    <p class="small muted" role="status">총 {{ total.toLocaleString('ko-KR') }}곳</p>
    <div class="adm-table-wrap">
      <table class="adm-table" aria-label="장소 목록">
        <thead><tr><th scope="col">장소</th><th scope="col">지역</th><th scope="col">업종</th><th scope="col">출처</th><th scope="col">상태</th><th scope="col"><span class="sr-only">작업</span></th></tr></thead>
        <tbody>
          <tr v-for="p in rows" :key="p.placeId">
            <td><strong>{{ p.name }}</strong><br /><span class="small muted">#{{ p.placeId }} · {{ p.address }}</span></td>
            <td>{{ p.regionName }}</td>
            <td>{{ catLabel(p.category) }}</td>
            <td>{{ SOURCE[p.sourceType] ?? p.sourceType }}<template v-if="p.organizationName"><br /><span class="small muted">{{ p.organizationName }}</span></template></td>
            <td><StatusBadge :kind="p.active ? 'success' : 'danger'" :label="p.active ? '운영 중' : '운영 종료'" /></td>
            <td>
              <div class="row" style="gap: var(--s1); flex-wrap: nowrap">
                <AppButton size="sm" variant="tertiary" @click="openEdit(p)">수정</AppButton>
                <AppButton size="sm" variant="ghost" @click="openClosures(p)">휴무</AppButton>
                <AppButton size="sm" variant="ghost" @click="actTarget = p; actReason = ''">{{ p.active ? '운영 종료' : '운영 재개' }}</AppButton>
              </div>
            </td>
          </tr>
          <tr v-if="!rows.length && !loading"><td colspan="6" class="muted">조건에 맞는 장소가 없어요.</td></tr>
        </tbody>
      </table>
    </div>
    <nav class="row" aria-label="페이지" style="justify-content: center; margin-top: var(--s4)">
      <AppButton size="sm" variant="tertiary" :disabled="page <= 1" disabled-reason="첫 페이지예요" @click="page--">이전</AppButton>
      <span class="small">{{ page }} / {{ pages }}</span>
      <AppButton size="sm" variant="tertiary" :disabled="page >= pages" disabled-reason="마지막 페이지예요" @click="page++">다음</AppButton>
    </nav>

    <AppModal :open="formOpen" :title="editing ? `${editing.name} 수정` : '장소 등록'" width="640px" @close="formOpen = false">
      <form class="stack" novalidate @submit.prevent="save()">
        <p v-if="formError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ formError }}</p>
        <div v-if="dup" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr" data-testid="dup-choice">
          <span>▲ 이름과 위치가 같은 장소 <strong>{{ dup.name }}</strong>{{ dup.placeId ? ` (#${dup.placeId})` : '' }}가 이미 있어요. 어떻게 할까요?</span>
          <div class="row">
            <AppButton v-if="dup.placeId" size="sm" :loading="saving" @click="save({ mergeInto: dup.placeId })">기존 장소에 합치기</AppButton>
            <AppButton size="sm" variant="tertiary" :loading="saving" @click="save({ forceSeparate: true })">별도 장소로 등록</AppButton>
          </div>
        </div>
        <div class="grid g2">
          <AppInput v-model="f.name" label="장소 이름" required maxlength="100" :error="errors.name" />
          <AppSelect v-model="f.category" label="업종" required :options="GOV_CATEGORIES" :error="errors.category" />
          <AppSelect v-model="f.regionCode" label="지역" required :options="regionOpts" :error="errors.regionCode" />
          <AppSelect v-model="f.indoorOutdoor" label="실내·실외" required :options="IO" :error="errors.indoorOutdoor" />
        </div>
        <AppInput v-model="f.address" label="주소" required maxlength="200" :error="errors.address" />
        <div class="grid g2">
          <AppInput v-model="f.lat" label="위도" required inputmode="decimal" :error="errors.lat" />
          <AppInput v-model="f.lng" label="경도" required inputmode="decimal" :error="errors.lng" />
          <AppInput v-model="f.openTime" label="여는 시각" type="time" :error="errors.openTime" />
          <AppInput v-model="f.closeTime" label="닫는 시각" type="time" :error="errors.closeTime" />
          <AppInput v-model="f.breakStart" label="브레이크 시작" type="time" :error="errors.breakStart" />
          <AppInput v-model="f.breakEnd" label="브레이크 끝" type="time" :error="errors.breakEnd" />
          <AppInput v-model="f.avgPrice" label="1인 평균 가격(원)" inputmode="numeric" :error="errors.avgPrice" />
          <AppInput v-model="f.avgStayMinutes" label="평균 체류(분)" inputmode="numeric" :error="errors.avgStayMinutes" />
          <AppSelect v-model="f.parkingAvailable" label="주차" placeholder="정보 없음" :options="[{ value: 'true', label: '가능' }, { value: 'false', label: '불가' }]" />
          <AppSelect v-model="f.bookingAvailable" label="예약" placeholder="정보 없음" :options="[{ value: 'true', label: '가능' }, { value: 'false', label: '불가' }]" />
          <AppInput v-model="f.phone" label="전화" maxlength="20" :error="errors.phone" />
        </div>
        <AppInput v-model="f.description" label="소개" maxlength="1000" :error="errors.description" />
        <fieldset class="stack" style="border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--s4)">
          <legend class="small" style="font-weight: 700">사진 (선택, https 주소만)</legend>
          <AppInput v-model="f.photoUrl" label="사진 주소" placeholder="https://" maxlength="500" :error="errors.photoUrl" />
          <div class="grid g2">
            <AppInput v-model="f.photoSource" label="출처" maxlength="100" :error="errors.photoSource" />
            <AppSelect v-model="f.photoLicense" label="이용 유형" :options="LICENSES" :error="errors.photoLicense" />
          </div>
          <PlacePhoto v-if="f.photoUrl.startsWith('https://')" :name="f.name || '미리보기'" :category="f.category" :photo="{ url: f.photoUrl, source: f.photoSource, license: f.photoLicense }" size="lg" />
        </fieldset>
        <AppInput v-if="editing" v-model="f.changeReason" label="변경 사유" required maxlength="200" :error="errors.changeReason" />
      </form>
      <template #footer>
        <AppButton variant="tertiary" @click="formOpen = false">닫기</AppButton>
        <AppButton :loading="saving" data-testid="save-place" @click="save()">{{ editing ? '수정 저장' : '등록' }}</AppButton>
      </template>
    </AppModal>

    <AppModal :open="!!actTarget" :title="actTarget?.active ? '운영 종료로 바꿀까요?' : '운영을 다시 시작할까요?'" @close="actTarget = null">
      <p v-if="actTarget?.active" style="margin-top: 0">새 코스 추천에서 빠지고, 이 장소가 들어간 예정 코스에는 알림이 가요.</p>
      <AppInput v-model="actReason" label="사유" required maxlength="200" />
      <template #footer>
        <AppButton variant="tertiary" @click="actTarget = null">돌아가기</AppButton>
        <AppButton :variant="actTarget?.active ? 'danger' : 'primary'" :loading="actBusy" :disabled="!actReason.trim()" disabled-reason="사유를 적으면 진행할 수 있어요" @click="toggleActive">확인</AppButton>
      </template>
    </AppModal>

    <AppModal :open="!!clTarget" :title="`${clTarget?.name ?? ''} 휴무`" @close="clTarget = null">
      <fieldset style="border: 0; padding: 0; margin: 0">
        <legend class="small" style="font-weight: 700">정기 휴무 요일</legend>
        <div class="chip-group">
          <button v-for="(d, i) in DAYS" :key="d" type="button" class="chipx" :aria-pressed="clDays.includes(i)" @click="clDays = clDays.includes(i) ? clDays.filter((x) => x !== i) : [...clDays, i]">{{ d }}</button>
        </div>
      </fieldset>
      <AppInput v-model="clDates" label="임시 휴무일 (YYYY-MM-DD, 쉼표로 구분)" placeholder="2026-12-24, 2026-12-25" />
      <AppInput v-model="clReason" label="변경 사유" required maxlength="200" />
      <template #footer>
        <AppButton variant="tertiary" @click="clTarget = null">돌아가기</AppButton>
        <AppButton :loading="clBusy" :disabled="!clReason.trim()" disabled-reason="사유를 적으면 저장할 수 있어요" @click="saveClosures">저장</AppButton>
      </template>
    </AppModal>
  </div>
</template>
<style>
.adm-filter { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: var(--s3); margin-bottom: var(--s4); }
@media (max-width: 860px) { .adm-filter { grid-template-columns: 1fr 1fr; } }
.adm-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.adm-table { width: 100%; border-collapse: collapse; font-size: 14px; background: var(--surface); }
.adm-table th, .adm-table td { text-align: left; padding: var(--s3); border-bottom: 1px solid var(--border); vertical-align: top; }
.adm-table th { color: var(--text-3); font-weight: 700; white-space: nowrap; }
</style>
