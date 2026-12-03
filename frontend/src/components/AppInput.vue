<script setup lang="ts">
import { computed, useId } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue: string | number | null | undefined;
  label: string;
  type?: string;
  required?: boolean;
  error?: string;
  help?: string;
  suffix?: string;
  multiline?: boolean;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const id = useId();
const describedBy = computed(() => [props.error && `${id}-err`, props.help && `${id}-help`].filter(Boolean).join(' ') || undefined);
</script>
<template>
  <div class="field">
    <label :for="id">{{ label }}<span v-if="required" class="req" aria-hidden="true">*</span><span v-if="required" class="sr-only"> (필수)</span></label>
    <div :class="{ 'input-affix': suffix }">
      <textarea
        v-if="multiline"
        :id="id"
        class="input"
        v-bind="$attrs"
        :value="modelValue ?? ''"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        :required="required"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
      <input
        v-else
        :id="id"
        class="input"
        :type="type ?? 'text'"
        v-bind="$attrs"
        :value="modelValue ?? ''"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        :required="required"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      />
      <span v-if="suffix" aria-hidden="true">{{ suffix }}</span>
    </div>
    <div v-if="error" :id="`${id}-err`" class="err" role="alert">⚠ {{ error }}</div>
    <div v-if="help" :id="`${id}-help`" class="help">{{ help }}</div>
  </div>
</template>
