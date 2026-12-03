import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/errors.js';
import { GateError } from '../gates/GateError.js';

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', message: '요청한 경로가 없습니다' });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof GateError) {
    res.status(409).json(err.toJSON());
    return;
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const i of err.issues) fields[i.path.join('.') || '_'] = i.message;
    res.status(400).json({ code: 'VALIDATION', message: '입력값을 확인해 주세요', fields });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
    return;
  }
  // 2차 R2-12: 일괄 등록 파일이 크기 제한(2MB)을 넘으면 413
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', message: '파일이 너무 커요. 2MB 이하로 나누어 올려 주세요' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ code: 'VALIDATION', message: '요청 본문 형식이 올바르지 않습니다' });
    return;
  }
  // 예기치 않은 오류: 내부 내용을 노출하지 않는다.
  console.error('[error]', err);
  res.status(500).json({ code: 'INTERNAL', message: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요' });
};
