export type ApiErrorCode =
  | 'unauthorized' | 'forbidden' | 'not_found' | 'validation_error'
  | 'rate_limited' | 'conflict' | 'payload_too_large' | 'internal_error';

const STATUS: Record<ApiErrorCode, number> = {
  unauthorized: 401, forbidden: 403, not_found: 404, validation_error: 422,
  rate_limited: 429, conflict: 409, payload_too_large: 413, internal_error: 500,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }

  toJSON() {
    return { error: { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) } };
  }

  static unauthorized(msg = 'Требуется авторизация') { return new ApiError('unauthorized', msg); }
  static forbidden(msg = 'Нет доступа') { return new ApiError('forbidden', msg); }
  static notFound(msg = 'Не найдено') { return new ApiError('not_found', msg); }
  static validation(msg: string, details?: Record<string, unknown>) { return new ApiError('validation_error', msg, details); }
  static rateLimited(msg = 'Слишком много запросов') { return new ApiError('rate_limited', msg); }
  static conflict(msg: string) { return new ApiError('conflict', msg); }
}
