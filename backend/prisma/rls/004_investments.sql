-- FinTrack — RLS untuk tabel investasi (jalankan sekali setelah migrate).
-- Idempoten: aman diulang. Mirror dari migration 20261206054036_investment_portfolio.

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
