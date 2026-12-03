<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useUiStore } from '@/stores/ui';
import { safeRedirect } from '@/router';
import AppModal from './AppModal.vue';
import LoginForm from './LoginForm.vue';

const ui = useUiStore();
const router = useRouter();

async function done() {
  const target = ui.loginRedirect;
  ui.closeLogin();
  ui.toast('로그인했습니다', 'success');
  if (target) await router.push(safeRedirect(target));
}
async function toSignup() {
  ui.closeLogin();
  await router.push('/signup');
}
</script>
<template>
  <AppModal :open="ui.loginOpen" title="로그인" @close="ui.closeLogin()">
    <LoginForm @success="done" @signup="toSignup" />
  </AppModal>
</template>
