<script setup lang="ts">
import { computed } from 'vue';
import type { CourseSpot } from '@/api/types';
import { minutes, won } from '@/lib/status';
import AppIcon from './AppIcon.vue';
import StatusBadge from './StatusBadge.vue';

/** C3 코스 카드. FR-020·FR-093: 업종, 실내외, 평점, 체류, 비용, 예약 상태, 날씨 경고, 휴무, 신뢰도 경고. */
const props = defineProps<{ spot: CourseSpot; selected?: boolean }>();
const emit = defineEmits<{ (e: 'open', spot: CourseSpot): void }>();

const p = computed(() => props.spot.place);
const title = computed(() => (props.spot.spotType === 'free_time' ? '자유 시간' : (p.value?.name ?? '이름 없는 장소')));
const cls = computed(() => ({
  'is-weather': props.spot.weatherWarning,
  'is-closed': props.spot.closed,
  'is-reserved': props.spot.reservationStatus === 'reserved',
  'is-selected': props.selected,
}));
</script>
<template>
  <article class="ccard" :class="cls" :aria-label="`${spot.visitOrder}번째 ${title}`">
    <div class="ord" aria-hidden="true">{{ spot.visitOrder }}</div>
    <div>
      <div class="ttl">
        <div>
          <h6>{{ title }}</h6>
          <div v-if="p" class="cat">{{ p.category }}</div>
        </div>
        <span v-if="p?.avgRating != null" class="rate"><AppIcon name="star" small />{{ p.avgRating.toFixed(1) }}</span>
      </div>
      <div class="tags">
        <StatusBadge v-if="p?.indoorOutdoor === 'indoor'" kind="indoor" label="실내" />
        <StatusBadge v-else-if="p?.indoorOutdoor === 'outdoor'" kind="outdoor" label="실외" />
        <StatusBadge v-else-if="p?.indoorOutdoor === 'both'" kind="neutral" label="실내·실외" symbol="⌂☀" />
        <StatusBadge v-if="spot.weatherWarning" kind="warning" label="날씨 주의" />
        <StatusBadge v-if="spot.closed" kind="danger" label="휴무" />
        <StatusBadge v-if="spot.reservationStatus === 'reserved'" kind="success" label="예약 확정" />
        <StatusBadge v-else-if="spot.reservationStatus === 'waiting'" kind="warning" label="대기 중" symbol="◔" />
        <StatusBadge v-if="p?.staleWarning" kind="warning" label="정보 갱신 오래됨" />
      </div>
      <div class="facts">
        <span><AppIcon name="clock" small />체류 <b class="num">{{ minutes(spot.stayMinutes) }}</b></span>
        <span><AppIcon name="won" small />예상 <b class="num">{{ won(spot.estimatedCost) }}</b></span>
      </div>
      <div v-if="spot.weatherWarning" class="note"><AppIcon name="rain" small />비 소식이 있어요. 실내 대안을 고려해 보세요.</div>
      <div v-if="spot.closed" class="note"><AppIcon name="ban" small />이 날은 영업하지 않아요.</div>
      <div v-if="p" style="margin-top: var(--s3)">
        <button type="button" class="btn btn-ghost btn-sm" :aria-label="`${title} 상세 보기`" @click="emit('open', spot)">상세 보기</button>
      </div>
    </div>
  </article>
</template>
