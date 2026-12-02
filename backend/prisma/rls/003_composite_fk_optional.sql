-- ============================================================================
-- FinTrack — OPTIONAL: composite foreign keys (owner-scoped references)
-- ============================================================================
--
-- ⚠️  BACA DULU
--
-- Ini alternatif tingkat-database untuk bagian B di 002_hardening.sql.
-- Memberi jaminan yang sama (referensi tidak bisa menunjuk baris user lain),
-- tetapi punya konsekuensi:
--
--   Prisma mengintrospeksi foreign key dan unique index, sedangkan policy RLS
--   tidak. Constraint yang dibuat manual di sini TIDAK tercatat di
--   prisma/migrations, sehingga `prisma migrate dev` berikutnya bisa
--   mendeteksi "drift" dan menawarkan reset database.
--
-- Pilih salah satu:
--   * Rekomendasi: cukup bagian B di 002_hardening.sql (tanpa drift).
--   * Pakai file ini kalau kamu ingin jaminan di level FK dan menerima
--     konsekuensi di atas (mis. migration selalu via `migrate deploy`,
--     bukan `migrate dev`).
--
-- Butuh PostgreSQL 15+ untuk `ON DELETE SET NULL (kolom)`.
-- Idempoten; aman dijalankan ulang.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Pre-flight: pastikan tidak ada referensi lintas user yang sudah terlanjur.
-- Kalau ada, script berhenti dan tidak memasang constraint.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bad bigint;
BEGIN
    SELECT count(*) INTO bad
    FROM public."Transaction" t JOIN public."Account" a ON a.id = t."accountId"
    WHERE a."userId" <> t."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Transaction.accountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Transaction" t JOIN public."Account" a ON a.id = t."toAccountId"
    WHERE a."userId" <> t."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Transaction.toAccountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Transaction" t JOIN public."Category" c ON c.id = t."categoryId"
    WHERE c."userId" <> t."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Transaction.categoryId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Budget" b JOIN public."Category" c ON c.id = b."categoryId"
    WHERE c."userId" <> b."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Budget.categoryId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Budget" b JOIN public."Account" a ON a.id = b."accountId"
    WHERE a."userId" <> b."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Budget.accountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."SavingsContribution" s JOIN public."SavingGoal" g ON g.id = s."savingGoalId"
    WHERE g."userId" <> s."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'SavingsContribution.savingGoalId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."SavingsContribution" s JOIN public."Account" a ON a.id = s."accountId"
    WHERE a."userId" <> s."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'SavingsContribution.accountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."DebtPayment" p JOIN public."Debt" d ON d.id = p."debtId"
    WHERE d."userId" <> p."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'DebtPayment.debtId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."DebtPayment" p JOIN public."Account" a ON a.id = p."accountId"
    WHERE a."userId" <> p."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'DebtPayment.accountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Recurring" r JOIN public."Account" a ON a.id = r."accountId"
    WHERE a."userId" <> r."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Recurring.accountId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Recurring" r JOIN public."Category" c ON c.id = r."categoryId"
    WHERE c."userId" <> r."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Recurring.categoryId: % baris lintas user', bad; END IF;

    SELECT count(*) INTO bad
    FROM public."Category" child JOIN public."Category" parent ON parent.id = child."parentId"
    WHERE parent."userId" <> child."userId";
    IF bad > 0 THEN RAISE EXCEPTION 'Category.parentId: % baris lintas user', bad; END IF;

    IF current_setting('server_version_num')::int < 150000 THEN
        RAISE EXCEPTION 'Butuh PostgreSQL 15+ untuk ON DELETE SET NULL (kolom)';
    END IF;
END $$;


