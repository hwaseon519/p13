export type WeatherScenario = 'clear' | 'rain' | 'no_forecast' | 'fail';
export interface Forecast {
  available: boolean;
  rain: boolean;
  /** 비가 시작되는 시각(분). 하루 종일이면 0 */
  rainFromMinute: number | null;
  summary: string;
}
export interface WeatherProvider {
  name: string;
  forecast(regionCode: string, date: string): Promise<Forecast>;
}
