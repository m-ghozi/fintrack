-- ============================================================================
-- FinTrack — bootstrap dan hardening RLS untuk tabel utama
-- ============================================================================
--
-- Jalankan setelah prisma migrate deploy sebagai role pemilik tabel (postgres).
-- Jika fintrack_app belum ada, role ini dibuat tanpa kata sandi. Siapkan kata
-- sandinya secara terpisah sebelum mengisi APP_DATABASE_URL.
-- Aman dijalankan ulang. Lanjutkan dengan 004_investments.sql dan verify.sql.
-- ============================================================================

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintrack_app') THEN
        CREATE ROLE fintrack_app LOGIN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'fintrack_app'
          AND (rolsuper OR rolbypassrls OR rolcreaterole)
    ) THEN
        RAISE EXCEPTION 'fintrack_app must be a restricted runtime role';
    END IF;

    EXECUTE format('GRANT CONNECT ON DATABASE %I TO fintrack_app', current_database());
END $$;

CREATE SCHEMA IF NOT EXISTS private;

DO $$
BEGIN
    IF to_regprocedure('private.current_user_id()') IS NULL THEN
        CREATE FUNCTION private.current_user_id()
        RETURNS text
        LANGUAGE sql
        STABLE
        SET search_path = pg_catalog
        AS $function$
            SELECT nullif(current_setting('app.user_id', true), '')
        $function$;
    END IF;
END $$;

GRANT USAGE ON SCHEMA public, private TO fintrack_app;
REVOKE EXECUTE ON FUNCTION private.current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_id() TO fintrack_app;

DO $$
DECLARE
    model record;
    operation text;
    policy_name text;
    owner_check text;
    policy_check text;
    api_role text;
BEGIN
    FOR model IN
        SELECT * FROM (VALUES
            ('User',                'user',         'id',     false),
            ('Account',             'account',      'userId', false),
            ('Category',            'category',     'userId', false),
            ('Transaction',         'transaction',  'userId', true),
            ('Budget',              'budget',       'userId', true),
            ('SavingGoal',          'savinggoal',   'userId', false),
            ('SavingsContribution', 'contribution', 'userId', true),
            ('Debt',                'debt',         'userId', false),
            ('DebtPayment',         'debtpayment',  'userId', true),
            ('Recurring',           'recurring',    'userId', true),
            ('_prisma_migrations',  NULL,           NULL,     false)
        ) AS models(table_name, policy_prefix, owner_column, has_reference_checks)
    LOOP
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC', model.table_name);
        FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
                EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', model.table_name, api_role);
            END IF;
        END LOOP;

        -- Prisma memakai tabel riwayat migrasi melalui koneksi pemilik tabel.
        IF model.policy_prefix IS NULL THEN
            EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public._prisma_migrations FROM fintrack_app';
            CONTINUE;
        END IF;

        IF EXISTS (
            SELECT 1 FROM pg_class
            WHERE oid = format('public.%I', model.table_name)::regclass
              AND pg_has_role('fintrack_app', pg_get_userbyid(relowner), 'MEMBER')
        ) THEN
            RAISE EXCEPTION 'fintrack_app must not own public.% or be a member of its owner role', model.table_name;
        END IF;

        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', model.table_name);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO fintrack_app', model.table_name);
        owner_check := format('%I = (SELECT private.current_user_id())', model.owner_column);
        FOREACH operation IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
            -- Policy penulisan untuk model dengan referensi dibuat di bagian B.
            IF model.has_reference_checks AND operation IN ('INSERT', 'UPDATE') THEN
                CONTINUE;
            END IF;

            policy_name := model.policy_prefix || '_' || lower(operation) || '_own';
            IF EXISTS (
                SELECT 1 FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = model.table_name
                  AND p.policyname = policy_name
            ) THEN
                CONTINUE;
            END IF;

            policy_check := CASE operation
                WHEN 'INSERT' THEN format('WITH CHECK (%s)', owner_check)
                WHEN 'UPDATE' THEN format('USING (%s) WITH CHECK (%s)', owner_check, owner_check)
                ELSE format('USING (%s)', owner_check)
            END;
            EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO fintrack_app %s',
                           policy_name, model.table_name, operation, policy_check);
        END LOOP;
    END LOOP;
END $$;

-- ============================================================================
-- A. DEFAULT PRIVILEGES
-- ============================================================================
-- Supabase memberi grant otomatis ke anon/authenticated untuk objek baru di
-- schema public. Tanpa ini, migration Prisma berikutnya akan diam-diam
-- membuka tabel baru ke PostgREST lagi.

