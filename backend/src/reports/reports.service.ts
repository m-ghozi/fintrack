import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { InvestmentsService } from '../investments/investments.service';
import { CacheService } from '../common/cache/cache.service';

type Period = 'this_month' | '3_months' | '6_months' | 'this_year' | 'custom';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function resolveRange(period: Period, startDate?: string, endDate?: string) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  switch (period) {
    case 'this_month':
      return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
    case '3_months':
      return { start: new Date(Date.UTC(y, m - 2, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
    case '6_months':
      return { start: new Date(Date.UTC(y, m - 5, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
    case 'this_year':
      return { start: new Date(Date.UTC(y, 0, 1)), end: new Date(Date.UTC(y + 1, 0, 1)) };
    case 'custom':
    default:
      return {
        start: startDate ? new Date(startDate) : new Date(Date.UTC(y, m, 1)),
        end: endDate ? new Date(endDate) : new Date(Date.UTC(y, m + 1, 1)),
      };
  }
}

@Injectable()
export class ReportsService {
  constructor(
    private prisma: PrismaService,
    private accounts: AccountsService,
    private investments: InvestmentsService,
    private cache: CacheService,
  ) {}

  /** Cached for 30s; invalidated by the user's mutation epoch on any write. */
  async summary(userId: string, period: Period, startDate?: string, endDate?: string) {
    return this.cache.getOrSet(
      this.cache.userKey('reports', userId, period, startDate ?? '', endDate ?? ''),
      30_000,
      () => this.buildSummary(userId, period, startDate, endDate),
    );
  }

  private async buildSummary(userId: string, period: Period, startDate?: string, endDate?: string) {
    const { start, end } = resolveRange(period, startDate, endDate);

    // Cash flow history is independent of the groupBy results — run it in the
    // same batch instead of a sequential tail query after Promise.all.
    const rangeDays = (end.getTime() - start.getTime()) / 86400000;
    const cashFlowHistoryPromise =
      rangeDays <= 62
        ? this.dailyCashFlow(userId, start, end)
        : this.monthlyCashFlow(userId, start, end);

    const [typeSums, catRows, accounts, activeDebts, allCategories, cashFlowHistory, investmentSummary] =
      await Promise.all([
        this.prisma.db.transaction.groupBy({
          by: ['type'],
          where: { userId, status: 'completed', date: { gte: start, lt: end } },
          _sum: { amount: true },
        }),
        this.prisma.db.transaction.groupBy({
          by: ['type', 'categoryId'],
          where: {
            userId,
            status: 'completed',
            categoryId: { not: null },
            date: { gte: start, lt: end },
          },
          _sum: { amount: true },
        }),
        this.accounts.findAll(userId, true), // includeArchived: net worth counts everything
        // Only the fields used below — skip loading full debt rows.
        this.prisma.db.debt.findMany({
          where: { userId, status: { not: 'paid' } },
          select: { type: true, personName: true, remainingAmount: true },
        }),
        // All of the user's categories (small set) fetched in parallel; we keep
        // the ones referenced by the breakdown below.
        this.prisma.db.category.findMany({
          where: { userId },
          select: { id: true, name: true, color: true },
        }),
        cashFlowHistoryPromise,
        this.investments.summary(userId),
      ]);

    const sumOf = (type: string) =>
      typeSums.find((r) => r.type === type)?._sum.amount ?? 0;
    const totalIncome = sumOf('income');
    const totalExpense = sumOf('expense');

    const catIds = new Set(catRows.map((r) => r.categoryId as string));
    const catById = new Map(
      allCategories.filter((c) => catIds.has(c.id)).map((c) => [c.id, c]),
    );

    const buildBreakdown = (type: 'income' | 'expense') => {
      const rows = catRows.filter((r) => r.type === type);
      const total = rows.reduce((s, r) => s + (r._sum.amount ?? 0), 0) || 1;
      return rows
        .map((r) => {
          const cat = catById.get(r.categoryId as string);
          const amount = r._sum.amount ?? 0;
          return {
            categoryId: r.categoryId as string,
            categoryName: cat?.name ?? 'Tanpa kategori',
            color: cat?.color ?? '#71717a',
            amount,
            percentage: Math.round((amount / total) * 1000) / 10,
          };
        })
        .sort((a, b) => b.amount - a.amount);
    };

    // Cash flow history was computed in the parallel batch above.

    // Net worth: assets = non-credit-card balances; liabilities = credit-card
    // (negative) balances + outstanding debts I owe.
    const assets = accounts.filter((a) => a.type !== 'credit_card');
    const creditCards = accounts.filter((a) => a.type === 'credit_card');
    const ccDebt = creditCards.reduce((s, a) => s + Math.max(-a.currentBalance, 0), 0);
    const outstandingDebt = activeDebts
      .filter((d) => d.type === 'debt')
      .reduce((s, d) => s + d.remainingAmount, 0);
    const receivables = activeDebts
      .filter((d) => d.type === 'receivable')
      .reduce((s, d) => s + d.remainingAmount, 0);
    const totalAssets =
      assets.reduce((s, a) => s + Math.max(a.currentBalance, 0), 0) +
      receivables +
      investmentSummary.totalValue;
    const totalLiabilities = ccDebt + outstandingDebt;

    const assetsBreakdown = [
      ...assets
        .filter((a) => a.currentBalance > 0)
        .map((a) => ({ category: a.name, amount: a.currentBalance })),
      ...investmentSummary.items
        .filter((item) => item.value > 0)
        .map((item) => ({ category: `Investasi: ${item.name}`, amount: item.value })),
      { category: 'Piutang', amount: receivables },
    ].filter((row) => row.amount > 0);

    const liabilitiesBreakdown = [
      ...creditCards
        .filter((a) => a.currentBalance < 0)
        .map((a) => ({ category: a.name, amount: Math.abs(a.currentBalance) })),
      ...activeDebts
        .filter((d) => d.type === 'debt' && d.remainingAmount > 0)
        .map((d) => ({ category: d.personName, amount: d.remainingAmount })),
    ];

    return {
      period,
      totalIncome,
      totalExpense,
      netCashFlow: totalIncome - totalExpense,
      savingsRate:
        totalIncome > 0
          ? Math.round(((totalIncome - totalExpense) / totalIncome) * 1000) / 10
          : 0,
      cashFlowHistory,
      expenseByCategory: buildBreakdown('expense'),
      incomeByCategory: buildBreakdown('income'),
      netWorth: {
        totalAssets,
        totalLiabilities,
        netWorth: totalAssets - totalLiabilities,
        assetsBreakdown,
        liabilitiesBreakdown,
      },
    };
  }

  private async monthlyCashFlow(userId: string, start: Date, end: Date) {
    const rows = await this.prisma.db.$queryRaw<{ month: string; type: string; total: bigint }[]>`
      SELECT to_char(date, 'YYYY-MM') AS month, type::text AS type, SUM(amount) AS total
      FROM "Transaction"
      WHERE "userId" = ${userId} AND status = 'completed' AND date >= ${start} AND date < ${end}
      GROUP BY 1, 2 ORDER BY 1`;

    const history: { month: string; income: number; expense: number; net: number }[] = [];
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    while (cursor < end) {
      const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      const income = Number(rows.find((r) => r.month === key && r.type === 'income')?.total ?? 0);
      const expense = Number(rows.find((r) => r.month === key && r.type === 'expense')?.total ?? 0);
      history.push({
        month: `${MONTH_SHORT[cursor.getUTCMonth()]} ${String(cursor.getUTCFullYear()).slice(2)}`,
        income,
        expense,
        net: income - expense,
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return history;
  }

  private async dailyCashFlow(userId: string, start: Date, end: Date) {
    const rows = await this.prisma.db.$queryRaw<{ day: string; type: string; total: bigint }[]>`
      SELECT to_char(date, 'YYYY-MM-DD') AS day, type::text AS type, SUM(amount) AS total
      FROM "Transaction"
      WHERE "userId" = ${userId} AND status = 'completed' AND date >= ${start} AND date < ${end}
      GROUP BY 1, 2 ORDER BY 1`;

    const history: { month: string; income: number; expense: number; net: number }[] = [];
    const cursor = new Date(start);
    while (cursor < end) {
      const key = cursor.toISOString().slice(0, 10);
      const income = Number(rows.find((r) => r.day === key && r.type === 'income')?.total ?? 0);
      const expense = Number(rows.find((r) => r.day === key && r.type === 'expense')?.total ?? 0);
      history.push({
        month: `${cursor.getUTCDate()} ${MONTH_SHORT[cursor.getUTCMonth()]}`,
        income,
        expense,
        net: income - expense,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return history;
  }
}
