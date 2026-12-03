import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { loginAs, makeRichRegion, resetDb, futureDate } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { weatherSimulator } from '../../src/adapters/index.js';
import { detectDisruptions } from '../../src/modules/disruptions/detect.js';

/** 2차 US6 날씨 (R2-8 · FR-282, FR-284~286 / RG-11, RG-17) */
const API = '/api/v1';
const DATE = futureDate(2);
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});
beforeEach(() => weatherSimulator.reset());

const outdoorAfter = (c: any, from: string) => c.spots.filter((s: any) => s.place?.indoorOutdoor === 'outdoor' && s.startTime >= from).length;

describe('2차 US6', () => {
  it('눈(오후) 예보: 오후 실외 수 ≤ 맑음, 날씨 요약과 근거 문구', async () => {
    const u = await loginAs('user');
    const clear = await createCourse(u.agent, 'T01', { visitDate: DATE, preferences: [{ category: 'activity', code: 'walk' }] });
    weatherSimulator.setScenario('snow', 'T01', DATE);
    const snow = await createCourse(u.agent, 'T01', { visitDate: DATE, preferences: [{ category: 'activity', code: 'walk' }] });
    expect(outdoorAfter(snow, '12:00')).toBeLessThanOrEqual(outdoorAfter(clear, '12:00'));
    expect(snow.rainExpected).toBe(true);
    expect(snow.weather).toMatchObject({ applied: true, precipType: 'snow', precipFrom: '12:00', precipPart: 'pm' });
    expect(snow.weather.message).toBe('오후 12시부터 눈 예보 · 실내 위주로 짰어요');
    expect(snow.rationale.join(' ')).toContain('눈 예보');
    expect(clear.weather).toMatchObject({ applied: true, precipType: 'none' });
  });

  it('실외를 고른 사용자는 실외 유지 + 날씨 주의', async () => {
    weatherSimulator.setScenario('rain', 'T01', DATE);
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { visitDate: DATE, indoorOutdoorPref: 'outdoor' });
    const outdoor = c.spots.filter((s: any) => s.place?.indoorOutdoor === 'outdoor');
    expect(outdoor.length).toBeGreaterThan(0);
    expect(outdoor.every((s: any) => s.weatherWarning)).toBe(true);
  });

  it('날씨 장애: 생성 성공, applied=false와 안내 문구 (G1 아님)', async () => {
    weatherSimulator.setScenario('fail', 'T01', DATE);
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { visitDate: DATE });
    expect(c.status).toBe('active');
    expect(c.weatherApplied).toBe(false);
    expect(c.weather.applied).toBe(false);
    expect(c.weather.message).toContain('반영하지 않았어요');
  });

  it('확정 코스에 눈 예보가 생기면 실외 장소에 날씨 변동을 만든다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01', { visitDate: DATE, preferences: [{ category: 'activity', code: 'walk' }] });
    await u.agent.post(`${API}/courses/${c.courseCode}/confirm`);
    const hasOutdoor = c.spots.some((s: any) => s.place?.indoorOutdoor === 'outdoor');
    weatherSimulator.setScenario('snow', 'T01', DATE);
    const found = await detectDisruptions('daily');
    const mine = found.filter((d: any) => d.courseCode === c.courseCode && d.type === 'weather');
    if (hasOutdoor) {
      expect(mine.length).toBeGreaterThan(0);
      expect(mine[0].reason).toContain('눈 예보');
    } else expect(mine).toHaveLength(0);
  });
});
