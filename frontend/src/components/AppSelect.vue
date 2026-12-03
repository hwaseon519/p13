<script setup lang="ts">
import { computed, useId } from 'vue';

import type { SelectOption } from '@/lib/ui-types';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue: string | number | null | undefined;
  label: string;
  options: SelectOption[];
  placeholder?: string;
  required?: boolean;
  error?: string;
  help?: string;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const id = useId();
const describedBy = computed(() => [props.error && `${id}-err`, props.help && `${id}-help`].filter(Boolean).join(' ') || undefined);
</script>
<template>
  <div class="field">
    <label :for="id">{{ label }}<span v-if="required" class="req" aria-hidden="true">*</span><span v-if="required" class="sr-only"> (필수)</span></label>
    <select
      :id="id"
      class="select"
      v-bind="$attrs"
      :value="modelValue ?? ''"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :required="required"
      @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
    >
      <option v-if="placeholder !== undefined" value="">{{ placeholder }}</option>
      <option v-for="o in options" :key="o.value" :value="o.value" :disabled="o.disabled">{{ o.label }}</option>
    </select>
    <div v-if="error" :id="`${id}-err`" class="err" role="alert">⚠ {{ error }}</div>
    <div v-if="help" :id="`${id}-help`" class="help">{{ help }}</div>
  </div>
</template>
