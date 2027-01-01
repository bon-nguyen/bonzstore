import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    const isObjectResponse =
      typeof exceptionResponse === 'object' && exceptionResponse !== null;

    const message =
      isObjectResponse && 'message' in exceptionResponse
        ? (exceptionResponse as { message: string | string[] }).message
        : exception instanceof Error
          ? exception.message
          : 'Internal server error';

    const code =
      isObjectResponse &&
      'code' in exceptionResponse &&
      typeof (exceptionResponse as { code?: unknown }).code === 'string'
        ? (exceptionResponse as { code: string }).code
        : undefined;

    const security =
      isObjectResponse &&
      'security' in exceptionResponse &&
      typeof (exceptionResponse as { security?: unknown }).security === 'object'
        ? (exceptionResponse as {
            security: Record<string, unknown>;
          }).security
        : undefined;

    const retryAfterSeconds =
      security && typeof security.retryAfterSeconds === 'number'
        ? security.retryAfterSeconds
        : undefined;

    if (retryAfterSeconds && retryAfterSeconds > 0) {
      response.setHeader('Retry-After', String(Math.ceil(retryAfterSeconds)));
    }

    if (status >= 500) {
      this.logger.error(
        `[${request.method}] ${request.url} - ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      message,
      ...(code ? { code } : {}),
      ...(security ? { security } : {}),
    });
  }
}
