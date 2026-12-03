<script setup lang="ts">
import { useRoute } from 'vue-router';
import StatusBadge from '@/components/StatusBadge.vue';
import AppButton from '@/components/AppButton.vue';

defineProps<{ screen: string; title: string; summary: string; requirements: string[]; backTo?: string; backLabel?: string }>();
const route = useRoute();
</script>
<template>
  <div class="container page">
    <div class="panel stack" style="max-width: 720px; margin: 0 auto">
      <div class="row"><StatusBadge kind="info" :label="`${screen} · 구현 예정`" symbol="◔" /></div>
      <h1>{{ title }}</h1>
      <p>{{ summary }}</p>
      <section aria-labelledby="req-h">
        <h3 id="req-h">이 화면이 다룰 요구사항</h3>
        <ul class="row" style="list-style: none; padding: 0; margin: 0">
          <li v-for="r in requirements" :key="r"><span class="badge b-neutral">{{ r }}</span></li>
        </ul>
        <p class="small muted" style="margin-top: var(--s3)">요구사항 본문은 <code>specs/001-custom-day-course/spec.md</code>에 있습니다. 현재 경로: <code>{{ route.path }}</code></p>
      </section>
      <div class="row">
        <AppButton :to="backTo ?? '/'" variant="secondary">{{ backLabel ?? '홈으로' }}</AppButton>
      </div>
    </div>
  </div>
</template>
