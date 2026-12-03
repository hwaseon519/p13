import { addDays, todayKst } from '../../lib/time.js';
import type { Forecast, WeatherProvider, WeatherScenario } from './types.js';

/** R7: 날짜·지역별 시나리오를 바꿀 수 있는 날씨 시뮬레이터. 기본은 맑음, 10일 이후는 예보 없음. */
export class WeatherSimulator implements WeatherProvider {
  name = 'simulator';
  private scenarios = new Map<string, WeatherScenario>();
  private fallback: WeatherScenario = 'clear';

  setScenario(scenario: WeatherScenario, regionCode = '*', date = '*'): void {
    if (regionCode === '*' && date === '*') this.fallback = scenario;
    else this.scenarios.set(`${regionCode}|${date}`, scenario);
  }
  listScenarios() {
    return { default: this.fallback, overrides: Object.fromEntries(this.scenarios) };
  }
  reset(): void {
    this.scenarios.clear();
    this.fallback = 'clear';
  }
  private pick(regionCode: string, date: string): WeatherScenario {
    return (
      this.scenarios.get(`${regionCode}|${date}`) ??
      this.scenarios.get(`${regionCode}|*`) ??
      this.scenarios.get(`*|${date}`) ??
      (date > addDays(todayKst(), 10) ? 'no_forecast' : this.fallback)
    );
  }
  async forecast(regionCode: string, date: string): Promise<Forecast> {
    const s = this.pick(regionCode, date);
    if (s === 'fail') throw new Error('weather provider unavailable (simulated)');
    if (s === 'no_forecast') return { available: false, rain: false, rainFromMinute: null, summary: '아직 예보가 없어요' };
    if (s === 'rain') return { available: true, rain: true, rainFromMinute: 12 * 60, summary: '12시부터 비 예보' };
    return { available: true, rain: false, rainFromMinute: null, summary: '맑음' };
  }
}
