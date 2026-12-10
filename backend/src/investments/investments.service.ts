import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateInvestmentHoldingDto,
  CreateInvestmentTransactionDto,
  CreateInvestmentValuationDto,
  UpdateInvestmentHoldingDto,
} from './dto/investment.dto';

const HOLDING_SELECT = {
  id: true,
  name: true,
  type: true,
  platform: true,
  symbol: true,
  unit: true,
  quantity: true,
  totalCost: true,
  currentPrice: true,
  currentValue: true,
  lastValuedAt: true,
  notes: true,
  isArchived: true,
  createdAt: true,
  updatedAt: true,
  transactions: {
    orderBy: { date: 'desc' as const },
    select: {
      id: true,
      holdingId: true,
      type: true,
      quantity: true,
      price: true,
      amount: true,
      fee: true,
      realizedPnl: true,
      date: true,
      notes: true,
      cashTransactionId: true,
      createdAt: true,
    },
  },
  valuations: {
    orderBy: { date: 'desc' as const },
    take: 24,
    select: {
      id: true,
      holdingId: true,
      value: true,
      price: true,
      date: true,
      notes: true,
      createdAt: true,
    },
  },
} satisfies Prisma.InvestmentHoldingSelect;

type HoldingWithRelations = Prisma.InvestmentHoldingGetPayload<{ select: typeof HOLDING_SELECT }>;

function toContract(holding: HoldingWithRelations) {
  return {
    ...holding,
    quantity: Number(holding.quantity),
    currentPrice: Number(holding.currentPrice),
    transactions: holding.transactions.map((t) => ({
      ...t,
      quantity: Number(t.quantity),
      price: Number(t.price),
    })),
    valuations: holding.valuations.map((v) => ({
      ...v,
      price: v.price === null ? null : Number(v.price),
    })),
  };
}

@Injectable()
export class InvestmentsService {
  constructor(private prisma: PrismaService) {}

  async findAll(userId: string, includeArchived = false) {
    const holdings = await this.prisma.db.investmentHolding.findMany({
      where: { userId, ...(includeArchived ? {} : { isArchived: false }) },
      orderBy: { createdAt: 'asc' },
      select: HOLDING_SELECT,
    });
    return holdings.map(toContract);
  }

  async findOne(userId: string, id: string) {
    const holding = await this.prisma.db.investmentHolding.findFirst({
      where: { id, userId },
      select: HOLDING_SELECT,
    });
    if (!holding) throw new NotFoundException('Aset investasi tidak ditemukan');
    return toContract(holding);
  }

  async summary(userId: string) {
    const holdings = await this.prisma.db.investmentHolding.findMany({
      where: { userId, isArchived: false },
      select: { id: true, name: true, type: true, currentValue: true, totalCost: true },
    });
    const realized = await this.prisma.db.investmentTransaction.aggregate({
      where: { userId, type: 'sell' },
      _sum: { realizedPnl: true },
    });

    const totalValue = holdings.reduce((sum, h) => sum + h.currentValue, 0);
    const totalCost = holdings.reduce((sum, h) => sum + h.totalCost, 0);
    const unrealizedPnl = totalValue - totalCost;
    const realizedPnl = realized._sum.realizedPnl ?? 0;

    const valueByType = new Map<string, number>();
    for (const h of holdings) {
      valueByType.set(h.type, (valueByType.get(h.type) ?? 0) + h.currentValue);
    }
    const allocation = [...valueByType.entries()]
      .map(([type, value]) => ({
        type,
        value,
        percentage: totalValue > 0 ? Math.round((value / totalValue) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.value - a.value);

    return {
      totalValue,
      totalCost,
      unrealizedPnl,
      unrealizedPct:
        totalCost > 0 ? Math.round((unrealizedPnl / totalCost) * 1000) / 10 : 0,
      realizedPnl,
      totalPnl: unrealizedPnl + realizedPnl,
      holdingCount: holdings.length,
      allocation,
      items: holdings.map((h) => ({
        id: h.id,
        name: h.name,
        type: h.type,
        value: h.currentValue,
      })),
    };
  }

  async create(userId: string, dto: CreateInvestmentHoldingDto) {
    const quantity = new Prisma.Decimal(dto.quantity ?? 0);
    const totalCost = dto.totalCost ?? dto.currentValue ?? 0;
    const currentValue = dto.currentValue ?? totalCost;
    const rawPrice =
      dto.currentPrice ??
      (Number(quantity) > 0 ? currentValue / Number(quantity) : 0);
    const currentPrice = Math.round(rawPrice * 10000) / 10000;

    const holding = await this.prisma.db.investmentHolding.create({
      data: {
        userId,
        name: dto.name,
        type: dto.type,
        platform: dto.platform,
        symbol: dto.symbol,
        unit: dto.unit || 'unit',
        quantity,
        totalCost,
        currentPrice,
        currentValue,
        lastValuedAt: new Date(),
        notes: dto.notes,
      },
      select: HOLDING_SELECT,
    });
    return toContract(holding);
  }

  async update(userId: string, id: string, dto: UpdateInvestmentHoldingDto) {
    await this.findOne(userId, id);
    const holding = await this.prisma.db.investmentHolding.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.platform !== undefined ? { platform: dto.platform } : {}),
        ...(dto.symbol !== undefined ? { symbol: dto.symbol } : {}),
        ...(dto.unit !== undefined ? { unit: dto.unit } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...(dto.isArchived !== undefined ? { isArchived: dto.isArchived } : {}),
      },
      select: HOLDING_SELECT,
    });
    return toContract(holding);
  }

