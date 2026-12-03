<script setup lang="ts">
import type { CourseLeg } from '@/api/types';
import { TRANSPORT_CLASS, TRANSPORT_ICON, TRANSPORT_LABEL, minutes } from '@/lib/status';
import AppIcon from './AppIcon.vue';

defineProps<{ leg: CourseLeg }>();
</script>
<template>
  <div class="leg" :class="TRANSPORT_CLASS[leg.transport]">
    <div class="rail-v" aria-hidden="true" />
    <div class="info">
      <span class="mode"><AppIcon :name="TRANSPORT_ICON[leg.transport]" /></span>
      <span>{{ TRANSPORT_LABEL[leg.transport] }} {{ minutes(leg.travelMinutes) }} · {{ leg.distanceKm.toFixed(1) }}km</span>
      <span v-if="leg.isEstimated" class="badge b-neutral">예상</span>
    </div>
  </div>
</template>
