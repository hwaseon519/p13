<script setup lang="ts">
import { RouterView } from 'vue-router';
import AppHeader from '@/components/AppHeader.vue';
import LoginModal from '@/components/LoginModal.vue';
import ToastHost from '@/components/ToastHost.vue';
</script>
<template>
  <a class="skip-link" href="#main">본문으로 건너뛰기</a>
  <AppHeader />
  <main id="main" tabindex="-1">
    <RouterView />
  </main>
  <footer class="ftr">
    <div class="container small muted">
      하루코스는 프로토타입입니다. 예약은 시뮬레이션이며 실제 예약·결제가 이뤄지지 않습니다.
    </div>
  </footer>
  <LoginModal />
  <ToastHost />
</template>
<style>
main:focus { outline: none; }
.ftr { border-top: 1px solid var(--border); padding: var(--s6) 0; background: var(--surface); }
</style>
