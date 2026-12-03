<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { adminApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { AccountRow, OrganizationOption, PlaceOption, RbacRole, Role } from '@/api/types';
import { ROLE_LABEL } from '@/lib/permissions';
import { generateTempPassword } from '@/lib/password';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import AppSelect from '@/components/AppSelect.vue';
import AppModal from '@/components/AppModal.vue';
import RoleBadge from '@/components/RoleBadge.vue';
import StatusBadge from '@/components/StatusBadge.vue';

const ui = useUiStore();
const tab = ref<'accounts' | 'rbac'>('accounts');
const tabs = [
  { id: 'accounts', label: '계정 관리' },
  { id: 'rbac', label: '권한 관리' },
] as const;
const tabBtns = ref<HTMLButtonElement[]>([]);
function onTabKey(e: KeyboardEvent, i: number) {
  const n = tabs.length;
  const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
  if (next < 0) return;
  e.preventDefault();
  tab.value = tabs[next].id;
  void nextTick(() => tabBtns.value[next]?.focus());
}

/* ---------- 목록 ---------- */
const filter = reactive({ role: '', status: '', q: '' });
const rows = ref<AccountRow[]>([]);
const loading = ref(false);
const listError = ref('');
async function load() {
  loading.value = true;
  listError.value = '';
  try {
    const r = await adminApi.accounts({ role: filter.role, status: filter.status, q: filter.q.trim() });
    rows.value = Array.isArray(r) ? r : (r?.items ?? []);
  } catch (e) {
    listError.value = e instanceof ApiError ? e.message : '목록을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
const roleOptions = (Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }));

/* ---------- 선택용 데이터 ---------- */
const orgs = ref<OrganizationOption[]>([]);
const placeResults = ref<PlaceOption[]>([]);
const placeQuery = ref('');
let placeTimer: ReturnType<typeof setTimeout> | undefined;
async function searchPlaces() {
  try {
    placeResults.value = await adminApi.places(placeQuery.value.trim());
  } catch {
    placeResults.value = [];
  }
}
watch(placeQuery, () => {
  clearTimeout(placeTimer);
  placeTimer = setTimeout(searchPlaces, 250);
});
const placeNames = reactive<Record<number, string>>({});
function rememberPlaces(list: PlaceOption[]) {
  for (const p of list) placeNames[p.placeId] = p.name;
}
watch(placeResults, rememberPlaces);

/* ---------- 생성 ---------- */
const creating = ref(false);
const create = reactive({ email: '', nickname: '', role: 'store_admin' as 'store_admin' | 'gov_admin', password: '', placeIds: [] as number[], organizationId: '' });
const createErrors = ref<Record<string, string>>({});
const createBusy = ref(false);
const issued = ref<{ email: string; password: string } | null>(null);

function openCreate() {
  Object.assign(create, { email: '', nickname: '', role: 'store_admin', password: generateTempPassword(), placeIds: [], organizationId: '' });
  createErrors.value = {};
  creating.value = true;
  if (!orgs.value.length) void adminApi.organizations().then((o) => (orgs.value = o)).catch(() => undefined);
  placeQuery.value = '';
  void searchPlaces();
}
async function submitCreate() {
  const e: Record<string, string> = {};
  if (!/^\S+@\S+\.\S+$/.test(create.email.trim())) e.email = '이메일 형식이 아닙니다';
  if (!create.nickname.trim()) e.nickname = '닉네임을 입력해 주세요';
  if (create.password.length < 10) e.password = '비밀번호는 10자 이상이어야 합니다';
  if (create.role === 'store_admin' && !create.placeIds.length) e.placeIds = '담당 매장을 한 곳 이상 선택해 주세요';
  if (create.role === 'gov_admin' && !create.organizationId) e.organizationId = '소속 기관을 선택해 주세요';
  createErrors.value = e;
  if (Object.keys(e).length) return;
  createBusy.value = true;
  try {
    await adminApi.createAccount({
      email: create.email.trim(),
      nickname: create.nickname.trim(),
      role: create.role,
      password: create.password,
      ...(create.role === 'store_admin' ? { placeIds: create.placeIds } : { organizationId: Number(create.organizationId) }),
    });
    // 임시 비밀번호는 이 화면 상태에만 두고, 닫으면 지운다. 다시 볼 수 없다.
    issued.value = { email: create.email.trim(), password: create.password };
    creating.value = false;
    create.password = '';
    ui.toast('계정을 만들었습니다', 'success');
    await load();
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.fields) createErrors.value = { ...err.fields };
      else createErrors.value = { _: err.message };
    } else createErrors.value = { _: '계정을 만들지 못했습니다' };
  } finally {
    createBusy.value = false;
  }
}
async function copyIssued() {
  try {
    await navigator.clipboard.writeText(issued.value?.password ?? '');
    ui.toast('임시 비밀번호를 복사했습니다', 'success');
  } catch {
    ui.toast('복사하지 못했습니다. 직접 선택해 복사해 주세요', 'warning');
  }
}
function dismissIssued() {
  issued.value = null;
}
function toggleId(list: number[], id: number) {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
}

