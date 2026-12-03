<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { MAIN_NAV } from '@/lib/nav';
import AppIcon from './AppIcon.vue';
import AppButton from './AppButton.vue';
import NotificationBell from './NotificationBell.vue';
import UserMenu from './UserMenu.vue';

const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const mobileOpen = ref(false);
const toggleBtn = ref<HTMLButtonElement | null>(null);

const nav = computed(() => MAIN_NAV.filter((i) => !i.permission || auth.can(i.permission)));
const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`));
const showBell = computed(() => auth.isLoggedIn && auth.can('notification:read_own'));

watch(() => route.fullPath, () => (mobileOpen.value = false));
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && mobileOpen.value) {
    mobileOpen.value = false;
    void nextTick(() => toggleBtn.value?.focus());
  }
}
</script>
<template>
  <header class="hdr" @keydown="onKey">
    <div class="container hdr-in">
      <RouterLink to="/" class="logo" aria-label="하루코스 홈">
        <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--primary-500)" /><path d="M7 21c3-7 6-9 9-5s6 2 9-5" fill="none" stroke="var(--white)" stroke-width="2.6" stroke-linecap="round" /><circle cx="7" cy="21" r="2.6" fill="var(--accent-500)" /></svg>
        <span>하루코스</span>
      </RouterLink>

      <nav id="main-nav" class="hdr-nav" :class="{ open: mobileOpen }" aria-label="주 메뉴">
        <RouterLink v-for="i in nav" :key="i.to" :to="i.to" class="hdr-link" :aria-current="isActive(i.to) ? 'page' : undefined" :class="{ active: isActive(i.to) }">{{ i.label }}</RouterLink>
        <div v-if="!auth.isLoggedIn && auth.loaded" class="hdr-auth-m">
          <AppButton variant="tertiary" block @click="ui.openLogin(route.fullPath)">로그인</AppButton>
          <AppButton variant="primary" block to="/signup">회원가입</AppButton>
        </div>
      </nav>

      <div class="hdr-right">
        <template v-if="auth.isLoggedIn">
          <NotificationBell v-if="showBell" />
          <UserMenu />
        </template>
        <template v-else-if="auth.loaded">
          <span class="hdr-auth-d">
            <AppButton variant="tertiary" size="sm" @click="ui.openLogin(route.fullPath)">로그인</AppButton>
            <AppButton variant="primary" size="sm" to="/signup">회원가입</AppButton>
          </span>
        </template>
        <button ref="toggleBtn" type="button" class="btn btn-ghost btn-sm hdr-burger" :aria-expanded="mobileOpen" aria-controls="main-nav" aria-label="메뉴" @click="mobileOpen = !mobileOpen">
          <AppIcon :name="mobileOpen ? 'close' : 'menu'" />
        </button>
      </div>
    </div>
  </header>
</template>
<style>
.hdr { position: sticky; top: 0; z-index: 30; background: var(--surface); border-bottom: 1px solid var(--border); }
.hdr-in { display: flex; align-items: center; gap: var(--s4); min-height: 64px; }
.logo { display: inline-flex; align-items: center; gap: var(--s2); font-weight: 800; font-size: 18px; color: var(--text); text-decoration: none; }
.hdr-nav { display: flex; gap: var(--s1); flex: 1; align-items: center; }
.hdr-link { padding: var(--s2) var(--s3); border-radius: var(--r-sm); color: var(--text-2); text-decoration: none; font-weight: 600; font-size: 15px; }
.hdr-link:hover { background: var(--surface-2); color: var(--text); }
.hdr-link.active { color: var(--action-text); background: var(--action-soft); }
.hdr-right { display: flex; align-items: center; gap: var(--s2); margin-left: auto; }
.hdr-auth-d { display: inline-flex; gap: var(--s2); }
.hdr-auth-m, .hdr-burger { display: none; }
@media (max-width: 860px) {
  .hdr-burger { display: inline-flex; }
  .hdr-auth-d { display: none; }
  .umenu-name { display: none; }
  .hdr-nav { display: none; position: absolute; left: 0; right: 0; top: 100%; flex-direction: column; align-items: stretch; background: var(--surface); border-bottom: 1px solid var(--border); padding: var(--s3) var(--s4) var(--s4); box-shadow: var(--e2); }
  .hdr-nav.open { display: flex; }
  .hdr-link { padding: var(--s3); }
  .hdr-auth-m { display: flex; flex-direction: column; gap: var(--s2); margin-top: var(--s3); }
}
</style>
