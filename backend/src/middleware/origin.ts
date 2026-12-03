import type { RequestHandler } from 'express';
import { config } from '../config/env.js';

/** R3: 상태를 바꾸는 요청은 Origin을 허용 목록과 비교한다. */
export const checkOrigin: RequestHandler = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) {
    // 브라우저 밖의 호출(서버 간, 테스트)은 Origin이 없다. 쿠키 기반 CSRF는 브라우저가 Origin을 붙이므로 막힌다.
    return next();
  }
  if (config.allowedOrigins.includes(origin)) return next();
  res.status(403).json({ code: 'FORBIDDEN_ORIGIN', message: '허용되지 않은 출처의 요청입니다' });
};
