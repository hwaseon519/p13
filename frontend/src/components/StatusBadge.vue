<script setup lang="ts">
import { computed } from 'vue';
import { KIND_SYMBOL, type BadgeKind } from '@/lib/status';

const props = defineProps<{ kind: BadgeKind; label: string; symbol?: string }>();
const cls = computed(() => `b-${props.kind}`);
</script>
<template>
  <span class="badge" :class="cls"><span aria-hidden="true">{{ symbol ?? KIND_SYMBOL[kind] }}</span>{{ label }}</span>
</template>