-- ----------------------------------------------------------------------------
-- Unique key (id, "userId") — target FK komposit.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'account_id_user_unique'
                      AND conrelid = 'public."Account"'::regclass) THEN
        ALTER TABLE public."Account" ADD CONSTRAINT account_id_user_unique UNIQUE (id, "userId");
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'category_id_user_unique'
                      AND conrelid = 'public."Category"'::regclass) THEN
        ALTER TABLE public."Category" ADD CONSTRAINT category_id_user_unique UNIQUE (id, "userId");
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'savinggoal_id_user_unique'
                      AND conrelid = 'public."SavingGoal"'::regclass) THEN
        ALTER TABLE public."SavingGoal" ADD CONSTRAINT savinggoal_id_user_unique UNIQUE (id, "userId");
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'debt_id_user_unique'
                      AND conrelid = 'public."Debt"'::regclass) THEN
        ALTER TABLE public."Debt" ADD CONSTRAINT debt_id_user_unique UNIQUE (id, "userId");
    END IF;
END $$;


-- ----------------------------------------------------------------------------
-- Foreign key komposit
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    -- Transaction
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transaction_account_owner_fkey') THEN
        ALTER TABLE public."Transaction"
            ADD CONSTRAINT transaction_account_owner_fkey
            FOREIGN KEY ("accountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transaction_to_account_owner_fkey') THEN
        ALTER TABLE public."Transaction"
            ADD CONSTRAINT transaction_to_account_owner_fkey
            FOREIGN KEY ("toAccountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transaction_category_owner_fkey') THEN
        ALTER TABLE public."Transaction"
            ADD CONSTRAINT transaction_category_owner_fkey
            FOREIGN KEY ("categoryId", "userId")
            REFERENCES public."Category" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("categoryId");
    END IF;

    -- Budget
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'budget_category_owner_fkey') THEN
        ALTER TABLE public."Budget"
            ADD CONSTRAINT budget_category_owner_fkey
            FOREIGN KEY ("categoryId", "userId")
            REFERENCES public."Category" (id, "userId")
            ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'budget_account_owner_fkey') THEN
        ALTER TABLE public."Budget"
            ADD CONSTRAINT budget_account_owner_fkey
            FOREIGN KEY ("accountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("accountId");
    END IF;

    -- SavingsContribution
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contribution_goal_owner_fkey') THEN
        ALTER TABLE public."SavingsContribution"
            ADD CONSTRAINT contribution_goal_owner_fkey
            FOREIGN KEY ("savingGoalId", "userId")
            REFERENCES public."SavingGoal" (id, "userId")
            ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contribution_account_owner_fkey') THEN
        ALTER TABLE public."SavingsContribution"
            ADD CONSTRAINT contribution_account_owner_fkey
            FOREIGN KEY ("accountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("accountId");
    END IF;

    -- DebtPayment
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'debtpayment_debt_owner_fkey') THEN
        ALTER TABLE public."DebtPayment"
            ADD CONSTRAINT debtpayment_debt_owner_fkey
            FOREIGN KEY ("debtId", "userId")
            REFERENCES public."Debt" (id, "userId")
            ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'debtpayment_account_owner_fkey') THEN
        ALTER TABLE public."DebtPayment"
            ADD CONSTRAINT debtpayment_account_owner_fkey
            FOREIGN KEY ("accountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("accountId");
    END IF;

    -- Recurring
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_account_owner_fkey') THEN
        ALTER TABLE public."Recurring"
            ADD CONSTRAINT recurring_account_owner_fkey
            FOREIGN KEY ("accountId", "userId")
            REFERENCES public."Account" (id, "userId")
            ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_category_owner_fkey') THEN
        ALTER TABLE public."Recurring"
            ADD CONSTRAINT recurring_category_owner_fkey
            FOREIGN KEY ("categoryId", "userId")
            REFERENCES public."Category" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("categoryId");
    END IF;

    -- Category self-reference
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'category_parent_owner_fkey') THEN
        ALTER TABLE public."Category"
            ADD CONSTRAINT category_parent_owner_fkey
            FOREIGN KEY ("parentId", "userId")
            REFERENCES public."Category" (id, "userId")
            ON UPDATE CASCADE ON DELETE SET NULL ("parentId");
    END IF;
END $$;

COMMIT;
