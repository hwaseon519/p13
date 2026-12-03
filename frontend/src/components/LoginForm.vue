<script setup lang="ts">
import { ref } from 'vue';
import { ApiError } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AppInput from './AppInput.vue';
import AppButton from './AppButton.vue';

const emit = defineEmits<{ (e: 'success'): void; (e: 'signup'): void }>();
const auth = useAuthStore();
const email = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');
const fields = ref<Record<string, string>>({});

async function submit() {
  error.value = '';
  fields.value = {};
  if (!email.value.trim()) fields.value.email = '이메일을 입력해 주세요';
  if (!password.value) fields.value.password = '비밀번호를 입력해 주세요';
  if (Object.keys(fields.value).length) return;
  busy.value = true;
  try {
    await auth.login(email.value.trim(), password.value);
    password.value = '';
    emit('success');
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 429) error.value = e.message || '로그인 시도가 많아 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요';
      else if (e.fields) fields.value = e.fields;
      else error.value = e.message;
    } else error.value = '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <form class="fields" novalidate @submit.prevent="submit">
    <div v-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr"><span>✕ {{ error }}</span></div>
    <AppInput v-model="email" label="이메일" type="email" autocomplete="username" required :error="fields.email" data-autofocus />
    <AppInput v-model="password" label="비밀번호" type="password" autocomplete="current-password" required :error="fields.password" />
    <AppButton type="submit" block size="lg" :loading="busy">{{ busy ? '로그인 중…' : '로그인' }}</AppButton>
    <p class="small muted" style="margin: 0">
      계정이 없으신가요?
      <a href="/signup" @click.prevent="emit('signup')">회원가입</a>
      · 비회원도 코스를 만들 수 있어요.
    </p>
  </form>
</template>
