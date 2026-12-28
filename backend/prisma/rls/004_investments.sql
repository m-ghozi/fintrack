-- FinTrack — RLS untuk tabel investasi.
-- Jalankan setelah prisma migrate deploy dan 002_hardening.sql. Aman diulang.

DO $$
DECLARE
  api_role text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintrack_app')
     OR to_regprocedure('private.current_user_id()') IS NULL THEN
    RAISE EXCEPTION 'Run 002_hardening.sql before 004_investments.sql';
  END IF;

  REVOKE ALL PRIVILEGES ON TABLE public."InvestmentHolding", public."InvestmentTransaction",
      public."InvestmentValuation" FROM PUBLIC;
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public."InvestmentHolding", public."InvestmentTransaction", public."InvestmentValuation" FROM %I',
        api_role
      );
    END IF;
  END LOOP;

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

END $$;
