<script setup lang="ts">
import { computed, useAttrs, useId } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import AppIcon from './AppIcon.vue';

defineOptions({ inheritAttrs: false });
const attrs = useAttrs();
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'tertiary' | 'ghost' | 'danger';
    size?: 'sm' | 'md' | 'lg';
    block?: boolean;
    disabled?: boolean;
    /** 비활성일 때 사유(툴팁+보조기기). CLAUDE.md 게이트 규칙: 비활성에는 사유가 따른다. */
    disabledReason?: string;
    loading?: boolean;
    to?: RouteLocationRaw;
    type?: 'button' | 'submit' | 'reset';
  }>(),
  { variant: 'primary', size: 'md', type: 'button' },
);
const emit = defineEmits<{ (e: 'click', ev: MouseEvent): void }>();

const reasonId = useId();
const isDisabled = computed(() => props.disabled || props.loading);
const describedBy = computed(() => [attrs['aria-describedby'], isDisabled.value && props.disabledReason ? reasonId : ''].filter(Boolean).join(' ') || undefined);
const cls = computed(() => ['btn', `btn-${props.variant}`, props.size === 'sm' && 'btn-sm', props.size === 'lg' && 'btn-lg', props.block && 'btn-block']);

function onClick(ev: MouseEvent) {
  if (isDisabled.value) {
    ev.preventDefault();
    return;
  }
  emit('click', ev);
}
</script>
<template>
  <span class="has-tip" :class="{ 'btn-block': block }" :style="block ? 'display:flex' : undefined">
    <RouterLink v-if="to && !isDisabled" v-bind="attrs" :to="to" :class="cls" @click="onClick">
      <slot />
    </RouterLink>
    <button
      v-else
      v-bind="attrs"
      :type="type"
      :class="cls"
      :aria-disabled="isDisabled ? 'true' : undefined"
      :aria-busy="loading ? 'true' : undefined"
      :aria-describedby="describedBy"
      @click="onClick"
    >
      <AppIcon v-if="disabled && disabledReason" name="lock" small class="lock" />
      <slot />
    </button>
    <span v-if="isDisabled && disabledReason" :id="reasonId" class="tip" role="tooltip">{{ disabledReason }}</span>
  </span>
</template>
