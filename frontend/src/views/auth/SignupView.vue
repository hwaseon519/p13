<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '@/api/client';
import type { ConsentType } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { safeRedirect } from '@/router';
import AppInput from '@/components/AppInput.vue';
import AppButton from '@/components/AppButton.vue';
import StatusBadge from '@/components/StatusBadge.vue';

const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const CONSENTS: { type: ConsentType; title: string; desc: string }[] = [
  { type: 'location', title: '위치 정보 수집·이용', desc: '선택한 지역과 이동 경로를 코스 추천에 쓰기 위해 저장합니다. 동의하지 않으면 위치 정보는 저장하지 않습니다.' },
  { type: 'preference', title: '취향 정보 수집·이용', desc: '선호 음식·활동·분위기와 평가 내용을 다음 추천에 반영합니다. 동의하지 않으면 저장하지 않습니다.' },
  { type: 'companion', title: '동행자 정보 수집·이용', desc: '동행 유형과 인원을 코스 구성에 반영합니다. 동의하지 않으면 저장하지 않습니다.' },
  { type: 'push', title: '푸시 알림 수신', desc: '화면을 닫은 동안 일정 변동 알림을 받습니다.' },
];

const form = reactive({ email: '', nickname: '', password: '', passwordConfirm: '', protoAck: false });
const agreed = reactive<Record<ConsentType, boolean>>({ location: false, preference: false, companion: false, push: false });
const errors = ref<Record<string, string>>({});
const busy = ref(false);
const topError = ref('');
const allOptional = computed(() => Object.values(agreed).every(Boolean));
function toggleAll(v: boolean) {
  for (const k of Object.keys(agreed) as ConsentType[]) agreed[k] = v;
}

function validate() {
  const e: Record<string, string> = {};
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) e.email = '이메일 형식이 아닙니다';
  if (!form.nickname.trim()) e.nickname = '닉네임을 입력해 주세요';
  if (form.password.length < 10) e.password = '비밀번호는 10자 이상이어야 합니다';
  if (form.password !== form.passwordConfirm) e.passwordConfirm = '비밀번호가 서로 다릅니다';
  if (!form.protoAck) e.protoAck = '필수 항목입니다. 확인해 주세요';
  errors.value = e;
  return Object.keys(e).length === 0;
}

async function submit() {
  topError.value = '';
  if (!validate()) return;
  busy.value = true;
  try {
    await auth.signup({
      email: form.email.trim(),
      password: form.password,
      nickname: form.nickname.trim(),
      consents: CONSENTS.map((c) => ({ type: c.type, agreed: agreed[c.type] })),
    });
    ui.toast('가입했습니다', 'success');
    await router.replace(safeRedirect(route.query.redirect));
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.fields) errors.value = { ...e.fields };
      else if (e.code === 'EMAIL_TAKEN') errors.value = { email: e.message };
      else topError.value = e.message;
    } else topError.value = '가입하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="container page">
    <form class="panel stack" style="max-width: 560px; margin: 0 auto" novalidate @submit.prevent="submit">
      <h1>회원가입</h1>
      <div class="gate gate-warn" style="grid-template-columns: 1fr" role="note">
        <span>▲ 이 서비스는 <strong>프로토타입</strong>입니다. 예약은 시뮬레이션이며 실제 결제나 예약이 이뤄지지 않습니다. 회원이 아니어도 코스는 만들 수 있고, 예약·평가·알림은 회원만 쓸 수 있습니다.</span>
      </div>
      <div v-if="topError" class="gate gate-block" style="grid-template-columns: 1fr" role="alert">✕ {{ topError }}</div>

      <AppInput v-model="form.email" label="이메일" type="email" autocomplete="username" required :error="errors.email" />
      <AppInput v-model="form.nickname" label="닉네임" maxlength="50" autocomplete="nickname" required :error="errors.nickname" />
      <AppInput v-model="form.password" label="비밀번호" type="password" autocomplete="new-password" required help="10자 이상" :error="errors.password" />
      <AppInput v-model="form.passwordConfirm" label="비밀번호 확인" type="password" autocomplete="new-password" required :error="errors.passwordConfirm" />

      <fieldset class="consents">
        <legend>동의 항목</legend>
        <label class="consent">
          <input v-model="form.protoAck" type="checkbox" :aria-invalid="errors.protoAck ? 'true' : undefined" />
          <span><StatusBadge kind="danger" label="필수" symbol="*" /> 프로토타입 서비스 안내와 개인정보 처리 안내를 확인했습니다.</span>
        </label>
        <p v-if="errors.protoAck" class="err" role="alert" style="color: var(--danger-600); font-weight: 600; font-size: 13px; margin: 0">⚠ {{ errors.protoAck }}</p>
        <label class="consent all">
          <input type="checkbox" :checked="allOptional" @change="toggleAll(($event.target as HTMLInputElement).checked)" />
          <span><strong>선택 항목 모두 동의</strong></span>
        </label>
        <label v-for="c in CONSENTS" :key="c.type" class="consent">
          <input v-model="agreed[c.type]" type="checkbox" />
          <span>
            <StatusBadge kind="neutral" label="선택" />
            <strong> {{ c.title }}</strong>
            <span class="small muted" style="display: block">{{ c.desc }}</span>
          </span>
        </label>
        <p class="small muted" style="margin: 0">선택 항목은 동의하지 않아도 가입할 수 있습니다. 나중에 내 정보에서 바꿀 수 있습니다.</p>
      </fieldset>

      <AppButton type="submit" block size="lg" :loading="busy">{{ busy ? '가입 중…' : '가입하기' }}</AppButton>
      <p class="small muted" style="margin: 0">이미 계정이 있으신가요? <RouterLink :to="{ name: 'login', query: route.query }">로그인</RouterLink></p>
    </form>
  </div>
</template>
<style>
.consents { border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--s4); display: flex; flex-direction: column; gap: var(--s3); margin: 0; }
.consents legend { font-weight: 700; padding: 0 var(--s2); }
.consent { display: flex; gap: var(--s3); align-items: flex-start; cursor: pointer; }
.consent input { width: 20px; height: 20px; margin-top: 2px; flex: none; accent-color: var(--action); }
.consent.all { padding-bottom: var(--s2); border-bottom: 1px dashed var(--border); }
</style>