/* ---------- 수정 ---------- */
const editing = ref<AccountRow | null>(null);
const edit = reactive({ role: 'user' as 'user' | 'store_admin' | 'gov_admin', status: 'active' as 'active' | 'disabled', placeIds: [] as number[], organizationId: '' });
const editErrors = ref<Record<string, string>>({});
const editBusy = ref(false);
const confirmDisable = ref(false);

function openEdit(r: AccountRow) {
  editing.value = r;
  const ids = r.placeIds ?? r.places?.map((p) => p.placeId) ?? [];
  for (const p of r.places ?? []) placeNames[p.placeId] = p.name;
  Object.assign(edit, { role: r.role === 'admin' ? 'user' : r.role, status: r.status, placeIds: [...ids], organizationId: r.organizationId ? String(r.organizationId) : '' });
  editErrors.value = {};
  confirmDisable.value = false;
  if (!orgs.value.length) void adminApi.organizations().then((o) => (orgs.value = o)).catch(() => undefined);
  placeQuery.value = '';
  void searchPlaces();
}
async function submitEdit() {
  const r = editing.value;
  if (!r) return;
  if (edit.status === 'disabled' && r.status === 'active' && !confirmDisable.value) {
    confirmDisable.value = true;
    return;
  }
  const body: Record<string, unknown> = {};
  if (edit.role !== r.role) body.role = edit.role;
  if (edit.status !== r.status) body.status = edit.status;
  if (edit.role === 'store_admin') body.placeIds = edit.placeIds;
  if (edit.role === 'gov_admin' && edit.organizationId) body.organizationId = Number(edit.organizationId);
  editBusy.value = true;
  try {
    await adminApi.patchAccount(r.memberId, body);
    ui.toast('계정을 수정했습니다', 'success');
    editing.value = null;
    await load();
  } catch (err) {
    editErrors.value = err instanceof ApiError ? (err.fields ? { ...err.fields } : { _: err.message }) : { _: '수정하지 못했습니다' };
  } finally {
    editBusy.value = false;
    confirmDisable.value = false;
  }
}

