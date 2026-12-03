/** 2차 R2-8 (FR-281, FR-282): snow·mixed 시나리오 추가. 1차 rain·rainFromMinute는 그대로 채워 호출부를 바꾸지 않는다. */
export type WeatherScenario = 'clear' | 'rain' | 'snow' | 'mixed' | 'no_forecast' | 'fail';
export type PrecipType = 'none' | 'rain' | 'snow' | 'mixed';
export type PrecipPart = 'am' | 'pm' | 'allday';
export interface Forecast {
  available: boolean;
  /** 1차 의미 확장: 비 또는 눈(precipType ≠ none) */
  rain: boolean;
  /** 비·눈이 시작되는 시각(분). 하루 종일이면 0 */
  rainFromMinute: number | null;
  summary: string;
  precipType?: PrecipType;
  precipFromMinute?: number | null;
  /** 중기예보처럼 오전/오후 단위만 알 때 */
  part?: PrecipPart | null;
}
export interface WeatherProvider {
  name: string;
  forecast(regionCode: string, date: string): Promise<Forecast>;
}

export const PRECIP_LABEL: Record<Exclude<PrecipType, 'none'>, string> = { rain: '비', snow: '눈', mixed: '비 또는 눈' };
