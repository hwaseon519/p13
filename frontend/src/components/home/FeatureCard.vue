<script setup lang="ts">
import { computed, useId } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { featureAccess, type Feature } from '@/lib/features';
import AppButton from '../AppButton.vue';
import StatusBadge from '../StatusBadge.vue';

const props = defineProps<{ feature: Feature }>();
const auth = useAuthStore();
const ui = useUiStore();
const acc = computed(() => featureAccess(props.feature, auth.me));
const noteId = useId();
</script>
<template>
  <article class="fcard" :data-feature="feature.id" :data-locked="!acc.ok">
    <div class="row" style="justify-content: space-between">
      <span class="badge b-info">{{ feature.code }}</span>
      <span class="row" style="gap: var(--s1)"><StatusBadge v-for="r in feature.roles" :key="r" kind="neutral" :label="r" symbol="◆" /></span>
    </div>
    <h3>{{ feature.title }}</h3>
    <p class="small" style="color: var(--text-2); flex: 1">{{ feature.desc }}</p>
    <div v-if="!acc.ok" :id="noteId" class="fcard-note" data-testid="feature-lock">
      <div><strong>🔒 {{ acc.reason }}</strong></div>
      <div class="small">해제 방법: {{ acc.unlock }}</div>
    </div>
    <div class="row">
      <AppButton :to="feature.to" size="sm" :variant="acc.ok ? 'primary' : 'secondary'" :disabled="!acc.ok" :disabled-reason="acc.reason" :aria-describedby="!acc.ok ? noteId : undefined">{{ feature.cta }}</AppButton>
      <AppButton v-if="!acc.ok && acc.needsLogin" size="sm" variant="tertiary" @click="ui.openLogin(feature.to)">로그인</AppButton>
    </div>
  </article>
</template>
<style>
.fcard { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: var(--s5); display: flex; flex-direction: column; gap: var(--s3); box-shadow: var(--e1); }
.fcard h3 { margin: 0; }
.fcard p { margin: 0; }
.fcard-note { background: var(--surface-2); border-radius: var(--r-sm); padding: var(--s2) var(--s3); font-size: 13px; color: var(--text-2); }
</style>
