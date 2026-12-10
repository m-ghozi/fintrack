import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

const INVESTMENT_TYPES = [
  'mutual_fund',
  'gold',
  'stock',
  'bond',
  'crypto',
  'deposit',
  'other',
] as const;

export class CreateInvestmentHoldingDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsEnum(INVESTMENT_TYPES)
  type: (typeof INVESTMENT_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  platform?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  symbol?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  totalCost?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  currentPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  currentValue?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateInvestmentHoldingDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsEnum(INVESTMENT_TYPES)
  type?: (typeof INVESTMENT_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  platform?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  symbol?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

export class CreateInvestmentTransactionDto {
  @IsEnum(['buy', 'sell'])
  type: 'buy' | 'sell';

  @IsNumber()
  @Min(0.00000001)
  quantity: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  price?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  amount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  fee?: number;

  @IsDateString()
  date: string;

  /** Optional cash account: when set, a cash-flow movement is recorded too. */
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateInvestmentValuationDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  value?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  price?: number;

  @IsDateString()
  date: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
