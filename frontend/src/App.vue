<script setup lang="ts">
import { watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppLayout from '@/layouts/AppLayout.vue';
import { useAuthStore } from '@/stores/auth';
import { useNotificationStore } from '@/stores/notification';
import { setSessionLostHandler } from '@/api/client';
import { checkAccess } from '@/lib/permissions';

const auth = useAuthStore();
const notif = useNotificationStore();
const router = useRouter();
const route = useRoute();

// 로그인 중에만 알림을 30초마다 조회한다.
watch(
  () => auth.me?.id,
  (id) => {
    if (id && auth.can('notification:read_own')) notif.startPolling();
    else notif.reset();
  },
  { immediate: true },
);

// 세션이 끝나면 로그인 상태를 비우고, 로그인이 필요한 화면이면 로그인으로 보낸다.
setSessionLostHandler(() => {
  auth.clear();
  const r = checkAccess(route.meta, null);
  if (!r.ok) void router.push({ name: 'login', query: { redirect: route.fullPath } });
});
</script>
<template><AppLayout /></template>
