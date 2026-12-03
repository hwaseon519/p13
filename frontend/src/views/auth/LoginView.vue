<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import LoginForm from '@/components/LoginForm.vue';
import { safeRedirect } from '@/router';

const route = useRoute();
const router = useRouter();
async function done() {
  await router.replace(safeRedirect(route.query.redirect));
}
function toSignup() {
  void router.push({ name: 'signup', query: route.query.redirect ? { redirect: String(route.query.redirect) } : {} });
}
</script>
<template>
  <div class="container page">
    <div class="panel stack" style="max-width: 440px; margin: 0 auto">
      <h1>로그인</h1>
      <p v-if="route.query.redirect" class="muted small" role="status">이 화면은 로그인이 필요합니다. 로그인하면 원래 화면으로 돌아갑니다.</p>
      <LoginForm @success="done" @signup="toSignup" />
    </div>
  </div>
</template>
