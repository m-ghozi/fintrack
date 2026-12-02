-- ============================================================================
-- FinTrack — RLS hardening (jalankan sekali di Supabase SQL Editor)
-- ============================================================================
--
-- Prasyarat: script RLS dasar sudah dijalankan (schema private, policy
-- *_own, grant untuk fintrack_app).
--
-- File ini TIDAK dijalankan oleh `prisma migrate`; ini script operasional
-- seperti script RLS dasar. Aman dijalankan ulang (idempoten).
--
-- Isi:
--   A. Cabut default privileges Supabase agar tabel baru tidak otomatis
--      terbuka untuk anon/authenticated.
--   B. Perkuat policy INSERT/UPDATE supaya kolom referensi (accountId,
--      categoryId, dst.) tidak bisa menunjuk data milik user lain.
--   C. (Opsional, dikomentari) FORCE ROW LEVEL SECURITY — baca peringatannya.
--
-- Catatan: jalankan sebagai role `postgres`. `ALTER DEFAULT PRIVILEGES FOR
-- ROLE postgres` butuh keanggotaan/superuser.
-- ============================================================================

BEGIN;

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
ALTER POLICY transaction_insert_own ON public."Transaction"
TO fintrack_app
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

ALTER POLICY transaction_update_own ON public."Transaction"
TO fintrack_app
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
ALTER POLICY budget_insert_own ON public."Budget"
TO fintrack_app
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

ALTER POLICY budget_update_own ON public."Budget"
TO fintrack_app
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
ALTER POLICY contribution_insert_own ON public."SavingsContribution"
TO fintrack_app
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

ALTER POLICY contribution_update_own ON public."SavingsContribution"
TO fintrack_app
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
ALTER POLICY debtpayment_insert_own ON public."DebtPayment"
TO fintrack_app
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

ALTER POLICY debtpayment_update_own ON public."DebtPayment"
TO fintrack_app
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
ALTER POLICY recurring_insert_own ON public."Recurring"
TO fintrack_app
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

ALTER POLICY recurring_update_own ON public."Recurring"
TO fintrack_app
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
