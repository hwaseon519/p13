import { describe, it, expect, vi, afterEach } from 'vitest';
import { KmaWeather, midTextToPrecip, mergePrecip, ptyToPrecip, shortBase, midBase } from '../../src/adapters/weather/kma.js';
import { addDays, todayKst } from '../../src/lib/time.js';

/** 2차 T069 (R2-8 · FR-281, FR-285): PTY·중기 문구 매핑, 단기/중기 경계, 오류·키 없음 → available=false */
const geo = async () => ({ lat: 37.5665, lng: 126.978, province: 'seoul' });
const ok = (items: any[]) => ({ ok: true, status: 200, json: async () => ({ response: { header: { resultCode: '00' }, body: { items: { item: items } } } }) });
afterEach(() => vi.restoreAllMocks());

describe('KMA 매핑', () => {
  it('PTY 0~4', () => {
    expect([0, 1, 2, 3, 4].map(ptyToPrecip)).toEqual(['none', 'rain', 'mixed', 'snow', 'rain']);
  });
  it('중기예보 문구', () => {
    expect(midTextToPrecip('맑음')).toBe('none');
    expect(midTextToPrecip('흐리고 비')).toBe('rain');
    expect(midTextToPrecip('구름많고 소나기')).toBe('rain');
    expect(midTextToPrecip('흐리고 눈')).toBe('snow');
    expect(midTextToPrecip('흐리고 비/눈')).toBe('mixed');
    expect(mergePrecip(['rain', 'snow'])).toBe('mixed');
    expect(mergePrecip(['none', 'snow'])).toBe('snow');
  });
  it('발표 시각', () => {
    // KST 2026-12-03 07:05 → 단기 05시 발표, 중기 06시 발표
    const d = new Date('2026-12-02T22:05:00Z');
    expect(shortBase(d)).toEqual({ baseDate: '20261203', baseTime: '0500' });
    expect(midBase(d)).toBe('202612030600');
    expect(midBase(new Date('2026-12-02T20:00:00Z'))).toBe('202612021800'); // KST 05:00 → 전날 18시
    // KST 01:00 → 전날 23시 발표
    expect(shortBase(new Date('2026-12-02T16:00:00Z'))).toEqual({ baseDate: '20261202', baseTime: '2300' });
  });
});

describe('KmaWeather', () => {
  it('3일 안: 단기예보 시간별 PTY → 첫 강수 시각·형태', async () => {
    const date = addDays(todayKst(), 1);
    const ymd = date.replace(/-/g, '');
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('getVilageFcst');
      return ok([
        { category: 'PTY', fcstDate: ymd, fcstTime: '1300', fcstValue: '0' },
        { category: 'PTY', fcstDate: ymd, fcstTime: '1400', fcstValue: '3' },
        { category: 'PTY', fcstDate: ymd, fcstTime: '1500', fcstValue: '3' },
        { category: 'TMP', fcstDate: ymd, fcstTime: '1400', fcstValue: '-1' },
      ]);
    });
    const f = await new KmaWeather('k', { fetchImpl, geo }).forecast('seoul-jongno', date);
    expect(f).toMatchObject({ available: true, rain: true, precipType: 'snow', rainFromMinute: 14 * 60, part: 'pm' });
  });

  it('3일 뒤~10일: 중기예보 오전/오후', async () => {
    const date = addDays(todayKst(), 6);
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('getMidLandFcst');
      expect(url).toContain('regId=11B00000');
      const tm = new URL(url).searchParams.get('tmFc')!;
      const base = `${tm.slice(0, 4)}-${tm.slice(4, 6)}-${tm.slice(6, 8)}`;
      let n = 0;
      while (addDays(base, n) !== date) n += 1;
      return ok([{ [`wf${n}Am`]: '맑음', [`wf${n}Pm`]: '흐리고 비', [`wf${n}`]: '흐리고 비' }]);
    });
    const f = await new KmaWeather('k', { fetchImpl, geo }).forecast('seoul-jongno', date);
    expect(f).toMatchObject({ available: true, precipType: 'rain', part: 'pm', rainFromMinute: 720 });
  });

  it('범위 밖·키 없음·HTTP 오류·결과 코드 오류는 available=false (예외 없음)', async () => {
    const fail = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    const bad = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ response: { header: { resultCode: '22' } } }) }));
    const date = addDays(todayKst(), 1);
    expect((await new KmaWeather('', { fetchImpl: fail, geo }).forecast('x', date)).available).toBe(false);
    expect((await new KmaWeather('k', { fetchImpl: fail, geo }).forecast('x', date)).available).toBe(false);
    expect((await new KmaWeather('k', { fetchImpl: bad, geo }).forecast('x', date)).available).toBe(false);
    expect((await new KmaWeather('k', { fetchImpl: fail, geo }).forecast('x', addDays(todayKst(), 15))).available).toBe(false);
    expect(fail).toHaveBeenCalledTimes(1); // 키 없음·범위 밖은 호출하지 않는다
  });
});
