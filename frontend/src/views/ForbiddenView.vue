<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { ROLE_LABEL } from '@/lib/permissions';
import type { Role } from '@/api/types';
import AppButton from '@/components/AppButton.vue';
import AppIcon from '@/components/AppIcon.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const ui = useUiStore();

const from = computed(() => String(route.query.from ?? ''));
const roles = computed(() => String(route.query.roles ?? '').split(',').filter(Boolean) as Role[]);
const perms = computed(() => String(route.query.perms ?? '').split(',').filter(Boolean));
const needText = computed(() => (roles.value.length ? roles.value.map((r) => ROLE_LABEL[r] ?? r).join(' 또는 ') : '해당 권한'));

async function switchAccount() {
  await auth.logout().catch(() => undefined);
  ui.openLogin(from.value || '/');
  await router.push('/');
}
</script>
<template>
  <div class="container page">
    <section class="gate gate-block" role="alert" style="max-width: 640px; margin: 0 auto">
      <div class="gi"><AppIcon name="lock" /></div>
      <h5><span class="gid">403</span><span>이 화면을 열 수 있는 권한이 없습니다</span></h5>
      <dl>
        <dt>사유</dt>
        <dd>
          이 화면은 <strong>{{ needText }}</strong> 계정만 쓸 수 있습니다.
          <template v-if="auth.me">현재 계정은 {{ ROLE_LABEL[auth.me.role] }}({{ auth.me.nickname }})입니다.</template>
          <template v-if="perms.length"><br />부족한 권한: <code v-for="p in perms" :key="p" style="margin-right: 4px">{{ p }}</code></template>
        </dd>
        <dt>해제 방법</dt>
        <dd>해당 권한이 있는 계정으로 다시 로그인하거나, 권한이 필요하면 운영자에게 문의해 주세요. 기관 계정은 운영자가 직접 만듭니다.</dd>
      </dl>
      <div class="acts">
        <AppButton to="/">홈으로</AppButton>
        <AppButton variant="tertiary" @click="router.back()">이전 화면</AppButton>
        <AppButton variant="tertiary" @click="switchAccount">다른 계정으로 로그인</AppButton>
      </div>
    </section>
  </div>
</template>
