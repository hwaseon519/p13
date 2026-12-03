import cron from 'node-cron';
import { getNumberSetting } from '../db/settings.js';
import { withJobLock } from './index.js';
import { runDisruptionWatch, expireDue } from '../modules/disruptions/propose.service.js';

/** 기간이 지난 미결정 변동과 제안 버전을 정리한다. 원본 코스는 유지한다. */
export const expireProposals = (now: Date = new Date()): Promise<number> => expireDue(now);

/** 방문일 전 점검 시각(KST). app_setting watch.daily_hour가 없으면 7시 */
async function dailyHour(): Promise<number> {
  try {
    const h = await getNumberSetting('watch.daily_hour');
    return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7;
  } catch {
    return 7;
  }
}

/** R10: 변동 감시. live는 5분마다, daily는 매일 정해진 시각, 제안 만료는 1분마다. 모두 DB 잠금으로 한 인스턴스에서만 돈다. */
export async function startDisruptionJobs(log = console.log): Promise<void> {
  const opts = { timezone: 'Asia/Seoul' };
  cron.schedule(
    '*/5 * * * *',
    () =>
      void withJobLock('disruption-live', () => runDisruptionWatch('live'))
        .then((r) => r && r.created.length && log(`[jobs] 실시간 변동 ${r.created.length}건 알림`))
        .catch(console.error),
    opts,
  );
  const hour = await dailyHour();
  cron.schedule(
    `0 ${hour} * * *`,
    () =>
      void withJobLock('disruption-daily', () => runDisruptionWatch('daily'))
        .then((r) => r && r.created.length && log(`[jobs] 방문일 전 변동 ${r.created.length}건 알림`))
        .catch(console.error),
    opts,
  );
  cron.schedule('* * * * *', () => void withJobLock('disruption-expire', () => expireProposals()).then((n) => n && log(`[jobs] 만료된 제안 ${n}건 정리`)).catch(console.error), opts);
  log(`[jobs] 변동 감시 시작: live 5분, daily 매일 ${hour}:00, 제안 만료 1분`);
}
