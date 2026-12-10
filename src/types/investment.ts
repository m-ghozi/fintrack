export type InvestmentType =
  | 'mutual_fund'
  | 'gold'
  | 'stock'
  | 'bond'
  | 'crypto'
  | 'deposit'
  | 'other';

export type InvestmentTransactionType = 'buy' | 'sell';

export interface InvestmentTransaction {
  id: string;
  holdingId: string;
  type: InvestmentTransactionType;
  quantity: number;
  price: number;
  amount: number;
  fee: number;
  realizedPnl: number;
  date: string;
  notes?: string;
  cashTransactionId?: string | null;
  createdAt: string;
}

export interface InvestmentValuation {
  id: string;
  holdingId: string;
  value: number;
  price?: number | null;
  date: string;
  notes?: string | null;
  createdAt: string;
}

export interface InvestmentHolding {
  id: string;
  name: string;
  type: InvestmentType;
  platform?: string | null;
  symbol?: string | null;
  unit: string;
  quantity: number;
  totalCost: number;
  currentPrice: number;
  currentValue: number;
  lastValuedAt?: string | null;
  notes?: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  transactions: InvestmentTransaction[];
  valuations: InvestmentValuation[];
}

export interface InvestmentAllocation {
  type: InvestmentType;
  value: number;
  percentage: number;
}

export interface InvestmentSummary {
  totalValue: number;
  totalCost: number;
  unrealizedPnl: number;
  unrealizedPct: number;
  realizedPnl: number;
  totalPnl: number;
  holdingCount: number;
  allocation: InvestmentAllocation[];
  items: { id: string; name: string; type: InvestmentType; value: number }[];
}

export interface CreateInvestmentHoldingDTO {
  name: string;
  type: InvestmentType;
  platform?: string;
  symbol?: string;
  unit?: string;
  quantity?: number;
  totalCost?: number;
  currentPrice?: number;
  currentValue?: number;
  notes?: string;
}

export interface UpdateInvestmentHoldingDTO {
  name?: string;
  type?: InvestmentType;
  platform?: string;
  symbol?: string;
  unit?: string;
  notes?: string;
  isArchived?: boolean;
}

export interface CreateInvestmentTransactionDTO {
  type: InvestmentTransactionType;
  quantity: number;
  price?: number;
  amount?: number;
  fee?: number;
  date: string;
  accountId?: string;
  notes?: string;
}

export interface CreateInvestmentValuationDTO {
  value?: number;
  price?: number;
  date: string;
  notes?: string;
}
