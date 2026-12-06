import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { AccountsModule } from '../accounts/accounts.module';
import { RecurringModule } from '../recurring/recurring.module';
import { InvestmentsModule } from '../investments/investments.module';

@Module({
  imports: [AccountsModule, RecurringModule, InvestmentsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
