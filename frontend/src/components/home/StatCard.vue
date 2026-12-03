<script setup lang="ts">
import AppIcon from '../AppIcon.vue';
defineProps<{ label: string; value: string; icon: string; loading?: boolean }>();
</script>
<template>
  <div class="stat">
    <span class="stat-ic" aria-hidden="true"><AppIcon :name="icon" /></span>
    <div>
      <div class="small muted">{{ label }}</div>
      <div v-if="loading" class="skel" style="height: 28px; width: 80px" aria-hidden="true" />
      <div v-else class="stat-v num">{{ value }}</div>
    </div>
  </div>
</template>
<style>
.stat { display: flex; gap: var(--s3); align-items: center; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: var(--s4); box-shadow: var(--e1); }
.stat-ic { width: 40px; height: 40px; border-radius: var(--r-md); background: var(--action-soft); color: var(--action-text); display: flex; align-items: center; justify-content: center; flex: none; }
.stat-v { font-size: 24px; font-weight: 800; line-height: 1.2; }
</style>
