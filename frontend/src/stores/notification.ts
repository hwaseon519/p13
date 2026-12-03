import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { notificationApi } from '@/api/endpoints';
import type { AppNotification } from '@/api/types';

export const POLL_MS = 30_000;

export const useNotificationStore = defineStore('notification', () => {
  const items = ref<AppNotification[]>([]);
  const failed = ref(false);
  const unread = computed(() => items.value.filter((n) => !n.readAt).length);
  let timer: ReturnType<typeof setInterval> | null = null;

  async function refresh() {
    try {
      items.value = await notificationApi.list();
      failed.value = false;
    } catch {
      failed.value = true;
    }
  }
  /** 로그인 중에만 30초 간격으로 조회한다. 탭이 숨겨져 있으면 건너뛴다. */
  function startPolling() {
    stopPolling();
    void refresh();
    timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) void refresh();
    }, POLL_MS);
  }
  function stopPolling() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  function reset() {
    stopPolling();
    items.value = [];
  }
  async function markRead(id: number | 'all') {
    const now = new Date().toISOString();
    items.value = items.value.map((n) => (id === 'all' || n.notificationId === id ? { ...n, readAt: n.readAt ?? now } : n));
    try {
      await notificationApi.read(id);
    } catch {
      void refresh();
    }
  }
  return { items, failed, unread, refresh, startPolling, stopPolling, reset, markRead };
});
