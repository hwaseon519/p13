import { config } from '../config/env.js';
import type { RecommendationEngine } from './recommendation/types.js';
import type { RoutingProvider } from './routing/types.js';
import type { WeatherProvider } from './weather/types.js';
import type { BookingProvider } from './booking/types.js';
import type { PushProvider } from './push/types.js';
import { RuleEngine } from './recommendation/rule.js';
import { ClaudeEngine } from './recommendation/claude.js';
import { EstimateRouting } from './routing/estimate.js';
import { KakaoRouting } from './routing/kakao.js';
import { WeatherSimulator } from './weather/simulator.js';
import { KmaWeather } from './weather/kma.js';
import { BookingSimulator } from './booking/simulator.js';
import { WebPushProvider } from './push/webpush.js';

interface Adapters {
  recommendation: RecommendationEngine;
  routing: RoutingProvider;
  weather: WeatherProvider;
  booking: BookingProvider;
  push: PushProvider;
}

export const weatherSimulator = new WeatherSimulator();
export const bookingSimulator = new BookingSimulator();

function build(): Adapters {
  const recommendation: RecommendationEngine =
    config.AI_PROVIDER === 'claude' && config.ANTHROPIC_API_KEY
      ? new ClaudeEngine(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL)
      : new RuleEngine();
  const routing: RoutingProvider =
    config.ROUTING_PROVIDER === 'kakao' && config.KAKAO_REST_KEY ? new KakaoRouting(config.KAKAO_REST_KEY) : new EstimateRouting();
  return {
    recommendation,
    routing,
    // 2차 R2-8 (FR-281): 키가 있을 때만 기상청, 아니면 1차 시뮬레이터
    weather: config.WEATHER_PROVIDER === 'kma' && config.KMA_SERVICE_KEY ? new KmaWeather(config.KMA_SERVICE_KEY) : weatherSimulator,
    booking: bookingSimulator,
    push: new WebPushProvider(config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY, config.VAPID_SUBJECT),
  };
}

const adapters: Adapters = build();

export const getAdapter = <K extends keyof Adapters>(k: K): Adapters[K] => adapters[k];
/** 테스트에서 어댑터를 바꾼다 */
export const setAdapter = <K extends keyof Adapters>(k: K, v: Adapters[K]): void => {
  adapters[k] = v;
};
export const resetAdapters = (): void => {
  Object.assign(adapters, build());
  weatherSimulator.reset();
  bookingSimulator.reset();
};
