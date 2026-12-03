import { pool, exec, one, query, type Db } from '../../db/pool.js';
import { notify } from '../notifications/notifications.service.js';
import { todayKst } from '../../lib/time.js';
import { ensureProposal, openDisruption } from '../disruptions/propose.service.js';

export interface PlaceChange {
  field: string;
  oldValue: string | null;
  newValue: string | null;
  logId?: number;
}

const FIELD_LABELS: Record<string, string> = {
  open_time: '영업 시작',
  close_time: '영업 종료',
  break_start: '브레이크 시작',
  break_end: '브레이크 종료',
  weekly_closures: '정기 휴무',
  temp_closures: '임시휴무',
  avg_price: '평균 가격',
  is_active: '영업 상태',
  event_end: '행사 종료일',
};
const DAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 변경 항목을 사람이 읽는 값으로 바꾼다. */
export function formatChangeValue(field: string, v: string | null): string {
  if (v == null || v === '') return '없음';
  if (field === 'avg_price') return `${Number(v).toLocaleString('ko-KR')}원`;
  if (field === 'weekly_closures') return v.split(',').map((d) => `${DAY[Number(d)] ?? d}요일`).join(', ');
  if (field === 'is_active') return v === '1' || v === 'true' ? '영업 중' : '폐업·운영 종료';
  if (field === 'temp_closures') return v.split(',').join(', ');
  return v;
}

export const changeLine = (c: PlaceChange) =>
  `${FIELD_LABELS[c.field] ?? c.field}: ${formatChangeValue(c.field, c.oldValue)} → ${formatChangeValue(c.field, c.newValue)}`;

/**
 * FR-074: 장소 정보가 바뀌면 그 장소를 포함한 active·in_use 현재 버전 코스의 소유자에게 전후 값을 알린다.
 * 이용 중이고 방문 전이면 변동(store_change)도 만든다. 해당 코스가 없으면 알림을 보내지 않는다.
 * 반환값은 보낸 알림 건수.
 */
export async function notifyAffectedCourses(placeId: number, changes: PlaceChange[], db: Db = pool): Promise<number> {
  if (!changes.length) return 0;
  const place = await one<{ name: string }>(db, 'SELECT name FROM place WHERE place_id = ?', [placeId]);
  if (!place) return 0;
  const courses = await query(
    db,
    `SELECT c.course_id, c.course_code, c.status, cr.member_id, cr.guest_token_hash, cr.visit_date, MIN(s.spot_id) AS spot_id
       FROM v_current_course c
       JOIN course_request cr ON cr.request_id = c.request_id
       JOIN course_spot s ON s.course_id = c.course_id AND s.place_id = ?
      WHERE c.status IN ('active', 'in_use')
      GROUP BY c.course_id, c.course_code, c.status, cr.member_id, cr.guest_token_hash, cr.visit_date`,
    [placeId],
  );
  if (!courses.length) return 0;

  const lines = changes.map(changeLine);
  const title = `${place.name} 정보가 바뀌었어요`;
  const body = lines.join('\n');
  const today = todayKst();
  let sent = 0;
  for (const c of courses) {
    let disruptionId: number | null = null;
    const visit = String(c.visit_date).slice(0, 10);
    if (c.status === 'in_use' && visit >= today) {
      try {
        // 대체가 필요한 변경이면 대체안(proposed)까지 만든다. 같은 코스·장소의 미결정 store_change는 새로 만들지 않는다.
        const inTx = db !== pool;
        const r = await openDisruption(
          {
            courseId: c.course_id,
            spotId: c.spot_id,
            type: 'store_change',
            reason: `${place.name}: ${lines.join(' / ')}`,
            sourceLogId: changes.find((x) => x.logId)?.logId ?? null,
          },
          inTx ? db : undefined,
        );
        disruptionId = r.disruptionId;
        // 호출자의 트랜잭션 안이면 대체안은 커밋 뒤에 만든다 (같은 장소 행의 잠금을 기다리지 않도록)
        if (inTx && r.created) setTimeout(() => void ensureProposal(r.disruptionId).catch(() => undefined), 300).unref();
      } catch (e) {
        console.error('[notify-affected] 변동 생성 실패', e);
      }
    }
    await notify(
      { memberId: c.member_id, guestTokenHash: c.guest_token_hash, type: 'store_change', courseId: c.course_id, disruptionId, title, body, url: `/courses/${c.course_code}` },
      db,
    );
    if (disruptionId) await exec(db, 'UPDATE disruption SET notified_at = CURRENT_TIMESTAMP(3) WHERE disruption_id = ?', [disruptionId]);
    sent += 1;
  }
  return sent;
}
