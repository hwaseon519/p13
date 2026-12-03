export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
export class NotFoundError extends HttpError {
  constructor(message = '대상을 찾을 수 없습니다') {
    super(404, 'NOT_FOUND', message);
  }
}
export class ForbiddenError extends HttpError {
  constructor(message = '권한이 없습니다') {
    super(403, 'FORBIDDEN', message);
  }
}
export class UnauthorizedError extends HttpError {
  constructor(message = '로그인이 필요합니다') {
    super(401, 'UNAUTHORIZED', message);
  }
}
export class ConflictError extends HttpError {
  constructor(code: string, message: string, extra: Record<string, unknown> = {}) {
    super(409, code, message, extra);
  }
}
export class ValidationError extends HttpError {
  constructor(message: string, fields: Record<string, string> = {}) {
    super(400, 'VALIDATION', message, { fields });
  }
}