DO $$
DECLARE
    r text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'Role anon/authenticated tidak ada — lewati default privileges (bukan Supabase?)';
        RETURN;
    END IF;

    -- `postgres` membuat tabel lewat Prisma migrate; `supabase_admin` membuat
    -- objek dari dashboard/SQL editor. Keduanya punya default grant ke
    -- anon/authenticated, jadi keduanya harus dicabut.
    FOREACH r IN ARRAY ARRAY['postgres', 'supabase_admin'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            RAISE NOTICE 'Role % tidak ada — lewati', r;
            CONTINUE;
        END IF;
        IF NOT pg_has_role(current_user, r, 'MEMBER') THEN
            RAISE NOTICE 'Bukan anggota role % — jalankan blok ini sebagai %', r, r;
            CONTINUE;
        END IF;

        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated', r);
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated', r);
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated', r);

        RAISE NOTICE 'Default privileges anon/authenticated dicabut untuk role %', r;
    END LOOP;
END $$;

-- Catatan: hanya default privilege milik role di atas yang tercakup. Kalau
-- migration dijalankan oleh role lain, tambahkan role itu ke array di atas.


-- ============================================================================
-- B. POLICY HARDENING UNTUK REFERENSI LINTAS USER
-- ============================================================================
-- RLS pada kolom "userId" hanya menjamin baris milik user yang benar. FK
-- check di Postgres berjalan sebagai owner dan MELEWATI RLS, jadi tanpa
-- pengecekan tambahan seorang user bisa membuat baris yang menunjuk
-- account/category/goal/debt milik user lain.
--
-- Setiap subquery di bawah ikut terkena RLS tabel referensinya, sehingga
-- EXISTS hanya bernilai true bila baris itu memang milik pemanggil.
-- (Category.parentId sengaja tidak diperiksa: policy yang mem-query tabelnya
-- sendiri memicu "infinite recursion detected in policy".)

-- Transaction: accountId, toAccountId, categoryId harus milik sendiri.
DROP POLICY IF EXISTS transaction_insert_own ON public."Transaction";
CREATE POLICY transaction_insert_own ON public."Transaction"
FOR INSERT TO fintrack_app
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Account" a
        WHERE a.id = "Transaction"."accountId"
          AND a."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Transaction"."toAccountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "Transaction"."toAccountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
    AND (
        "Transaction"."categoryId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Category" c
            WHERE c.id = "Transaction"."categoryId"
              AND c."userId" = (SELECT private.current_user_id())
        )
    )
);

DROP POLICY IF EXISTS transaction_update_own ON public."Transaction";
CREATE POLICY transaction_update_own ON public."Transaction"
FOR UPDATE TO fintrack_app
USING ("userId" = (SELECT private.current_user_id()))
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Account" a
        WHERE a.id = "Transaction"."accountId"
          AND a."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Transaction"."toAccountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "Transaction"."toAccountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
    AND (
        "Transaction"."categoryId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Category" c
            WHERE c.id = "Transaction"."categoryId"
              AND c."userId" = (SELECT private.current_user_id())
        )
    )
);

-- Budget: categoryId & accountId (opsional) harus milik sendiri.
DROP POLICY IF EXISTS budget_insert_own ON public."Budget";
CREATE POLICY budget_insert_own ON public."Budget"
FOR INSERT TO fintrack_app
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Category" c
        WHERE c.id = "Budget"."categoryId"
          AND c."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Budget"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "Budget"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

DROP POLICY IF EXISTS budget_update_own ON public."Budget";
CREATE POLICY budget_update_own ON public."Budget"
FOR UPDATE TO fintrack_app
USING ("userId" = (SELECT private.current_user_id()))
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Category" c
        WHERE c.id = "Budget"."categoryId"
          AND c."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Budget"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "Budget"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

