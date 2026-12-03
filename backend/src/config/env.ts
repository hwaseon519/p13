import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(9533),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET는 16자 이상이어야 합니다'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:9513'),
  COOKIE_SECURE: bool,
  AI_PROVIDER: z.enum(['rule', 'claude']).default('rule'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  ROUTING_PROVIDER: z.enum(['estimate', 'kakao']).default('estimate'),
  KAKAO_REST_KEY: z.string().optional(),
  WEATHER_PROVIDER: z.enum(['simulator', 'kma']).default('simulator'),
  /** 2차 R2-8: 공공데이터포털 기상청 단기·중기예보 인증키. 없으면 시뮬레이터로 대체한다. */
  KMA_SERVICE_KEY: z.string().optional(),
  /** 2차 R2-6: 관광정보(TourAPI) 인증키. 데이터 준비 스크립트에서만 쓴다. */
  TOURAPI_KEY: z.string().optional(),
  BOOKING_PROVIDER: z.enum(['simulator']).default('simulator'),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
  SCHEDULER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  SIMULATOR_CONTROL: bool,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`환경 변수 오류\n${issues}`);
}

export const config = {
  ...parsed.data,
  allowedOrigins: parsed.data.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
};
export type Config = typeof config;
