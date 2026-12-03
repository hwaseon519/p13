<script setup lang="ts">
/**
 * 2차 R2-6 (FR-262, FR-264): 장소 사진. 늦게 불러오고, 자르지 않고(원본 비율), 실패하면 업종 기본 그림.
 * 출처·이용 유형은 사진 아래에 표시한다(공공누리 조건).
 */
import { computed, ref, watch } from 'vue';
import type { PlacePhotoInfo } from '@/api/types';
import { categoryImage, LICENSE_LABEL } from '@/lib/place-image';

const props = defineProps<{ name: string; category?: string | null; photo?: PlacePhotoInfo | null; size?: 'sm' | 'lg' }>();
const failed = ref(false);
watch(() => props.photo?.url, () => (failed.value = false));
const usePhoto = computed(() => !!props.photo?.url && !failed.value);
const src = computed(() => (usePhoto.value ? props.photo!.url : categoryImage(props.category)));
</script>
<template>
  <figure class="pphoto" :class="size === 'lg' ? 'pphoto-lg' : 'pphoto-sm'" data-testid="place-photo">
    <img
      :src="src"
      :alt="usePhoto ? `${name} 사진` : `${name} (사진 없음, 업종 기본 그림)`"
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      @error="failed = true"
    />
    <figcaption v-if="usePhoto && size === 'lg'" class="small muted">사진: {{ photo!.source }} · {{ LICENSE_LABEL[photo!.license] ?? photo!.license }}</figcaption>
  </figure>
</template>
<style>
.pphoto { margin: 0; }
.pphoto img { display: block; width: 100%; max-width: 100%; background: var(--surface-2); border-radius: var(--r-md); object-fit: contain; }
.pphoto-sm img { height: 96px; }
.pphoto-lg img { height: auto; max-height: 260px; }
.pphoto figcaption { margin-top: var(--s1); }
</style>