  async remove(userId: string, id: string) {
    await this.findOne(userId, id);
    await this.prisma.db.investmentHolding.delete({ where: { id } });
    return { message: 'Aset investasi dihapus' };
  }

  async addTransaction(userId: string, holdingId: string, dto: CreateInvestmentTransactionDto) {
    const holding = await this.prisma.db.investmentHolding.findFirst({
      where: { id: holdingId, userId },
    });
    if (!holding) throw new NotFoundException('Aset investasi tidak ditemukan');

    if (dto.type === 'sell' && new Prisma.Decimal(dto.quantity).gt(holding.quantity)) {
      throw new BadRequestException('Jumlah yang dijual melebihi kepemilikan');
    }
    if (dto.price === undefined && dto.amount === undefined) {
      throw new BadRequestException('Isi harga satuan atau nominal transaksi');
    }
    if (dto.accountId) await this.ownAccountOrThrow(userId, dto.accountId);

    const quantity = new Prisma.Decimal(dto.quantity);
    const price =
      dto.price !== undefined
        ? new Prisma.Decimal(dto.price)
        : new Prisma.Decimal(dto.amount as number)
            .div(quantity)
            .toDecimalPlaces(4);
    const gross =
      dto.amount ?? Number(price.times(quantity).toDecimalPlaces(0));
    const fee = dto.fee ?? 0;

    await this.prisma.db.$transaction(async (tx) => {
      const date = new Date(dto.date);
      let cashTransactionId: string | undefined;
      let realizedPnl = 0;
      let newQuantity: Prisma.Decimal;
      let newTotalCost: number;
      let newValue: number;

      if (dto.type === 'buy') {
        newQuantity = holding.quantity.plus(quantity);
        newTotalCost = holding.totalCost + gross + fee;
        const effectivePrice = holding.currentPrice.gt(0) ? holding.currentPrice : price;
        newValue = Math.round(Number(newQuantity) * Number(effectivePrice));

        if (dto.accountId) {
          const cash = await tx.transaction.create({
            data: {
              userId,
              type: 'investment_buy',
              amount: gross + fee,
              date,
              accountId: dto.accountId,
              description: `Beli ${holding.name}`,
              notes: dto.notes,
            },
          });
          cashTransactionId = cash.id;
        }
      } else {
        const costRemoved = Math.round(
          holding.totalCost * (dto.quantity / Number(holding.quantity)),
        );
        const proceeds = gross - fee;
        realizedPnl = proceeds - costRemoved;
        newQuantity = holding.quantity.minus(quantity);
        newTotalCost = Math.max(0, holding.totalCost - costRemoved);
        newValue =
          holding.currentPrice.gt(0)
            ? Math.round(Number(newQuantity) * Number(holding.currentPrice))
            : Math.max(0, holding.currentValue - costRemoved);

        if (dto.accountId) {
          const cash = await tx.transaction.create({
            data: {
              userId,
              type: 'investment_sell',
              amount: proceeds,
              date,
              accountId: dto.accountId,
              description: `Jual ${holding.name}`,
              notes: dto.notes,
            },
          });
          cashTransactionId = cash.id;
        }
      }

      await tx.investmentTransaction.create({
        data: {
          userId,
          holdingId,
          type: dto.type,
          quantity,
          price,
          amount: gross,
          fee,
          realizedPnl,
          date,
          notes: dto.notes,
          cashTransactionId,
        },
      });

      await tx.investmentHolding.update({
        where: { id: holdingId },
        data: {
          quantity: newQuantity,
          totalCost: newTotalCost,
          currentValue: Math.max(0, newValue),
          ...(holding.currentPrice.gt(0) ? {} : { currentPrice: price }),
        },
      });
    });

    return this.findOne(userId, holdingId);
  }

  async addValuation(userId: string, holdingId: string, dto: CreateInvestmentValuationDto) {
    const holding = await this.prisma.db.investmentHolding.findFirst({
      where: { id: holdingId, userId },
    });
    if (!holding) throw new NotFoundException('Aset investasi tidak ditemukan');
    if (dto.value === undefined && dto.price === undefined) {
      throw new BadRequestException('Isi nilai pasar atau harga satuan');
    }

    const value =
      dto.value ??
      Math.round(Number(holding.quantity) * (dto.price as number));

    await this.prisma.db.$transaction(async (tx) => {
      await tx.investmentValuation.create({
        data: {
          userId,
          holdingId,
          value,
          price: dto.price !== undefined ? new Prisma.Decimal(dto.price) : null,
          date: new Date(dto.date),
          notes: dto.notes,
        },
      });
      await tx.investmentHolding.update({
        where: { id: holdingId },
        data: {
          currentValue: value,
          ...(dto.price !== undefined
            ? { currentPrice: new Prisma.Decimal(dto.price) }
            : {}),
          lastValuedAt: new Date(dto.date),
        },
      });
    });

    return this.findOne(userId, holdingId);
  }

  private async ownAccountOrThrow(userId: string, accountId: string) {
    const account = await this.prisma.db.account.findFirst({ where: { id: accountId, userId } });
    if (!account) throw new BadRequestException('Rekening tidak ditemukan');
  }
}
