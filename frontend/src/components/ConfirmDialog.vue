<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppButton from './AppButton.vue';
import AppModal from './AppModal.vue';

/**
 * 확인 대화상자. 되돌리기 어려운 동작(예산 초과 승인, 예약 취소, 탈퇴)에 쓴다.
 * requireCheck가 있으면 체크해야 확인 버튼이 켜지고, 꺼져 있는 동안 사유를 보여 준다.
 */
const props = withDefaults(
  defineProps<{ open: boolean; title: string; confirmLabel: string; cancelLabel?: string; danger?: boolean; busy?: boolean; requireCheck?: string; disabled?: boolean; disabledReason?: string }>(),
  { cancelLabel: '돌아가기' },
);
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>();
const checked = ref(false);
watch(() => props.open, (o) => { if (o) checked.value = false; });
const blockedReason = computed(() => (props.requireCheck && !checked.value ? '위 내용을 확인했다고 체크하면 진행할 수 있어요' : props.disabled ? props.disabledReason : undefined));
</script>
<template>
  <AppModal :open="open" :title="title" @close="emit('cancel')">
    <div class="stack"><slot /></div>
    <label v-if="requireCheck" class="confirm-check">
      <input v-model="checked" type="checkbox" data-autofocus />
      <span>{{ requireCheck }}</span>
    </label>
    <template #footer>
      <AppButton variant="tertiary" @click="emit('cancel')">{{ cancelLabel }}</AppButton>
      <AppButton :variant="danger ? 'danger' : 'primary'" :loading="busy" :disabled="!!blockedReason" :disabled-reason="blockedReason" @click="emit('confirm')">{{ confirmLabel }}</AppButton>
    </template>
  </AppModal>
</template>
<style>
.confirm-check { display: flex; gap: var(--s3); align-items: flex-start; margin-top: var(--s4); cursor: pointer; font-weight: 600; }
.confirm-check input { width: 20px; height: 20px; margin-top: 2px; flex: none; accent-color: var(--action); }
</style>
