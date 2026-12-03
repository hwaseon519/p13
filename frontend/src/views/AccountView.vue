<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '@/api/client';
import { accountApi } from '@/api/endpoints';
import type { ConsentType } from '@/api/types';
import { ROLE_LABEL } from '@/lib/permissions';
import { CONSENT_ITEMS, WITHDRAW_DELETED, WITHDRAW_KEPT, consentPayload, consentsChanged, withdrawBody, type ActiveReservation } from '@/lib/withdraw';
import { useAuthStore } from '@/stores/auth';
import { useNotificationStore } from '@/stores/notification';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import AppModal from '@/components/AppModal.vue';
import RoleBadge from '@/components/RoleBadge.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** 내 계정(FR-003, FR-006): 내 정보, 동의 항목 변경, 회원 탈퇴. */
const auth = useAuthStore();
const ui = useUiStore();
const notif = useNotificationStore();
const router = useRouter();

const agreed = reactive<Record<ConsentType, boolean>>({ location: false, preference: false, companion: false, push: false });
watch(() => auth.me?.consents, (c) => { for (const x of CONSENT_ITEMS) agreed[x.type] = !!c?.includes(x.type); }, { immediate: true });
const dirty = computed(() => (auth.me ? consentsChanged(auth.me.consents, agreed) : false));
const savingConsent = ref(false);
const consentError = ref('');

async function saveConsents() {
  savingConsent.value = true;
  consentError.value = '';
  try {
    await accountApi.setConsents(consentPayload(agreed));
    await auth.fetchMe();
    ui.toast('동의 항목을 저장했어요. 철회한 항목의 정보는 이후 저장하지 않아요', 'success', 5000);
  } catch (e) {
    consentError.value = e instanceof ApiError ? e.message : '저장하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    savingConsent.value = false;
  }
}

const open = ref(false);
const password = ref('');
const reservations = ref<ActiveReservation[]>([]);
const confirmCancel = ref(false);
const wdError = ref('');
const wdBusy = ref(false);
const withdrawn = ref(false);
const isAdmin = computed(() => auth.role === 'admin');

