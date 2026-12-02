import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { defer, defaultIfEmpty, from, lastValueFrom, Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Opens the per-request database context.
 *
 * Guards run before interceptors, so by the time this executes an authenticated
 * request already carries `request.user`. We then run the whole handler inside
 * `PrismaService.runAsUser`, which sets `app.user_id` for the transaction — the
 * value every RLS policy compares against. Requests without a user (login,
 * register) pass through unchanged.
 *
 * `next.handle()` is deferred on purpose: Nest resolves the handler chain when
 * the observable is created, and doing that before entering `runAsUser` would
 * execute the controller (and its queries) outside the async context, making
 * `prisma.db` fall back to the unscoped client.
 */
@Injectable()
export class DbContextInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest();
    const userId: string | undefined = request.user?.userId ?? request.user?.id;
    if (!userId) return next.handle();

    return from(
      this.prisma.runAsUser(userId, () =>
        // defaultIfEmpty keeps 204/empty handlers from failing through lastValueFrom.
        lastValueFrom(defer(() => next.handle()).pipe(defaultIfEmpty(undefined))),
      ),
    );
  }
}