-- SavingsContribution: savingGoalId wajib, accountId opsional.
DROP POLICY IF EXISTS contribution_insert_own ON public."SavingsContribution";
CREATE POLICY contribution_insert_own ON public."SavingsContribution"
FOR INSERT TO fintrack_app
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."SavingGoal" g
        WHERE g.id = "SavingsContribution"."savingGoalId"
          AND g."userId" = (SELECT private.current_user_id())
    )
    AND (
        "SavingsContribution"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "SavingsContribution"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

DROP POLICY IF EXISTS contribution_update_own ON public."SavingsContribution";
CREATE POLICY contribution_update_own ON public."SavingsContribution"
FOR UPDATE TO fintrack_app
USING ("userId" = (SELECT private.current_user_id()))
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."SavingGoal" g
        WHERE g.id = "SavingsContribution"."savingGoalId"
          AND g."userId" = (SELECT private.current_user_id())
    )
    AND (
        "SavingsContribution"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "SavingsContribution"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

-- DebtPayment: debtId wajib, accountId opsional.
DROP POLICY IF EXISTS debtpayment_insert_own ON public."DebtPayment";
CREATE POLICY debtpayment_insert_own ON public."DebtPayment"
FOR INSERT TO fintrack_app
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Debt" d
        WHERE d.id = "DebtPayment"."debtId"
          AND d."userId" = (SELECT private.current_user_id())
    )
    AND (
        "DebtPayment"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "DebtPayment"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

DROP POLICY IF EXISTS debtpayment_update_own ON public."DebtPayment";
CREATE POLICY debtpayment_update_own ON public."DebtPayment"
FOR UPDATE TO fintrack_app
USING ("userId" = (SELECT private.current_user_id()))
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Debt" d
        WHERE d.id = "DebtPayment"."debtId"
          AND d."userId" = (SELECT private.current_user_id())
    )
    AND (
        "DebtPayment"."accountId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Account" a
            WHERE a.id = "DebtPayment"."accountId"
              AND a."userId" = (SELECT private.current_user_id())
        )
    )
);

-- Recurring: accountId wajib, categoryId opsional.
DROP POLICY IF EXISTS recurring_insert_own ON public."Recurring";
CREATE POLICY recurring_insert_own ON public."Recurring"
FOR INSERT TO fintrack_app
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Account" a
        WHERE a.id = "Recurring"."accountId"
          AND a."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Recurring"."categoryId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Category" c
            WHERE c.id = "Recurring"."categoryId"
              AND c."userId" = (SELECT private.current_user_id())
        )
    )
);

DROP POLICY IF EXISTS recurring_update_own ON public."Recurring";
CREATE POLICY recurring_update_own ON public."Recurring"
FOR UPDATE TO fintrack_app
USING ("userId" = (SELECT private.current_user_id()))
WITH CHECK (
    "userId" = (SELECT private.current_user_id())
    AND EXISTS (
        SELECT 1 FROM public."Account" a
        WHERE a.id = "Recurring"."accountId"
          AND a."userId" = (SELECT private.current_user_id())
    )
    AND (
        "Recurring"."categoryId" IS NULL
        OR EXISTS (
            SELECT 1 FROM public."Category" c
            WHERE c.id = "Recurring"."categoryId"
              AND c."userId" = (SELECT private.current_user_id())
        )
    )
);

COMMIT;


-- ============================================================================
-- C. OPSIONAL — FORCE ROW LEVEL SECURITY  (JANGAN langsung dijalankan)
-- ============================================================================
-- Tanpa FORCE, pemilik tabel (role `postgres`) melewati semua policy. Ini
-- berguna: backend hanya memakai `fintrack_app` (lihat APP_DATABASE_URL),
-- sementara `postgres` dipakai Prisma CLI, SQL Editor, dan AUTH_DATABASE_URL.
--
-- Kalau diaktifkan, `postgres` juga tunduk pada RLS. Karena policy di script
-- ini hanya `TO fintrack_app`, `postgres` akan melihat NOL baris — artinya
-- login/registrasi (AUTH_DATABASE_URL) dan SQL Editor ikut rusak. Jadi
-- aktifkan hanya kalau kamu juga menambah policy admin, misalnya:
--
--   CREATE POLICY admin_all ON public."User"
--     TO postgres USING (true) WITH CHECK (true);
--   -- ...ulangi untuk setiap tabel.
--
-- Untuk sebagian besar deployment, kombinasi ini sudah cukup tanpa FORCE:
--   * APP_DATABASE_URL wajib diisi di produksi (env.ts menolak boot kalau kosong)
--   * PrismaService memperingatkan di log kalau role-nya pemilik tabel
--
-- ALTER TABLE public."User"                FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Account"             FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Category"            FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Transaction"         FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Budget"              FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."SavingGoal"          FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."SavingsContribution" FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Debt"                FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."DebtPayment"         FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public."Recurring"           FORCE ROW LEVEL SECURITY;
