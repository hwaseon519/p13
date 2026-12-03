<script setup lang="ts">
/**
 * 2차 R2-2 (FR-222): 시·도 → 시·군·구 두 단계 선택. v-model은 시·군·구 regionCode 하나라 1차 임시저장 형식이 그대로다.
 * 공개된 시·군·구가 없는 시·도는 "준비 중"으로 안내하고 blocked 이벤트를 보낸다.
 */
import { computed, ref, watch } from 'vue';
import AppSelect from '@/components/AppSelect.vue';
import type { Province, Region } from '@/api/types';

const ETC = '__etc';
const props = defineProps<{ modelValue: string; provinces: Province[]; regions: Region[]; error?: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void; (e: 'blocked', v: boolean): void }>();

const parentOf = (code: string) => {
  const r = props.regions.find((x) => x.regionCode === code);
  return r ? r.parentCode || ETC : '';
};
const province = ref(parentOf(props.modelValue));
// 목록이 늦게 오면 저장된 지역의 시·도를 그때 복원한다.
watch(
  () => [props.regions, props.modelValue] as const,
  () => {
    if (props.modelValue && !province.value) province.value = parentOf(props.modelValue);
  },
);

const hasOrphans = computed(() => props.regions.some((r) => !r.parentCode));
const provinceOptions = computed(() => [
  ...props.provinces.map((p) => ({ value: p.regionCode, label: p.openDistrictCount > 0 ? p.name : `${p.name} (준비 중)` })),
  ...(hasOrphans.value ? [{ value: ETC, label: '기타 지역' }] : []),
]);
const districts = computed(() =>
  props.regions.filter((r) => (province.value === ETC ? !r.parentCode : r.parentCode === province.value)),
);
const notReady = computed(() => !!province.value && districts.value.length === 0 && (props.regions.length > 0 || props.provinces.length > 0));
const provinceName = computed(() => props.provinces.find((p) => p.regionCode === province.value)?.name ?? '');
const shortLabel = (r: Region) => (r.parentName && r.name.startsWith(r.parentName) ? r.name.slice(r.parentName.length).trim() : r.name);

function onProvince(v: string) {
  if (v === province.value) return;
  province.value = v;
  emit('update:modelValue', ''); // 시·도가 바뀌면 두 번째 선택을 비운다
}
watch(notReady, (v) => emit('blocked', v), { immediate: true });
</script>
<template>
  <div class="grid g2 region-picker">
    <AppSelect :model-value="province" label="시·도" required placeholder="시·도를 선택하세요" :options="provinceOptions" data-testid="province" @update:model-value="onProvince" />
    <AppSelect
      :model-value="modelValue"
      label="시·군·구"
      required
      :placeholder="province ? '시·군·구를 선택하세요' : '먼저 시·도를 고르세요'"
      :options="districts.map((r) => ({ value: r.regionCode, label: shortLabel(r) }))"
      :disabled="!province || notReady"
      :error="error"
      data-testid="district"
      help="지역을 고르면 코스를 만들 만큼 장소가 있는지 바로 확인해요"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </div>
  <p v-if="notReady" class="gate gate-block small" role="alert" data-testid="not-ready">
    ✕ {{ provinceName }}은(는) 아직 준비 중인 지역이에요. 다른 시·도를 골라 주세요.
  </p>
</template>
