import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Client usable from inside `runAsUser`: the transaction client plus the
 * `$transaction` helper. Prisma's `TransactionClient` intentionally omits
 * `$transaction` because transactions cannot be nested, so we widen the type
 * here — the scoped proxy below makes nested calls reuse the active
 * transaction instead of opening a second one.
 */
export type Db = Prisma.TransactionClient & { $transaction: PrismaClient['$transaction'] };

/** Request transactions can be long-ish (dashboard fans out several queries). */
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 };

/**
 * Prisma client for runtime data access.
 *
 * Two things happen here that the Supabase RLS setup requires:
 *
 * 1. The connection string comes from `APP_DATABASE_URL`, i.e. the restricted
 *    `fintrack_app` role. If we connected as the table owner, Postgres would
 *    bypass every policy and the RLS layer would be pure decoration.
 * 2. Every authenticated request runs inside a transaction that first does
 *    `set_config('app.user_id', <id>, true)`, which is what
 *    `private.current_user_id()` reads. The `true` (local) flag is essential:
 *    plain `SET` would leak the user id to the next request that reuses the
 *    pooled connection.
 *
 * Queries must go through `this.prisma.db` (not a client field) so they join
 * the request transaction. `db` falls back to the root client when no user
 * context is active (public endpoints, scripts).
 *
 * NOTE: this class deliberately *wraps* PrismaClient instead of extending it.
 * `new PrismaClient()` returns a Proxy, so a subclass getter would run with
 * `this` bound to the proxy target, which has no model delegates (`user`,
 * `account`, ...). Holding the client keeps `db` pointing at a real client.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private static readonly context = new AsyncLocalStorage<Db>();
  private readonly logger = new Logger(PrismaService.name);
  private readonly client: PrismaClient;

  constructor() {
    const url = process.env.APP_DATABASE_URL;
    // No APP_DATABASE_URL (local dev without the fintrack_app role) → Prisma
    // falls back to DATABASE_URL from the schema.
    this.client = new PrismaClient(url ? { datasourceUrl: url } : undefined);
  }

  /** The RLS-scoped client for the current request, or the root client. */
  get db(): Db {
    return PrismaService.context.getStore() ?? this.client;
  }

  /**
   * Runs `fn` with `app.user_id` set for the duration of one transaction.
   * Nested calls (a service calling another service) reuse the outer
   * transaction, because Prisma does not support nested transactions and the
   * user context is already correct.
   */
  async runAsUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    if (PrismaService.context.getStore()) return fn();

    return this.client.$transaction(async (tx) => {
      // $queryRaw (not $executeRaw) because the statement returns a row.
      // The trailing `true` scopes the setting to this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
      return PrismaService.context.run(this.scoped(tx), fn);
    }, TX_OPTIONS);
  }

  /**
   * Wraps a transaction client so that `$transaction` inside the request
   * behaves: an array batch runs on the same transaction and a callback gets
   * the already-scoped client. Prisma throws on genuinely nested transactions,
   * which is why this shim exists.
   */
  private scoped(tx: Prisma.TransactionClient): Db {
    const scoped = new Proxy(tx, {
      get(target, prop) {
        if (prop === '$transaction') {
          const txLike = ((arg: unknown) =>
            typeof arg === 'function'
              ? (arg as (client: Db) => unknown)(scoped as unknown as Db)
              : Promise.all(arg as Promise<unknown>[])) as Db['$transaction'];
          return txLike;
        }
        const value = Reflect.get(target, prop);
        // Delegate objects stay as-is; bind methods to the real client so the
        // proxy does not confuse Prisma's internal `this` handling.
        return typeof value === 'function'
          ? (value as (...a: unknown[]) => unknown).bind(target)
          : value;
      },
    });
    return scoped as unknown as Db;
  }

  async onModuleInit() {
    await this.client.$connect();
    // Log the effective role and shout if it bypasses RLS: connecting as the
    // table owner (or a BYPASSRLS role) makes every policy inert.
    const [info] = await this.client.$queryRaw<
      { role: string; owned: bigint; bypasses_rls: boolean }[]
    >`
      SELECT current_user AS role,
             (SELECT count(*) FROM pg_tables
               WHERE schemaname = 'public' AND tableowner = current_user) AS owned,
             coalesce((SELECT rolbypassrls FROM pg_roles
                        WHERE rolname = current_user), false) AS bypasses_rls
    `;
    this.logger.log(`Database connection role: ${info.role}`);
    if (Number(info.owned) > 0 || info.bypasses_rls) {
      this.logger.warn(
        `Role "${info.role}" bypasses RLS (owns ${info.owned} public table(s)` +
          `${info.bypasses_rls ? ', BYPASSRLS' : ''}) — row level security is NOT enforced`,
      );
    }
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
