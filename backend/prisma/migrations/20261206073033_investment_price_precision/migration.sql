-- AlterTable
ALTER TABLE "InvestmentHolding" ALTER COLUMN "currentPrice" SET DEFAULT 0,
ALTER COLUMN "currentPrice" SET DATA TYPE DECIMAL(24,4);

-- AlterTable
ALTER TABLE "InvestmentTransaction" ALTER COLUMN "price" SET DATA TYPE DECIMAL(24,4);

-- AlterTable
ALTER TABLE "InvestmentValuation" ALTER COLUMN "price" SET DATA TYPE DECIMAL(24,4);
