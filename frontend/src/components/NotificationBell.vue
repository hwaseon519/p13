<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import { useRouter } from 'vue-router';
import { useNotificationStore } from '@/stores/notification';
import { useDismiss } from '@/composables/useDismiss';
import type { AppNotification } from '@/api/types';
import AppIcon from './AppIcon.vue';

const store = useNotificationStore();
const router = useRouter();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const btn = ref<HTMLButtonElement | null>(null);
const panelId = useId();
const label = computed(() => `알림 ${store.unread > 0 ? `미읽음 ${store.unread}건` : '없음'}`);

useDismiss(root, () => open.value, (esc) => {
  open.value = false;
  if (esc) void nextTick(() => btn.value?.focus());
});

function toggle() {
  open.value = !open.value;
  if (open.value) void store.refresh();
}
async function go(n: AppNotification) {
  void store.markRead(n.notificationId);
  open.value = false;
  if (n.courseCode) await router.push(`/courses/${encodeURIComponent(n.courseCode)}/live`);
}
const when = (s: string) => new Date(s).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>
<template>
  <div ref="root" class="bell">
    <button ref="btn" type="button" class="btn btn-ghost btn-sm bell-btn" :aria-label="label" aria-haspopup="true" :aria-expanded="open" :aria-controls="panelId" @click="toggle">
      <AppIcon name="bell" />
      <span v-if="store.unread > 0" class="bell-badge num" aria-hidden="true">{{ store.unread > 9 ? '9+' : store.unread }}</span>
    </button>
    <div v-show="open" :id="panelId" class="bell-panel" role="region" aria-label="알림 목록">
      <div class="bell-head">
        <strong>알림</strong>
        <button type="button" class="btn btn-ghost btn-sm" :aria-disabled="store.unread === 0" @click="store.unread && store.markRead('all')">모두 읽음</button>
      </div>
      <p v-if="store.failed" class="small" style="color: var(--warning-600)">▲ 알림을 불러오지 못했습니다. 곧 다시 시도합니다.</p>
      <p v-else-if="!store.items.length" class="muted small" style="padding: var(--s4)">새 알림이 없습니다.</p>
      <ul v-else class="bell-list">
        <li v-for="n in store.items" :key="n.notificationId">
          <button type="button" class="bell-item" :class="{ unread: !n.readAt }" @click="go(n)">
            <span class="bell-title"><span v-if="!n.readAt" aria-hidden="true">● </span><span v-if="!n.readAt" class="sr-only">읽지 않음. </span>{{ n.title }}</span>
            <span v-if="n.body" class="small muted">{{ n.body }}</span>
            <span class="small muted">{{ when(n.createdAt) }}</span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
<style>
.bell { position: relative; }
.bell-btn { position: relative; }
.bell-badge { position: absolute; top: 0; right: 0; min-width: 18px; height: 18px; border-radius: var(--r-full); background: var(--danger-600); color: var(--on-solid); font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; padding: 0 var(--s1); }
.bell-panel { position: absolute; right: 0; top: calc(100% + var(--s2)); width: min(360px, calc(100vw - var(--s8))); background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--e3); z-index: 40; padding: var(--s2); }
.bell-head { display: flex; justify-content: space-between; align-items: center; padding: var(--s1) var(--s2); }
.bell-list { list-style: none; margin: 0; padding: 0; max-height: 360px; overflow-y: auto; }
.bell-item { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; background: none; border: 0; border-radius: var(--r-sm); padding: var(--s2) var(--s3); font: inherit; color: var(--text); cursor: pointer; }
.bell-item:hover { background: var(--surface-2); }
.bell-item.unread .bell-title { font-weight: 700; color: var(--action-text); }
</style>
