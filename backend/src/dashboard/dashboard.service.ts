import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { RecurringService, nextOccurrence } from '../recurring/recurring.service';
import { InvestmentsService } from '../investments/investments.service';
import { CacheService } from '../common/cache/cache.service';
import { rollUpCategorySpending } from '../common/category-hierarchy';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export type ChartPeriod = '7_days' | 'this_month' | '3_months' | '6_months' | '1_year';

const CHART_PERIOD_LABELS: Record<ChartPeriod, string> = {
  '7_days': '7 Hari',
  this_month: 'Bulan Ini',
  '3_months': '3 Bulan',
  '6_months': '6 Bulan',
  '1_year': '1 Tahun',
};

function resolveChartRange(period: ChartPeriod) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const monthStart = new Date(Date.UTC(y, m, 1));
  const nextMonth = new Date(Date.UTC(y, m + 1, 1));

  switch (period) {
    case '7_days':
      return { start: new Date(Date.UTC(y, m, d - 6)), end: new Date(Date.UTC(y, m, d + 1)), daily: true };
    case 'this_month':
      return { start: monthStart, end: nextMonth, daily: true };
    case '3_months':
      return { start: new Date(Date.UTC(y, m - 2, 1)), end: nextMonth, daily: false };
    case '1_year':
      return { start: new Date(Date.UTC(y, m - 11, 1)), end: nextMonth, daily: false };
    case '6_months':
    default:
      return { start: new Date(Date.UTC(y, m - 5, 1)), end: nextMonth, daily: false };
  }
}

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private accounts: AccountsService,
    private recurring: RecurringService,
    private investments: InvestmentsService,
    private cache: CacheService,
  ) {}

  /**
   * Cached for 30s per (user, period). The cache key embeds the user's
   * mutation epoch, so any successful write bumps it and the next read is
   * fresh — stale data never outlives a write.
   */
  async getDashboard(userId: string, period: ChartPeriod = 'this_month') {
    return this.cache.getOrSet(
      this.cache.userKey('dashboard', userId, period),
      30_000,
      () => this.buildDashboard(userId, period),
    );
  }

  /**
   * Aggregates the dashboard payload. Queries are deliberately few and the
   * relation lookups (account/category names) are joined in memory from data
   * already fetched — on a remote database every extra query costs a full
   * round trip, and Prisma issues a separate query per included relation.
   */
  private async buildDashboard(userId: string, period: ChartPeriod) {
    // Execute due recurring schedules first so aggregates are fresh.
    await this.recurring.runDue(userId);

    const now = new Date();
    const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const chart = resolveChartRange(period);
    // The flow query must cover both the selected chart window and this month
    // (which still drives the summary cards and category breakdown).
    const flowStart = chart.start < monthStart ? chart.start : monthStart;

    const [
      accounts,
      flowRows,
      expenseRows,
      categories,
      budgets,
      savingGoals,
      upcomingRecurrings,
      upcomingDebts,
      recent,
      investmentSummary,
    ] = await Promise.all([
      // includeArchived: recent transactions may reference an archived account,
      // and we need its name for the label (totalBalance filters it out below).
      this.accounts.findAll(userId, true),
      // One query for both the chart window and this month's income/expense.
      this.prisma.db.$queryRaw<{ day: string; type: string; total: bigint }[]>`
        SELECT to_char(date, 'YYYY-MM-DD') AS day, type::text AS type, SUM(amount) AS total
        FROM "Transaction"
        WHERE "userId" = ${userId} AND status = 'completed' AND date >= ${flowStart}
        GROUP BY 1, 2 ORDER BY 1`,
      this.prisma.db.transaction.groupBy({
        by: ['categoryId'],
        where: {
          userId,
          type: 'expense',
          status: 'completed',
          date: { gte: monthStart, lt: nextMonth },
          categoryId: { not: null },
        },
        _sum: { amount: true },
      }),
      // Serves both the expense breakdown and the budget rows (no per-relation query).
      this.prisma.db.category.findMany({
        where: { userId },
        select: { id: true, name: true, icon: true, color: true, parentId: true },
      }),
      this.prisma.db.budget.findMany({ where: { userId, period: monthKey }, take: 4 }),
      this.prisma.db.savingGoal.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, take: 2 }),
      this.prisma.db.recurring.findMany({
        where: { userId, isActive: true },
        orderBy: { dayOfMonth: 'asc' },
        take: 4,
      }),
      this.prisma.db.debt.findMany({
        where: { userId, status: { not: 'paid' } },
        orderBy: { dueDate: 'asc' },
        take: 4,
      }),
      this.prisma.db.transaction.findMany({
        where: { userId },
        orderBy: { date: 'desc' },
        take: 6,
      }),
      this.investments.summary(userId),
    ]);

    const byDayType = (day: string, type: string) =>
      Number(flowRows.find((r) => r.day === day && r.type === type)?.total ?? 0);

    const sumInRange = (from: Date, to: Date, type: string) => {
      const fromKey = from.toISOString().slice(0, 10);
      const toKey = to.toISOString().slice(0, 10);
      return flowRows
        .filter((r) => r.type === type && r.day >= fromKey && r.day < toKey)
        .reduce((sum, r) => sum + Number(r.total), 0);
    };

    // totalBalance = sum of currentBalance across non-credit-card, non-archived accounts
    const totalBalance =
      accounts
        .filter((a) => a.type !== 'credit_card' && !a.isArchived)
        .reduce((sum, a) => sum + a.currentBalance, 0) + investmentSummary.totalValue;

    const totalIncome = sumInRange(monthStart, nextMonth, 'income');
    const totalExpense = sumInRange(monthStart, nextMonth, 'expense');

    const cashFlowOverview: { month: string; income: number; expense: number; net: number }[] = [];
    if (chart.daily) {
      const cursor = new Date(chart.start);
      while (cursor < chart.end) {
        const key = cursor.toISOString().slice(0, 10);
        const income = byDayType(key, 'income');
        const expense = byDayType(key, 'expense');
        cashFlowOverview.push({
          month: `${cursor.getUTCDate()} ${MONTH_NAMES[cursor.getUTCMonth()]}`,
          income,
          expense,
          net: income - expense,
        });
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    } else {
      const cursor = new Date(Date.UTC(chart.start.getUTCFullYear(), chart.start.getUTCMonth(), 1));
      while (cursor < chart.end) {
        const rangeStart = cursor > chart.start ? cursor : chart.start;
        const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
        const rangeEnd = monthEnd < chart.end ? monthEnd : chart.end;
        const income = sumInRange(rangeStart, rangeEnd, 'income');
        const expense = sumInRange(rangeStart, rangeEnd, 'expense');
        cashFlowOverview.push({
          month: `${MONTH_NAMES[cursor.getUTCMonth()]} ${String(cursor.getUTCFullYear()).slice(2)}`,
          income,
          expense,
          net: income - expense,
        });
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
    }

    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));

    // Expense by category this month
    const directSpentByCategory = new Map(
      expenseRows.map((r) => [r.categoryId as string, r._sum.amount ?? 0]),
    );
    // Budget rows include spending from descendant categories.
    const spentByBudgetCategory = rollUpCategorySpending(directSpentByCategory, categories);
    const totalCatExpense = [...directSpentByCategory.values()].reduce((s, v) => s + v, 0) || 1;
    const expenseByCategory = [...directSpentByCategory.entries()]
      .map(([categoryId, amount]) => {
        const category = categoryById.get(categoryId);
        return {
          categoryId,
          categoryName: category?.name ?? 'Tanpa kategori',
          color: category?.color ?? '#71717a',
          amount,
          percentage: Math.round((amount / totalCatExpense) * 100),
        };
      })
      .sort((a, b) => b.amount - a.amount);

    // Budget rows with spent from this month's category totals
    const budgetsDto = budgets
      .map((b) => {
        const category = categoryById.get(b.categoryId);
        if (!category) return null; // category deleted — skip rather than render a broken row
        const spent = spentByBudgetCategory.get(b.categoryId) ?? 0;
        return {
          id: b.id,
          categoryId: b.categoryId,
          categoryName: category.name,
          categoryIcon: category.icon,
          categoryColor: category.color,
          period: b.period,
          amount: b.amount,
          spent,
          remaining: b.amount - spent,
          percentage: b.amount > 0 ? Math.round((spent / b.amount) * 1000) / 10 : 0,
          isRollover: b.isRollover,
        };
      })
      .filter((b) => b !== null);

    const upcomingItems = [
      ...upcomingRecurrings.map((r) => ({
        id: r.id,
        type: 'recurring' as const,
        title: r.name,
        amount: r.amount,
        dueDate: nextOccurrence(r),
        subtitle: `Setiap ${r.dayOfMonth ? `tanggal ${r.dayOfMonth}` : 'periode'}`,
        isExpense: r.type === 'expense',
      })),
      ...upcomingDebts
        .filter((d) => d.dueDate)
        .map((d) => ({
          id: d.id,
          type: d.type === 'debt' ? ('debt_due' as const) : ('receivable_due' as const),
          title: `${d.type === 'debt' ? 'Hutang ke' : 'Piutang dari'} ${d.personName}`,
          amount: d.remainingAmount,
          dueDate: d.dueDate as Date,
          subtitle: d.description || 'Jatuh tempo',
          isExpense: d.type === 'debt',
        })),
    ]
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
      .slice(0, 4);

    return {
      totalBalance,
      investmentSummary,
      totalIncome,
      totalExpense,
      cashFlow: totalIncome - totalExpense,
      chartPeriod: CHART_PERIOD_LABELS[period],
      chartGranularity: chart.daily ? 'daily' : 'monthly',
      cashFlowOverview,
      expenseByCategory,
      budgets: budgetsDto,
      savingGoals,
      upcomingItems,
      recentTransactions: recent.map((t) => {
        const category = t.categoryId ? categoryById.get(t.categoryId) : undefined;
        return {
          id: t.id,
          type: t.type,
          amount: t.amount,
          date: t.date,
          accountId: t.accountId,
          accountName: accountNameById.get(t.accountId),
          toAccountId: t.toAccountId,
          toAccountName: t.toAccountId ? accountNameById.get(t.toAccountId) : undefined,
          categoryId: t.categoryId,
          categoryName: category?.name,
          categoryIcon: category?.icon,
          categoryColor: category?.color,
          description: t.description,
          merchant: t.merchant,
          tags: t.tags,
          notes: t.notes,
          status: t.status,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        };
      }),
    };
  }
}
