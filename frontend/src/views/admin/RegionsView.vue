<script setup lang="ts">
/**
 * 2차 R2-13 (FR-331~335): 운영 지역 관리. 시·도별로 시·군·구의 장소 수와 업종 분포를 보고 공개를 켜고 끈다.
 * 기준(장소 수) 미만이면 서버가 막고, 확인을 받아야 공개할 수 있다. 인접 지역은 양방향으로 저장된다.
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { ApiError } from '@/api/client';
import { adminRegionApi } from '@/api/endpoints';
import type { AdminRegion } from '@/api/types';
import { GOV_CATEGORIES } from '@/lib/gov-form';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import AppModal from '@/components/AppModal.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import StatusBadge from '@/components/StatusBadge.vue';

const ui = useUiStore();
const all = ref<AdminRegion[]>([]);
const loading = ref(true);
const error = ref('');
const province = ref('');
async function load() {
  loading.value = true;
  error.value = '';
  try {
    all.value = await adminRegionApi.list();
    if (!province.value) province.value = all.value.find((r) => r.level === 'province')?.regionCode ?? '';
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '지역을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
onMounted(load);
const provinces = computed(() => all.value.filter((r) => r.level === 'province'));
const provOpts = computed(() => provinces.value.map((p) => ({ value: p.regionCode, label: `${p.name} (${districtsOf(p.regionCode).filter((d) => d.isOpen).length}곳 공개)` })));
const districtsOf = (code: string) => all.value.filter((r) => r.level === 'district' && r.parentCode === code);
const districts = computed(() => districtsOf(province.value));
const orphans = computed(() => all.value.filter((r) => r.level === 'district' && !r.parentCode));
const nameOf = (code: string) => all.value.find((r) => r.regionCode === code)?.name ?? code;
const catLabel = (c: string) => GOV_CATEGORIES.find((x) => x.value === c)?.label ?? c;
const topCats = (r: AdminRegion) => Object.entries(r.categoryCounts).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => `${catLabel(c)} ${n}`).join(' · ');

/* 공개 토글 */
const busy = ref('');
const below = ref<AdminRegion | null>(null);
async function setOpen(r: AdminRegion, open: boolean, confirm = false) {
  busy.value = r.regionCode;
  try {
    await adminRegionApi.setOpen(r.regionCode, open, confirm);
    ui.toast(open ? `${r.name}을(를) 공개했어요` : `${r.name}을(를) 비공개로 바꿨어요`, 'success');
    below.value = null;
    await load();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'BELOW_THRESHOLD') below.value = r;
    else ui.toast(e instanceof ApiError ? e.message : '바꾸지 못했습니다', 'danger', 6000);
  } finally {
    busy.value = '';
  }
}

/* 인접 지역 */
const adjTarget = ref<AdminRegion | null>(null);
const adjSel = ref<string[]>([]);
const adjBusy = ref(false);
const adjCandidates = computed(() => all.value.filter((r) => r.level === 'district' && r.regionCode !== adjTarget.value?.regionCode));
function openAdj(r: AdminRegion) {
  adjTarget.value = r;
  adjSel.value = [...r.adjacentCodes];
}
async function saveAdj() {
  if (!adjTarget.value) return;
  adjBusy.value = true;
  try {
    await adminRegionApi.setAdjacent(adjTarget.value.regionCode, adjSel.value);
    ui.toast('인접 지역을 저장했어요', 'success');
    adjTarget.value = null;
    await load();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '저장하지 못했습니다', 'danger', 6000);
  } finally {
    adjBusy.value = false;
  }
}

