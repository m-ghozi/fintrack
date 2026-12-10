-- CreateEnum
CREATE TYPE "InvestmentType" AS ENUM ('mutual_fund', 'gold', 'stock', 'bond', 'crypto', 'deposit', 'other');

-- CreateEnum
CREATE TYPE "InvestmentTransactionType" AS ENUM ('buy', 'sell');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TransactionType" ADD VALUE 'investment_buy';
ALTER TYPE "TransactionType" ADD VALUE 'investment_sell';

-- CreateTable
CREATE TABLE "InvestmentHolding" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "InvestmentType" NOT NULL,
    "platform" TEXT,
    "symbol" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'unit',
    "quantity" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "totalCost" INTEGER NOT NULL DEFAULT 0,
    "currentPrice" INTEGER NOT NULL DEFAULT 0,
    "currentValue" INTEGER NOT NULL DEFAULT 0,
    "lastValuedAt" DATE,
    "notes" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestmentHolding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "type" "InvestmentTransactionType" NOT NULL,
    "quantity" DECIMAL(24,8) NOT NULL,
    "price" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL DEFAULT 0,
    "realizedPnl" INTEGER NOT NULL DEFAULT 0,
    "date" DATE NOT NULL,
    "notes" TEXT,
    "cashTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestmentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentValuation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "price" INTEGER,
    "date" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestmentValuation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvestmentHolding_userId_isArchived_idx" ON "InvestmentHolding"("userId", "isArchived");

-- CreateIndex
CREATE INDEX "InvestmentTransaction_userId_holdingId_date_idx" ON "InvestmentTransaction"("userId", "holdingId", "date" DESC);

-- CreateIndex
CREATE INDEX "InvestmentValuation_userId_holdingId_date_idx" ON "InvestmentValuation"("userId", "holdingId", "date" DESC);

-- AddForeignKey
ALTER TABLE "InvestmentHolding" ADD CONSTRAINT "InvestmentHolding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentTransaction" ADD CONSTRAINT "InvestmentTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentTransaction" ADD CONSTRAINT "InvestmentTransaction_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "InvestmentHolding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentValuation" ADD CONSTRAINT "InvestmentValuation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentValuation" ADD CONSTRAINT "InvestmentValuation_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "InvestmentHolding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Row Level Security for the new investment tables.
-- Prisma does not model RLS, so the grant + policies live here as well so a
-- fresh `prisma migrate deploy` produces a usable database. The same block is
-- mirrored in prisma/rls/004_investments.sql for existing deployments.
-- ============================================================================
DO $$
DECLARE
  has_app boolean;
  has_fn boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintrack_app') INTO has_app;
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = 'current_user_id'
  ) INTO has_fn;

  IF NOT (has_app AND has_fn) THEN
    RAISE NOTICE 'RLS setup skipped: fintrack_app role or private.current_user_id() not found';
    RETURN;
  END IF;

  EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."InvestmentHolding" TO fintrack_app';
  EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."InvestmentTransaction" TO fintrack_app';
  EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."InvestmentValuation" TO fintrack_app';

  EXECUTE 'ALTER TABLE public."InvestmentHolding" ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public."InvestmentTransaction" ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public."InvestmentValuation" ENABLE ROW LEVEL SECURITY';

  EXECUTE 'DROP POLICY IF EXISTS investment_holding_own ON public."InvestmentHolding"';
  EXECUTE 'CREATE POLICY investment_holding_own ON public."InvestmentHolding" TO fintrack_app USING ("userId" = (SELECT private.current_user_id())) WITH CHECK ("userId" = (SELECT private.current_user_id()))';

  EXECUTE 'DROP POLICY IF EXISTS investment_transaction_own ON public."InvestmentTransaction"';
  EXECUTE 'CREATE POLICY investment_transaction_own ON public."InvestmentTransaction" TO fintrack_app USING ("userId" = (SELECT private.current_user_id())) WITH CHECK ("userId" = (SELECT private.current_user_id()) AND EXISTS (SELECT 1 FROM public."InvestmentHolding" h WHERE h.id = "InvestmentTransaction"."holdingId" AND h."userId" = (SELECT private.current_user_id())))';

  EXECUTE 'DROP POLICY IF EXISTS investment_valuation_own ON public."InvestmentValuation"';
  EXECUTE 'CREATE POLICY investment_valuation_own ON public."InvestmentValuation" TO fintrack_app USING ("userId" = (SELECT private.current_user_id())) WITH CHECK ("userId" = (SELECT private.current_user_id()) AND EXISTS (SELECT 1 FROM public."InvestmentHolding" h WHERE h.id = "InvestmentValuation"."holdingId" AND h."userId" = (SELECT private.current_user_id())))';

  RAISE NOTICE 'RLS policies installed for investment tables';
END $$;
