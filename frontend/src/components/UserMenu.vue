<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { useNotificationStore } from '@/stores/notification';
import { useDismiss } from '@/composables/useDismiss';
import { ROLE_SHORTCUTS } from '@/lib/nav';
import AppIcon from './AppIcon.vue';
import RoleBadge from './RoleBadge.vue';

const auth = useAuthStore();
const ui = useUiStore();
const notif = useNotificationStore();
const router = useRouter();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const btn = ref<HTMLButtonElement | null>(null);
const menuId = useId();
const shortcuts = computed(() => (auth.role ? ROLE_SHORTCUTS[auth.role] : []));

useDismiss(root, () => open.value, (esc) => {
  open.value = false;
  if (esc) void nextTick(() => btn.value?.focus());
});

function items() {
  return [...(root.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}
async function toggle() {
  open.value = !open.value;
  if (open.value) {
    await nextTick();
    items()[0]?.focus();
  }
}
function onMenuKey(e: KeyboardEvent) {
  const els = items();
  const i = els.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    els[(i + 1) % els.length]?.focus();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    els[(i - 1 + els.length) % els.length]?.focus();
  } else if (e.key === 'Home') {
    e.preventDefault();
    els[0]?.focus();
  } else if (e.key === 'End') {
    e.preventDefault();
    els[els.length - 1]?.focus();
  } else if (e.key === 'Tab') open.value = false;
}
async function go(to: string) {
  open.value = false;
  await router.push(to);
}
async function logout() {
  open.value = false;
  await auth.logout().catch(() => undefined);
  notif.reset();
  ui.toast('로그아웃했습니다', 'info');
  await router.push('/');
}
</script>
<template>
  <div v-if="auth.me" ref="root" class="umenu">
    <button ref="btn" type="button" class="btn btn-tertiary btn-sm umenu-btn" aria-haspopup="menu" :aria-expanded="open" :aria-controls="menuId" @click="toggle">
      <AppIcon name="user" small />
      <span class="umenu-name">{{ auth.me.nickname }}</span>
      <RoleBadge :role="auth.me.role" />
      <AppIcon name="chevron" small />
    </button>
    <div v-show="open" :id="menuId" class="umenu-panel" role="menu" aria-label="사용자 메뉴" @keydown="onMenuKey">
      <div class="umenu-who">
        <strong>{{ auth.me.nickname }}</strong>
        <span class="small muted">{{ auth.me.email }}</span>
      </div>
      <a href="/my/courses" role="menuitem" tabindex="-1" @click.prevent="go('/my/courses')">내 코스</a>
      <a href="/my/account" role="menuitem" tabindex="-1" @click.prevent="go('/my/account')">내 계정</a>
      <a v-for="s in shortcuts" :key="s.to" :href="s.to" role="menuitem" tabindex="-1" @click.prevent="go(s.to)">{{ s.label }}</a>
      <button type="button" role="menuitem" tabindex="-1" @click="logout">로그아웃</button>
    </div>
  </div>
</template>
<style>
.umenu { position: relative; }
.umenu-btn { height: 40px; }
.umenu-name { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.umenu-panel { position: absolute; right: 0; top: calc(100% + var(--s2)); min-width: 240px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--e3); z-index: 40; padding: var(--s2); display: flex; flex-direction: column; }
.umenu-who { display: flex; flex-direction: column; padding: var(--s2) var(--s3) var(--s3); border-bottom: 1px solid var(--border); margin-bottom: var(--s1); }
.umenu-panel a, .umenu-panel button { display: block; text-align: left; padding: var(--s3); border-radius: var(--r-sm); color: var(--text); text-decoration: none; background: none; border: 0; font: inherit; cursor: pointer; }
.umenu-panel a:hover, .umenu-panel button:hover { background: var(--surface-2); }
</style>