/* ---------- 권한 매트릭스 ---------- */
const rbac = ref<RbacRole[]>([]);
const rbacError = ref('');
const rbacLoaded = ref(false);
async function loadRbac() {
  rbacError.value = '';
  try {
    rbac.value = (await adminApi.rbac()).roles ?? [];
    rbacLoaded.value = true;
  } catch (e) {
    rbacError.value = e instanceof ApiError ? e.message : '권한 정보를 불러오지 못했습니다';
  }
}
const allPerms = computed(() => {
  const m = new Map<string, string>();
  for (const r of rbac.value) for (const p of r.permissions) m.set(p.key, p.label);
  return [...m].map(([key, label]) => ({ key, label }));
});
watch(tab, (t) => {
  if (t === 'rbac' && !rbacLoaded.value) void loadRbac();
});
onMounted(load);
const roleCanEdit = (r: AccountRow) => r.role !== 'admin';
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <h1>계정·권한 관리</h1>
        <p>제휴매장관리자와 지자체담당자 계정을 만들고, 역할과 상태를 바꿉니다. 이메일은 마스킹되어 보입니다.</p>
      </div>
      <AppButton v-if="tab === 'accounts'" @click="openCreate">기관 계정 만들기</AppButton>
    </div>

    <div class="tabs" role="tablist" aria-label="관리 구분">
      <button v-for="(t, i) in tabs" :id="`tab-${t.id}`" :key="t.id" :ref="(el) => (tabBtns[i] = el as HTMLButtonElement)" type="button" role="tab" :aria-selected="tab === t.id" :aria-controls="`panel-${t.id}`" :tabindex="tab === t.id ? 0 : -1" @click="tab = t.id" @keydown="onTabKey($event, i)">{{ t.label }}</button>
    </div>

    <!-- 임시 비밀번호: 생성 직후 한 번만 -->
    <section v-if="issued" class="gate gate-warn" role="alert" style="margin-bottom: var(--s4)">
      <div class="gi">!</div>
      <h5>임시 비밀번호는 지금 한 번만 보입니다</h5>
      <dl>
        <dt>계정</dt><dd>{{ issued.email }}</dd>
        <dt>임시 비밀번호</dt><dd><code data-testid="temp-password" style="font-size: 16px">{{ issued.password }}</code></dd>
        <dt>다음 행동</dt><dd>안전한 경로로 본인에게 전달하세요. 이 안내를 닫으면 다시 볼 수 없습니다.</dd>
      </dl>
      <div class="acts"><AppButton size="sm" variant="tertiary" @click="copyIssued">복사</AppButton><AppButton size="sm" @click="dismissIssued">전달했습니다, 닫기</AppButton></div>
    </section>

    <div v-show="tab === 'accounts'" id="panel-accounts" role="tabpanel" aria-labelledby="tab-accounts" class="stack">
      <form class="panel filters" @submit.prevent="load">
        <AppSelect v-model="filter.role" label="역할" placeholder="전체" :options="roleOptions" />
        <AppSelect v-model="filter.status" label="상태" placeholder="전체" :options="[{ value: 'active', label: '사용 중' }, { value: 'disabled', label: '비활성' }]" />
        <AppInput v-model="filter.q" label="검색(이메일·닉네임)" type="search" />
        <AppButton type="submit" variant="secondary" :loading="loading">조회</AppButton>
      </form>
      <p v-if="listError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ listError }} <AppButton size="sm" variant="tertiary" @click="load">다시 시도</AppButton></p>
      <div class="scroll-x">
        <table class="t" aria-label="계정 목록">
          <thead><tr><th>이메일</th><th>닉네임</th><th>역할</th><th>상태</th><th>소속·담당</th><th><span class="sr-only">작업</span></th></tr></thead>
          <tbody>
            <tr v-if="loading"><td colspan="6" class="muted">불러오는 중…</td></tr>
            <tr v-else-if="!rows.length"><td colspan="6" class="muted">조건에 맞는 계정이 없습니다.</td></tr>
            <template v-else>
            <tr v-for="r in rows" :key="r.memberId">
              <td class="mono">{{ r.email }}</td>
              <td>{{ r.nickname }}</td>
              <td><RoleBadge :role="r.role" /></td>
              <td><StatusBadge v-if="r.status === 'active'" kind="success" label="사용 중" /><StatusBadge v-else kind="neutral" label="비활성" symbol="⊘" /></td>
              <td class="small">{{ r.organizationName ?? (r.places?.length ? r.places.map((p) => p.name).join(', ') : r.placeIds?.length ? `매장 ${r.placeIds.length}곳` : '-') }}</td>
              <td><AppButton size="sm" variant="tertiary" :disabled="!roleCanEdit(r)" disabled-reason="운영자 계정은 이 화면에서 수정할 수 없습니다" @click="openEdit(r)">수정</AppButton></td>
            </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <div v-show="tab === 'rbac'" id="panel-rbac" role="tabpanel" aria-labelledby="tab-rbac" class="stack">
      <p v-if="rbacError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ rbacError }} <AppButton size="sm" variant="tertiary" @click="loadRbac">다시 시도</AppButton></p>
      <p class="muted small">서버가 정의한 역할별 권한입니다. 보기 전용이며 이 화면에서 바꿀 수 없습니다.</p>
      <div v-if="rbac.length" class="scroll-x">
        <table class="t" aria-label="역할별 권한 매트릭스">
          <thead>
            <tr>
              <th scope="col">권한</th>
              <th v-for="r in rbac" :key="r.role" scope="col">{{ r.label }}<span class="small muted" style="display: block; font-weight: 500; white-space: normal">{{ r.description }}</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in allPerms" :key="p.key">
              <th scope="row" style="white-space: normal">{{ p.label }}<br /><code>{{ p.key }}</code></th>
              <td v-for="r in rbac" :key="r.role">
                <template v-if="r.permissions.some((x) => x.key === p.key)"><span aria-hidden="true" style="color: var(--success-600); font-weight: 800">✓</span><span class="sr-only">있음</span></template>
                <template v-else><span aria-hidden="true" class="muted">–</span><span class="sr-only">없음</span></template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 생성 -->
    <AppModal :open="creating" title="기관 계정 만들기" width="560px" @close="creating = false">
      <form id="create-form" class="fields" novalidate @submit.prevent="submitCreate">
        <p v-if="createErrors._" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ createErrors._ }}</p>
        <AppSelect v-model="create.role" label="역할" required :options="[{ value: 'store_admin', label: ROLE_LABEL.store_admin }, { value: 'gov_admin', label: ROLE_LABEL.gov_admin }]" help="기관 계정은 자가 가입으로 만들 수 없습니다." />
        <AppInput v-model="create.email" label="이메일" type="email" required :error="createErrors.email" />
        <AppInput v-model="create.nickname" label="닉네임" required :error="createErrors.nickname" />
        <div class="row" style="align-items: flex-end">
          <div style="flex: 1; min-width: 200px"><AppInput v-model="create.password" label="임시 비밀번호" required help="10자 이상. 생성 후 한 번만 표시됩니다." :error="createErrors.password" autocomplete="off" /></div>
          <AppButton variant="tertiary" @click="create.password = generateTempPassword()">다시 생성</AppButton>
        </div>
        <fieldset v-if="create.role === 'store_admin'" class="consents">
          <legend>담당 매장 <span class="req" style="color: var(--danger-600)">*</span></legend>
          <AppInput v-model="placeQuery" label="매장 검색" type="search" />
          <div class="pick" role="group" aria-label="매장 선택">
            <label v-for="p in placeResults" :key="p.placeId" class="consent"><input type="checkbox" :checked="create.placeIds.includes(p.placeId)" @change="toggleId(create.placeIds, p.placeId)" /><span>{{ p.name }} <span class="small muted">{{ p.regionName }}</span></span></label>
            <p v-if="!placeResults.length" class="small muted">검색 결과가 없습니다.</p>
          </div>
          <p class="small" aria-live="polite">선택한 매장 {{ create.placeIds.length }}곳<template v-if="create.placeIds.length">: {{ create.placeIds.map((i) => placeNames[i] ?? `#${i}`).join(', ') }}</template></p>
          <p v-if="createErrors.placeIds" class="err" role="alert" style="color: var(--danger-600); font-size: 13px; font-weight: 600">⚠ {{ createErrors.placeIds }}</p>
        </fieldset>
        <AppSelect v-else v-model="create.organizationId" label="소속 기관" placeholder="기관을 선택하세요" required :options="orgs.map((o) => ({ value: o.organizationId, label: `${o.name} (${o.type})` }))" :error="createErrors.organizationId" />
      </form>
      <template #footer>
        <AppButton variant="tertiary" @click="creating = false">취소</AppButton>
        <AppButton type="submit" :loading="createBusy" @click="submitCreate">계정 만들기</AppButton>
      </template>
    </AppModal>

    <!-- 수정 -->
    <AppModal :open="!!editing" :title="`계정 수정 · ${editing?.nickname ?? ''}`" width="560px" @close="editing = null">
      <form v-if="editing" class="fields" novalidate @submit.prevent="submitEdit">
        <p class="small muted">{{ editing.email }}</p>
        <p v-if="editErrors._" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ editErrors._ }}</p>
        <AppSelect v-model="edit.role" label="역할" :options="[{ value: 'user', label: ROLE_LABEL.user }, { value: 'store_admin', label: ROLE_LABEL.store_admin }, { value: 'gov_admin', label: ROLE_LABEL.gov_admin }]" help="운영자 역할로는 바꿀 수 없습니다." />
        <AppSelect v-model="edit.status" label="상태" :options="[{ value: 'active', label: '사용 중' }, { value: 'disabled', label: '비활성(로그인 불가)' }]" />
        <fieldset v-if="edit.role === 'store_admin'" class="consents">
          <legend>담당 매장</legend>
          <AppInput v-model="placeQuery" label="매장 검색" type="search" />
          <div class="pick" role="group" aria-label="매장 선택">
            <label v-for="p in placeResults" :key="p.placeId" class="consent"><input type="checkbox" :checked="edit.placeIds.includes(p.placeId)" @change="toggleId(edit.placeIds, p.placeId)" /><span>{{ p.name }} <span class="small muted">{{ p.regionName }}</span></span></label>
          </div>
          <p class="small" aria-live="polite">선택한 매장 {{ edit.placeIds.length }}곳<template v-if="edit.placeIds.length">: {{ edit.placeIds.map((i) => placeNames[i] ?? `#${i}`).join(', ') }}</template></p>
        </fieldset>
        <AppSelect v-else-if="edit.role === 'gov_admin'" v-model="edit.organizationId" label="소속 기관" placeholder="기관을 선택하세요" :options="orgs.map((o) => ({ value: o.organizationId, label: `${o.name} (${o.type})` }))" />
        <div v-if="confirmDisable" class="gate gate-warn" role="alert" style="grid-template-columns: 1fr">
          <span>▲ 이 계정을 비활성화하면 즉시 로그인할 수 없게 됩니다. 계속하려면 아래 "비활성화 확인"을 누르세요.</span>
        </div>
        <div class="row" style="justify-content: flex-end">
          <AppButton variant="tertiary" @click="editing = null">취소</AppButton>
          <AppButton type="submit" :variant="confirmDisable ? 'danger' : 'primary'" :loading="editBusy">{{ confirmDisable ? '비활성화 확인' : '저장' }}</AppButton>
        </div>
      </form>
    </AppModal>
  </div>
</template>
<style>
.tabs { display: flex; gap: var(--s1); border-bottom: 1px solid var(--border); margin-bottom: var(--s5); }
.tabs button { background: none; border: 0; border-bottom: 3px solid transparent; padding: var(--s3) var(--s4); font: inherit; font-weight: 700; color: var(--text-2); cursor: pointer; }
.tabs button[aria-selected='true'] { color: var(--action-text); border-bottom-color: var(--action); }
.filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) auto; gap: var(--s3); align-items: end; }
@media (max-width: 760px) { .filters { grid-template-columns: 1fr; } }
.pick { max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: var(--s2); }
</style>
