import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Privileged Prisma client used ONLY by the auth flow.
 *
 * Login/registration cannot work under RLS: the app looks a user up by email
 * before it knows their id, and a new user does not exist yet when the insert
 * runs (the `User` policy requires `id = current_user_id()`). Both operations
 * therefore need to bypass row level security.
 *
 * Everything else must use `PrismaService.db` (RLS-enforced). Keep this class
 * out of feature services so a privileged connection cannot leak into normal
 * data access.
 */
@Injectable()
export class AuthPrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthPrismaService.name);

  constructor() {
    super({
      datasourceUrl:
        process.env.AUTH_DATABASE_URL ??
        process.env.DIRECT_DATABASE_URL ??
        process.env.DATABASE_URL,
    });
  }

  async onModuleInit() {
    await this.$connect();
    const [{ role }] = await this.$queryRaw<{ role: string }[]>`SELECT current_user AS role`;
    this.logger.log(`Auth connection role: ${role}`);
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
