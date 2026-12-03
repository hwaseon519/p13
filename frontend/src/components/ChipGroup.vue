<script setup lang="ts">
/** 다중 선택 칩(SD_04 .chipx). 선택 상태는 aria-pressed와 체크 기호로 함께 표시된다. */
const props = defineProps<{ modelValue: string[]; options: { value: string; label: string }[]; label: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string[]): void }>();
function toggle(v: string) {
  emit('update:modelValue', props.modelValue.includes(v) ? props.modelValue.filter((x) => x !== v) : [...props.modelValue, v]);
}
</script>
<template>
  <div class="chip-group" role="group" :aria-label="label">
    <button v-for="o in options" :key="o.value" type="button" class="chipx" :aria-pressed="modelValue.includes(o.value)" @click="toggle(o.value)">{{ o.label }}</button>
  </div>
</template>
