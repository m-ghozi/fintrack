import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { CacheModule } from './common/cache/cache.module';
import { CacheBumpInterceptor } from './common/interceptors/cache-bump.interceptor';
import { DbContextInterceptor } from './common/interceptors/db-context.interceptor';
import { AuthModule } from './auth/auth.module';
import { AccountsModule } from './accounts/accounts.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { BudgetsModule } from './budgets/budgets.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { SavingsModule } from './savings/savings.module';
import { DebtsModule } from './debts/debts.module';
import { RecurringModule } from './recurring/recurring.module';
import { ReportsModule } from './reports/reports.module';
import { InvestmentsModule } from './investments/investments.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    CacheModule,
    // Global rate limit: 120 requests / minute / IP. The login endpoint sets a
    // stricter per-route limit in auth.controller.ts.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    AccountsModule,
    CategoriesModule,
    TransactionsModule,
    BudgetsModule,
    DashboardModule,
    SavingsModule,
    DebtsModule,
    RecurringModule,
    ReportsModule,
    InvestmentsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Must run before the handler so every service query sees app.user_id.
    { provide: APP_INTERCEPTOR, useClass: DbContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: CacheBumpInterceptor },
  ],
})
export class AppModule {}
