<script setup lang="ts">
/**
 * 2차 R2-5 (FR-253~255): 방문 순서 번호와 동선(직선)을 지도에 보인다.
 * 지도를 못 쓰면(키 없음·로드 실패) 대체 안내를 보이고, 지도 아래의 번호 목록은 항상 남겨
 * 키보드·화면낭독기로도 같은 정보를 고를 수 있게 한다.
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { MapPoint } from '@/api/types';
import { loadKakaoMaps } from '@/lib/kakao-map';

const props = defineProps<{ points: MapPoint[]; missing?: number; selectedSpotId?: number | null }>();
const emit = defineEmits<{ (e: 'select', spotId: number): void }>();
const el = ref<HTMLDivElement | null>(null);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
let map: any = null;
let overlays: any[] = [];
let line: any = null;

function clear() {
  for (const o of overlays) o.setMap(null);
  overlays = [];
  line?.setMap(null);
  line = null;
}

function draw() {
  const kakao = window.kakao;
  if (!map || !kakao) return;
  clear();
  const pts = [...props.points].sort((a, b) => a.order - b.order);
  if (!pts.length) return;
  const bounds = new kakao.maps.LatLngBounds();
  const path = pts.map((p) => {
    const ll = new kakao.maps.LatLng(p.lat, p.lng);
    bounds.extend(ll);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cmap-pin${p.spotId === props.selectedSpotId ? ' on' : ''}`;
    btn.textContent = String(p.order);
    btn.setAttribute('aria-label', `${p.order}번 ${p.name}`);
    btn.addEventListener('click', () => emit('select', p.spotId));
    const ov = new kakao.maps.CustomOverlay({ position: ll, content: btn, yAnchor: 0.5, xAnchor: 0.5 });
    ov.setMap(map);
    overlays.push(ov);
    return ll;
  });
  line = new kakao.maps.Polyline({ path, strokeWeight: 4, strokeColor: '#2B6BF3', strokeOpacity: 0.8, strokeStyle: 'solid' });
  line.setMap(map);
  if (pts.length === 1) map.setCenter(path[0]);
  else map.setBounds(bounds, 32, 32, 32, 32);
}

onMounted(async () => {
  try {
    const kakao = await loadKakaoMaps();
    await nextTick();
    if (!el.value) return;
    const first = props.points[0];
    map = new kakao.maps.Map(el.value, { center: new kakao.maps.LatLng(first?.lat ?? 37.5665, first?.lng ?? 126.978), level: 5 });
    state.value = 'ready';
    draw();
  } catch {
    state.value = 'failed';
  }
});
watch(() => [props.points, props.selectedSpotId], draw, { deep: true });
onBeforeUnmount(clear);
</script>
<template>
  <section class="panel stack cmap" aria-labelledby="cmap-h" data-testid="course-map">
    <h2 id="cmap-h" style="margin: 0">지도로 보기</h2>
    <div v-show="state !== 'failed'" ref="el" class="cmap-canvas" role="img" :aria-label="`방문 순서대로 ${points.length}곳을 이은 지도`">
      <p v-if="state === 'loading'" class="small muted" role="status" style="padding: var(--s4)">지도를 불러오고 있어요…</p>
    </div>
    <p v-if="state === 'failed'" class="gate gate-warn" role="note" style="grid-template-columns: 1fr" data-testid="map-fallback">
      ▲ 지도를 불러오지 못했어요. 아래 방문 순서와 각 장소의 주소로 확인해 주세요.
    </p>
    <p v-if="missing" class="small muted" data-testid="map-missing">▲ 지도에 표시할 수 없는 장소가 {{ missing }}곳 있어요.</p>
    <ol class="cmap-list" aria-label="방문 순서">
      <li v-for="p in [...points].sort((a, b) => a.order - b.order)" :key="p.spotId">
        <button type="button" class="btn btn-ghost btn-sm" :aria-pressed="p.spotId === selectedSpotId" @click="emit('select', p.spotId)">
          <span class="cmap-num" aria-hidden="true">{{ p.order }}</span>{{ p.name }}
        </button>
      </li>
    </ol>
    <p class="small muted" style="margin: 0">지도의 선은 방문 순서를 이은 직선이며 실제 이동 경로와 다를 수 있어요.</p>
  </section>
</template>
<style>
.cmap-canvas { width: 100%; max-width: 100%; height: 280px; border-radius: var(--r-md); background: var(--surface-2); overflow: hidden; }
.cmap-pin { width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--white); background: var(--action); color: var(--on-solid); font: inherit; font-weight: 800; box-shadow: var(--e2); cursor: pointer; }
.cmap-pin.on { background: var(--primary-800); transform: scale(1.15); }
.cmap-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s1); }
.cmap-num { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; background: var(--action); color: var(--on-solid); align-items: center; justify-content: center; font-size: 12px; font-weight: 800; }
.cmap-list [aria-pressed="true"] { background: var(--action-soft); color: var(--action-text); }
@media (max-width: 640px) { .cmap-canvas { height: 220px; } }
</style>