/* 지역 추가 */
const addOpen = ref(false);
const addBusy = ref(false);
const addErr = ref<Record<string, string>>({});
const add = reactive({ regionCode: '', name: '', shortName: '', centerLat: '', centerLng: '' });
async function create() {
  addBusy.value = true;
  addErr.value = {};
  try {
    await adminRegionApi.create({ regionCode: add.regionCode.trim(), name: add.name.trim(), shortName: add.shortName.trim(), parentCode: province.value, centerLat: Number(add.centerLat), centerLng: Number(add.centerLng) });
    ui.toast('지역을 추가했어요. 장소를 채운 뒤 공개해 주세요', 'success');
    addOpen.value = false;
    Object.assign(add, { regionCode: '', name: '', shortName: '', centerLat: '', centerLng: '' });
    await load();
  } catch (e) {
    if (e instanceof ApiError && e.fields) addErr.value = e.fields;
    else ui.toast(e instanceof ApiError ? e.message : '추가하지 못했습니다', 'danger', 6000);
  } finally {
    addBusy.value = false;
  }
}
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">운영 · 지역</p>
        <h1>운영 지역 관리</h1>
        <p>시·군·구마다 장소가 충분한지 보고 사용자에게 공개할지 정해요. 공개한 지역만 코스 만들기에서 고를 수 있어요.</p>
      </div>
    </div>
    <p v-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ error }} <AppButton size="sm" variant="tertiary" @click="load">다시 시도</AppButton></p>
    <div class="row" style="align-items: end; margin-bottom: var(--s4)">
      <div style="min-width: 260px"><AppSelect v-model="province" label="시·도" :options="provOpts" /></div>
      <AppButton variant="tertiary" :disabled="!province" disabled-reason="시·도를 먼저 골라 주세요" @click="addOpen = true">시·군·구 추가</AppButton>
    </div>
    <div v-if="loading" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 120px" /></div>
    <div v-else class="adm-table-wrap">
      <table class="adm-table" aria-label="시·군·구 목록" data-testid="region-table">
        <thead><tr><th scope="col">지역</th><th scope="col">활성 장소</th><th scope="col">업종 분포</th><th scope="col">인접</th><th scope="col">공개</th></tr></thead>
        <tbody>
          <tr v-for="r in [...districts, ...(province ? [] : orphans)]" :key="r.regionCode">
            <td><strong>{{ r.name }}</strong><br /><span class="small muted">{{ r.regionCode }}</span></td>
            <td>
              <b class="num">{{ r.activePlaceCount }}</b> / 기준 {{ r.threshold }}
              <br /><StatusBadge :kind="r.meetsThreshold ? 'success' : 'warning'" :label="r.meetsThreshold ? '기준 충족' : '장소 부족'" />
            </td>
            <td class="small">{{ topCats(r) || '-' }}</td>
            <td class="small">
              {{ r.adjacentCodes.map(nameOf).join(', ') || '없음' }}
              <br /><button type="button" class="btn btn-ghost btn-sm" @click="openAdj(r)">바꾸기</button>
            </td>
            <td>
              <StatusBadge :kind="r.isOpen ? 'success' : 'neutral'" :label="r.isOpen ? '공개' : '준비 중'" />
              <br />
              <AppButton size="sm" :variant="r.isOpen ? 'ghost' : 'secondary'" :loading="busy === r.regionCode" :data-testid="`toggle-${r.regionCode}`" @click="setOpen(r, !r.isOpen)">{{ r.isOpen ? '비공개로' : '공개하기' }}</AppButton>
            </td>
          </tr>
          <tr v-if="!districts.length"><td colspan="5" class="muted">이 시·도에는 아직 등록된 시·군·구가 없어요. "시·군·구 추가"로 만들어 주세요.</td></tr>
        </tbody>
      </table>
    </div>
    <p v-if="orphans.length" class="small muted" style="margin-top: var(--s4)">시·도가 지정되지 않은 1차 지역: {{ orphans.map((o) => o.name).join(', ') }}</p>

    <ConfirmDialog :open="!!below" title="장소가 기준보다 적어요" confirm-label="그래도 공개" :busy="!!busy" require-check="장소가 부족하면 코스를 만들지 못할 수 있음을 확인했어요" @confirm="below && setOpen(below, true, true)" @cancel="below = null">
      <p style="margin: 0">{{ below?.name }}의 활성 장소는 {{ below?.activePlaceCount }}곳으로 기준({{ below?.threshold }}곳)보다 적어요. 공개하면 사용자가 고를 수 있지만 "장소 부족" 안내를 받게 돼요.</p>
    </ConfirmDialog>

    <AppModal :open="!!adjTarget" :title="`${adjTarget?.name ?? ''} 인접 지역`" @close="adjTarget = null">
      <p class="small muted" style="margin-top: 0">"인근 지역 포함"을 고르면 이 지역들의 장소도 후보가 돼요. 상대 지역에도 함께 저장돼요.</p>
      <div class="chip-group" style="max-height: 300px; overflow: auto">
        <button v-for="c in adjCandidates" :key="c.regionCode" type="button" class="chipx" :aria-pressed="adjSel.includes(c.regionCode)" @click="adjSel = adjSel.includes(c.regionCode) ? adjSel.filter((x) => x !== c.regionCode) : [...adjSel, c.regionCode]">{{ c.name }}</button>
      </div>
      <template #footer>
        <AppButton variant="tertiary" @click="adjTarget = null">돌아가기</AppButton>
        <AppButton :loading="adjBusy" @click="saveAdj">저장</AppButton>
      </template>
    </AppModal>

    <AppModal :open="addOpen" title="시·군·구 추가" @close="addOpen = false">
      <form class="stack" novalidate @submit.prevent="create">
        <p class="small muted" style="margin: 0">상위 시·도: {{ nameOf(province) }}. 새 지역은 "준비 중"으로 만들어져요.</p>
        <AppInput v-model="add.regionCode" label="지역 코드 (예: busan-haeundae)" required maxlength="20" :error="addErr.regionCode" />
        <AppInput v-model="add.name" label="전체 이름 (예: 부산광역시 해운대구)" required maxlength="50" :error="addErr.name" />
        <AppInput v-model="add.shortName" label="짧은 이름 (예: 해운대구)" required maxlength="20" :error="addErr.shortName" />
        <div class="grid g2">
          <AppInput v-model="add.centerLat" label="중심 위도" required inputmode="decimal" :error="addErr.centerLat" />
          <AppInput v-model="add.centerLng" label="중심 경도" required inputmode="decimal" :error="addErr.centerLng" />
        </div>
      </form>
      <template #footer>
        <AppButton variant="tertiary" @click="addOpen = false">닫기</AppButton>
        <AppButton :loading="addBusy" @click="create">추가</AppButton>
      </template>
    </AppModal>
  </div>
</template>