function openDialog() {
  password.value = '';
  reservations.value = [];
  confirmCancel.value = false;
  wdError.value = '';
  open.value = true;
}
const submitDisabledReason = computed(() => {
  if (!password.value) return '비밀번호를 입력하면 진행할 수 있어요';
  if (reservations.value.length && !confirmCancel.value) return '예약 취소를 확인하면 진행할 수 있어요';
  return '';
});
async function withdraw() {
  if (submitDisabledReason.value) return;
  wdBusy.value = true;
  wdError.value = '';
  try {
    await accountApi.withdraw(withdrawBody(password.value, reservations.value, confirmCancel.value));
    open.value = false;
    withdrawn.value = true;
    auth.clear();
    notif.reset();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'RESERVATION_CANCEL_REQUIRED') {
      reservations.value = (e.extra.reservations ?? []) as ActiveReservation[];
      confirmCancel.value = false;
      wdError.value = '활성 예약이 있어요. 아래 예약을 취소하는 데 동의해야 탈퇴할 수 있어요.';
    } else if (e instanceof ApiError && e.code === 'PASSWORD_MISMATCH') wdError.value = '비밀번호가 맞지 않아요. 다시 입력해 주세요';
    else if (e instanceof ApiError && e.status === 429) wdError.value = e.message;
    else wdError.value = e instanceof ApiError ? e.message : '탈퇴하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    wdBusy.value = false;
  }
}
const when = (s?: string) => (s ? s.replace('T', ' ').slice(0, 16) : '');
</script>
<template>
  <div class="container page">
    <div v-if="withdrawn" class="panel stack" style="max-width: 560px; margin: 0 auto" role="status" data-testid="withdrawn">
      <h1>탈퇴가 완료됐어요</h1>
      <p>로그아웃됐고 같은 계정으로는 더 이상 로그인할 수 없어요. 이용해 주셔서 고마워요.</p>
      <div class="row"><AppButton to="/">홈으로</AppButton></div>
    </div>

    <template v-else-if="auth.me">
      <div class="page-head"><div><p class="eyebrow">내 계정</p><h1>내 정보</h1></div></div>

      <div class="stack" style="max-width: 720px">
        <section class="panel stack" aria-labelledby="h-me">
          <h2 id="h-me" style="margin: 0">기본 정보</h2>
          <dl class="detail-dl">
            <dt>닉네임</dt><dd>{{ auth.me.nickname }}</dd>
            <dt>이메일</dt><dd>{{ auth.me.email }}</dd>
            <dt>역할</dt><dd><RoleBadge :role="auth.me.role" /> <span class="small muted">{{ ROLE_LABEL[auth.me.role] }}</span></dd>
            <dt v-if="auth.me.organizationName">소속</dt><dd v-if="auth.me.organizationName">{{ auth.me.organizationName }}</dd>
          </dl>
        </section>

        <form class="panel stack" aria-labelledby="h-consent" @submit.prevent="saveConsents">
          <h2 id="h-consent" style="margin: 0">동의 항목</h2>
          <p class="small muted" style="margin: 0">동의를 철회하면 해당 정보는 앞으로 저장하지 않아요. 언제든 다시 동의할 수 있어요.</p>
          <p v-if="consentError" class="err" role="alert" style="color: var(--danger-600); font-weight: 600; margin: 0">⚠ {{ consentError }}</p>
          <label v-for="c in CONSENT_ITEMS" :key="c.type" class="consent" style="display: flex; gap: var(--s3); align-items: flex-start; cursor: pointer">
            <input v-model="agreed[c.type]" type="checkbox" style="width: 20px; height: 20px; margin-top: 2px; accent-color: var(--action)" />
            <span><strong>{{ c.title }}</strong> <StatusBadge :kind="agreed[c.type] ? 'success' : 'neutral'" :label="agreed[c.type] ? '동의함' : '동의 안 함'" /><span class="small muted" style="display: block">{{ c.desc }}</span></span>
          </label>
          <div class="row" style="justify-content: flex-end"><AppButton type="submit" :loading="savingConsent" :disabled="!dirty" disabled-reason="바꾼 항목이 없어요. 체크를 바꾸면 저장할 수 있어요">변경 저장</AppButton></div>
        </form>

        <section class="panel stack" aria-labelledby="h-wd" style="border-color: var(--danger-600)">
          <h2 id="h-wd" style="margin: 0">회원 탈퇴</h2>
          <p style="margin: 0">탈퇴하면 즉시 로그인할 수 없고 되돌릴 수 없어요.</p>
          <div class="grid g2">
            <div><h4 style="margin-top: 0">삭제·익명 처리</h4><ul class="small" style="margin: 0; padding-left: 18px"><li v-for="x in WITHDRAW_DELETED" :key="x">{{ x }}</li></ul></div>
            <div><h4 style="margin-top: 0">익명으로 보존</h4><ul class="small" style="margin: 0; padding-left: 18px"><li v-for="x in WITHDRAW_KEPT" :key="x">{{ x }}</li></ul></div>
          </div>
          <div class="row">
            <AppButton variant="danger" :disabled="isAdmin" disabled-reason="운영자 계정은 직접 탈퇴할 수 없어요. 다른 운영자에게 계정 정리를 요청해 주세요" @click="openDialog">회원 탈퇴</AppButton>
          </div>
        </section>
      </div>
    </template>

    <AppModal :open="open" title="정말 탈퇴할까요?" @close="open = false">
      <form class="stack" novalidate @submit.prevent="withdraw">
        <p v-if="wdError" class="gate gate-block" role="alert" style="grid-template-columns: 1fr" data-testid="wd-error">✕ {{ wdError }}</p>
        <div v-if="reservations.length" class="stack" data-testid="wd-reservations">
          <h4 style="margin: 0">활성 예약 {{ reservations.length }}건</h4>
          <ul style="margin: 0; padding-left: 18px"><li v-for="r in reservations" :key="r.reservationId">{{ r.placeName }} ({{ r.status === 'waiting' ? '대기 중' : '예약 확정' }}<template v-if="r.reservedTime">, {{ when(r.reservedTime) }}</template>)</li></ul>
          <label class="confirm-check" style="margin-top: 0"><input v-model="confirmCancel" type="checkbox" /><span>위 예약을 모두 취소하고 탈퇴해요</span></label>
        </div>
        <AppInput v-model="password" label="비밀번호 확인" type="password" autocomplete="current-password" required data-autofocus help="본인 확인을 위해 비밀번호를 다시 입력해 주세요" />
        <div class="row" style="justify-content: flex-end">
          <AppButton variant="tertiary" @click="open = false">취소</AppButton>
          <AppButton type="submit" variant="danger" :loading="wdBusy" :disabled="!!submitDisabledReason" :disabled-reason="submitDisabledReason">탈퇴하기</AppButton>
        </div>
      </form>
    </AppModal>
  </div>
</template>
