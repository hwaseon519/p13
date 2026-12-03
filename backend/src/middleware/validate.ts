import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

export function validate(schemas: { body?: ZodTypeAny; params?: ZodTypeAny; query?: ZodTypeAny }): RequestHandler {
  return (req, _res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) req.params = schemas.params.parse(req.params);
      if (schemas.query) (req as any).validQuery = schemas.query.parse(req.query);
      next();
    } catch (e) {
      next(e);
    }
  };
}

/** async 라우트 오류를 오류 미들웨어로 넘긴다. */
export const ah =
  (fn: (req: any, res: any, next: any) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };
