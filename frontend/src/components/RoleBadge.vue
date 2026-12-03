<script setup lang="ts">
import type { Role } from '@/api/types';
import { ROLE_LABEL } from '@/lib/permissions';
import { ROLE_KIND } from '@/lib/status';
import StatusBadge from './StatusBadge.vue';

defineProps<{ role: Role }>();
</script>
<template><StatusBadge :kind="ROLE_KIND[role]" :label="ROLE_LABEL[role]" symbol="◆" /></template>
