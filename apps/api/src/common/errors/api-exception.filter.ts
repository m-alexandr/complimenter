import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { ApiError } from './api-error';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiException');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof ApiError) {
      return res.status(exception.status).json(exception.toJSON());
    }
    if (exception instanceof ZodError) {
      const err = ApiError.validation('Ошибка валидации', {
        issues: exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return res.status(err.status).json(err.toJSON());
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message = typeof body === 'string' ? body : (body as { message?: unknown }).message;
      const code = status === 401 ? 'unauthorized' : status === 403 ? 'forbidden'
        : status === 404 ? 'not_found' : status === 429 ? 'rate_limited' : 'validation_error';
      return res.status(status).json({
        error: { code, message: Array.isArray(message) ? message.join('; ') : String(message ?? exception.message) },
      });
    }

    const message = exception instanceof Error ? exception.message : 'Internal error';
    this.logger.error(message, exception instanceof Error ? exception.stack : undefined);
    return res.status(500).json({ error: { code: 'internal_error', message: 'Внутренняя ошибка сервера' } });
  }
}
