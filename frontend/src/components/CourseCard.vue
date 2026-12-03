<script setup lang="ts">
import { computed } from 'vue';
import type { CourseSpot } from '@/api/types';
import { minutes, won } from '@/lib/status';
import AppIcon from './AppIcon.vue';
import StatusBadge from './StatusBadge.vue';
import PlacePhoto from './PlacePhoto.vue';

/**
 * C3 코스 카드. FR-020·FR-093: 업종, 실내외, 평점, 체류, 비용, 예약 상태, 날씨 경고, 휴무, 신뢰도 경고.
 * 2차: 방문 시각(R2-5), 누적·남은 예산(R2-3), 사진·평점·가격·주차 요약(R2-6), 이 장소 바꾸기(R2-4), 실내 대체 보기(R2-8).
 * courseCode를 주지 않으면 1차 화면(이용 중 화면 등)처럼 바꾸기 버튼 없이 표시만 한다.
 */
const props = defineProps<{
  spot: CourseSpot;
  selected?: boolean;
  courseCode?: string;
  timesEstimated?: boolean;
  precipType?: 'none' | 'rain' | 'snow' | 'mixed' | null;
}>();
const emit = defineEmits<{ (e: 'open', spot: CourseSpot): void }>();

const p = computed(() => props.spot.place);
const title = computed(() => (props.spot.spotType === 'free_time' ? '자유 시간' : (p.value?.name ?? '이름 없는 장소')));
const over = computed(() => props.spot.remainingBudget != null && props.spot.remainingBudget < 0);
const cls = computed(() => ({
  'is-weather': props.spot.weatherWarning,
  'is-closed': props.spot.closed,
  'is-reserved': props.spot.reservationStatus === 'reserved',
  'is-selected': props.selected,
  'is-over': over.value,
}));
const precipWord = computed(() => (props.precipType === 'snow' ? '눈' : props.precipType === 'mixed' ? '비나 눈' : '비'));
const parking = computed(() => (p.value?.parkingAvailable == null ? '주차 정보 없음' : p.value.parkingAvailable ? '주차 가능' : '주차 불가'));
const timeRange = computed(() => (props.spot.startTime && props.spot.endTime ? `${props.spot.startTime} ~ ${props.spot.endTime}` : ''));
const changeTo = computed(() => (props.courseCode ? `/courses/${encodeURIComponent(props.courseCode)}/modify?spot=${props.spot.spotId}` : ''));
const indoorTo = computed(() => (changeTo.value ? `${changeTo.value}&indoor=1` : ''));
</script>
<template>
  <article class="ccard" :class="cls" :aria-label="`${spot.visitOrder}번째 ${title}${timeRange ? `, ${timeRange}` : ''}`" :data-spot-id="spot.spotId">
    <div class="ord" aria-hidden="true">{{ spot.visitOrder }}</div>
    <div>
      <p v-if="timeRange" class="ctime" data-testid="spot-time">
        <AppIcon name="clock" small /><b class="num">{{ timeRange }}</b>
        <span v-if="timesEstimated" class="badge-est" title="이전에 만든 코스라 시각을 다시 계산했어요">예상</span>
        <span v-if="spot.waitMinutes" class="small muted" data-testid="spot-wait">· 대기 {{ spot.waitMinutes }}분</span>
      </p>
      <div class="ttl">
        <div>
          <h6>{{ title }}</h6>
          <div v-if="p" class="cat">{{ p.categoryLabel ?? p.category }}</div>
        </div>
        <span v-if="p?.avgRating != null" class="rate"><AppIcon name="star" small />{{ p.avgRating.toFixed(1) }}</span>
        <span v-else-if="p" class="small muted">평점 없음</span>
      </div>
      <PlacePhoto v-if="p" class="ccard-photo" :name="p.name" :category="p.category" :photo="p.photo" size="sm" />
      <div class="tags">
        <StatusBadge v-if="p?.indoorOutdoor === 'indoor'" kind="indoor" label="실내" />
        <StatusBadge v-else-if="p?.indoorOutdoor === 'outdoor'" kind="outdoor" label="실외" />
        <StatusBadge v-else-if="p?.indoorOutdoor === 'both'" kind="neutral" label="실내·실외" symbol="⌂☀" />
        <StatusBadge v-if="spot.weatherWarning" kind="warning" label="날씨 주의" />
        <StatusBadge v-if="spot.closed" kind="danger" label="휴무" />
        <StatusBadge v-if="spot.reservationStatus === 'reserved'" kind="success" label="예약 확정" />
        <StatusBadge v-else-if="spot.reservationStatus === 'waiting'" kind="warning" label="대기 중" symbol="◔" />
        <StatusBadge v-if="p?.staleWarning" kind="warning" label="정보 갱신 오래됨" />
        <StatusBadge v-if="p && p.active === false" kind="danger" label="운영 종료" />
      </div>
      <div class="facts">
        <span><AppIcon name="clock" small />체류 <b class="num">{{ minutes(spot.stayMinutes) }}</b></span>
        <span><AppIcon name="won" small />예상 <b class="num">{{ won(spot.estimatedCost) }}</b></span>
        <span v-if="p?.avgPrice != null">평균 <b class="num">{{ won(p.avgPrice) }}</b></span>
        <span v-if="p">{{ parking }}</span>
      </div>
      <div v-if="spot.cumulativeCost != null" class="facts cumul" data-testid="spot-cumulative">
        <span>누적 <b class="num">{{ won(spot.cumulativeCost) }}</b></span>
        <span v-if="!over">남은 예산 <b class="num">{{ won(spot.remainingBudget ?? 0) }}</b></span>
        <span v-else class="over-text" data-testid="spot-over">✕ 예산 초과 <b class="num">{{ won(-(spot.remainingBudget ?? 0)) }}</b></span>
      </div>
      <div v-if="spot.weatherWarning" class="note">
        <AppIcon name="rain" small />
        <span>
          {{ precipWord }} 소식이 있어요. 실내 대안을 고려해 보세요.
          <RouterLink v-if="indoorTo && spot.changeable !== false" :to="indoorTo" class="note-link" data-testid="indoor-alt">실내 대체 장소 보기</RouterLink>
        </span>
      </div>
      <div v-if="spot.closed" class="note"><AppIcon name="ban" small />이 날은 영업하지 않아요.</div>
      <div class="row card-actions">
        <button v-if="p" type="button" class="btn btn-ghost btn-sm" :aria-label="`${title} 상세 보기`" @click="emit('open', spot)">상세 보기</button>
        <template v-if="courseCode">
          <RouterLink v-if="spot.changeable !== false" :to="changeTo" class="btn btn-secondary btn-sm" :aria-label="`${title} 다른 장소로 바꾸기`" data-testid="change-spot">이 장소 바꾸기</RouterLink>
          <template v-else>
            <button type="button" class="btn btn-secondary btn-sm" disabled :aria-describedby="`chg-${spot.spotId}`" data-testid="change-spot">이 장소 바꾸기</button>
            <span :id="`chg-${spot.spotId}`" class="small muted" data-testid="change-blocked">✕ {{ spot.changeBlockedReason ?? '지금은 바꿀 수 없어요' }}</span>
          </template>
        </template>
      </div>
    </div>
  </article>
</template>
<style>
.ccard .ctime { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; font-size: 15px; color: var(--action-text); flex-wrap: wrap; }
.ccard .badge-est { font-size: 12px; font-weight: 700; padding: 1px 6px; border-radius: var(--r-full); background: var(--surface-2); color: var(--text-2); border: 1px solid var(--border-strong); }
.ccard .ccard-photo { margin-top: var(--s2); }
.ccard .cumul { margin-top: 4px; }
.ccard .over-text { color: var(--danger-600); font-weight: 700; }
.ccard.is-over { border-color: color-mix(in srgb, var(--danger-600) 45%, transparent); }
.ccard .note-link { margin-left: 4px; font-weight: 700; color: inherit; text-decoration: underline; }
.ccard .card-actions { margin-top: var(--s3); gap: var(--s2); flex-wrap: wrap; align-items: center; }
</style>
