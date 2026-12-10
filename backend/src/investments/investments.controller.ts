import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { InvestmentsService } from './investments.service';
import {
  CreateInvestmentHoldingDto,
  CreateInvestmentTransactionDto,
  CreateInvestmentValuationDto,
  UpdateInvestmentHoldingDto,
} from './dto/investment.dto';

@UseGuards(JwtAuthGuard)
@Controller('investments')
export class InvestmentsController {
  constructor(private investments: InvestmentsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('includeArchived') includeArchived?: string) {
    return this.investments.findAll(user.userId, includeArchived === 'true');
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.investments.summary(user.userId);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.investments.findOne(user.userId, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateInvestmentHoldingDto) {
    return this.investments.create(user.userId, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateInvestmentHoldingDto,
  ) {
    return this.investments.update(user.userId, id, dto);
  }

  @Post(':id/transactions')
  addTransaction(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateInvestmentTransactionDto,
  ) {
    return this.investments.addTransaction(user.userId, id, dto);
  }

  @Post(':id/valuations')
  addValuation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateInvestmentValuationDto,
  ) {
    return this.investments.addValuation(user.userId, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.investments.remove(user.userId, id);
  }
}
