import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import { Observable, TimeoutError, catchError, throwError, timeout } from 'rxjs';

const LONG_RUNNING_PATH_PATTERNS = [
  '/order-videos/youtube/sync',
  '/order-videos/clips/',
  '/scan-ocr',
];

@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest<{ url?: string }>();
    const url = req?.url || '';
    const isLongRunning = LONG_RUNNING_PATH_PATTERNS.some((pattern) =>
      url.includes(pattern),
    );
    const timeoutMs = isLongRunning ? 180_000 : 15_000;

    return next.handle().pipe(
      timeout(timeoutMs),
      catchError((err) => {
        if (err instanceof TimeoutError) {
          return throwError(
            () => new RequestTimeoutException('Yêu cầu quá thời gian xử lý'),
          );
        }
        return throwError(() => err);
      }),
    );
  }
}
