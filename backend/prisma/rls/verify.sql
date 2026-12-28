-- ============================================================================
-- FinTrack — RLS verification (read-only)
-- ============================================================================
-- Jalankan sebagai `postgres` di Supabase SQL Editor. Semua query di bawah
-- hanya membaca katalog/agregat, tidak mengubah data.
-- ============================================================================


-- 1. Role yang dipakai dan apakah dia pemilik tabel (pemilik = bypass RLS).
--    Bandingkan dengan log backend:
--      [PrismaService]     Database connection role: fintrack_app
--      [AuthPrismaService] Auth connection role: postgres
SELECT current_user AS current_role,
       (SELECT count(*) FROM pg_tables
         WHERE schemaname = 'public' AND tableowner = current_user) AS owned_public_tables,
       (SELECT coalesce(rolbypassrls, false) FROM pg_roles
         WHERE rolname = current_user) AS bypasses_rls;


-- Role runtime harus LOGIN, tanpa SUPERUSER/BYPASSRLS, dan bukan pemilik tabel.
SELECT r.rolname AS app_role, r.rolcanlogin, r.rolsuper, r.rolbypassrls,
       (SELECT count(*) FROM pg_tables t
        WHERE t.schemaname = 'public'
          AND pg_has_role(r.rolname, t.tableowner, 'MEMBER')) AS owned_or_inherited_tables
FROM pg_roles r
WHERE r.rolname = 'fintrack_app';


-- 2. Status RLS per tabel: harus enabled, forced opsional.
SELECT c.relname                                    AS table_name,
       c.relrowsecurity                             AS rls_enabled,
       c.relforcerowsecurity                        AS rls_forced,
       (SELECT count(*) FROM pg_policies p
         WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policy_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;


-- 3. Tabel yang RLS-nya mati atau tidak punya policy (harus kosong).
--    `_prisma_migrations` dikecualikan: itu tabel internal Prisma, hanya diakses
--    oleh role owner lewat Prisma CLI.
SELECT c.relname AS problem_table,
       CASE WHEN NOT c.relrowsecurity THEN 'RLS disabled'
            ELSE 'no policy' END AS problem
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname <> '_prisma_migrations'
  AND (NOT c.relrowsecurity
       OR NOT EXISTS (SELECT 1 FROM pg_policies p
                       WHERE p.schemaname = 'public' AND p.tablename = c.relname))
ORDER BY 1;


-- 4. Grant yang masih dimiliki anon/authenticated (harus kosong).
SELECT table_name, privilege_type, grantee
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;


-- 5. Default privileges di schema public (tidak boleh ada ACL untuk
--    anon/authenticated pada objek baru).
SELECT pg_get_userbyid(d.defaclrole) AS owner_role,
       d.defaclobjtype               AS object_type, -- r=table, S=sequence, f=function
       d.defaclacl::text             AS acl             -- cast: aclitem tidak bisa di-decode client biner
FROM pg_default_acl d
JOIN pg_namespace n ON n.oid = d.defaclnamespace
WHERE n.nspname = 'public'
ORDER BY 1, 2;


-- 6. Policy per tabel (termasuk ekspresi WITH CHECK hasil hardening).
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, cmd, policyname;


-- 7. Referensi lintas user (semua angka harus 0).
--    Angka > 0 = data lama yang dibuat sebelum RLS/hardening. Perbaiki dulu
--    (lihat docs/database-rls.md) sebelum menjalankan 003_composite_fk_optional.sql,
--    karena pre-flight script itu akan berhenti.
SELECT 'Transaction.accountId' AS relation, count(*) AS violations
FROM public."Transaction" t
JOIN public."Account" a ON a.id = t."accountId"
WHERE a."userId" <> t."userId"
UNION ALL
SELECT 'Transaction.toAccountId', count(*)
FROM public."Transaction" t
JOIN public."Account" a ON a.id = t."toAccountId"
WHERE a."userId" <> t."userId"
UNION ALL
SELECT 'Transaction.categoryId', count(*)
FROM public."Transaction" t
JOIN public."Category" c ON c.id = t."categoryId"
WHERE c."userId" <> t."userId"
UNION ALL
SELECT 'Budget.categoryId', count(*)
FROM public."Budget" b
JOIN public."Category" c ON c.id = b."categoryId"
WHERE c."userId" <> b."userId"
UNION ALL
SELECT 'Budget.accountId', count(*)
FROM public."Budget" b
JOIN public."Account" a ON a.id = b."accountId"
WHERE a."userId" <> b."userId"
UNION ALL
SELECT 'SavingsContribution.savingGoalId', count(*)
FROM public."SavingsContribution" s
JOIN public."SavingGoal" g ON g.id = s."savingGoalId"
WHERE g."userId" <> s."userId"
UNION ALL
SELECT 'SavingsContribution.accountId', count(*)
FROM public."SavingsContribution" s
JOIN public."Account" a ON a.id = s."accountId"
WHERE a."userId" <> s."userId"
UNION ALL
SELECT 'DebtPayment.debtId', count(*)
FROM public."DebtPayment" p
JOIN public."Debt" d ON d.id = p."debtId"
WHERE d."userId" <> p."userId"
UNION ALL
SELECT 'DebtPayment.accountId', count(*)
FROM public."DebtPayment" p
JOIN public."Account" a ON a.id = p."accountId"
WHERE a."userId" <> p."userId"
UNION ALL
SELECT 'Recurring.accountId', count(*)
FROM public."Recurring" r
JOIN public."Account" a ON a.id = r."accountId"
WHERE a."userId" <> r."userId"
UNION ALL
SELECT 'Recurring.categoryId', count(*)
FROM public."Recurring" r
JOIN public."Category" c ON c.id = r."categoryId"
WHERE c."userId" <> r."userId"
UNION ALL
SELECT 'Category.parentId', count(*)
FROM public."Category" child
JOIN public."Category" parent ON parent.id = child."parentId"
WHERE parent."userId" <> child."userId"
UNION ALL
SELECT 'InvestmentTransaction.holdingId', count(*)
FROM public."InvestmentTransaction" t
JOIN public."InvestmentHolding" h ON h.id = t."holdingId"
WHERE t."userId" <> h."userId"
UNION ALL
SELECT 'InvestmentValuation.holdingId', count(*)
FROM public."InvestmentValuation" v
JOIN public."InvestmentHolding" h ON h.id = v."holdingId"
WHERE v."userId" <> h."userId";


-- 8. Simulasi perilaku RLS (uncomment untuk mencoba; ganti <USER_ID>).
--    Endpoint HTTP sudah diuji, ini versi SQL-nya.
--
-- BEGIN;
--   SET LOCAL ROLE fintrack_app;
--   SELECT set_config('app.user_id', '<USER_ID>', true);
--
--   SELECT count(*) AS visible_users FROM public."User";
--   SELECT count(*) AS visible_transactions FROM public."Transaction";
--   SELECT count(*) AS foreign_transactions
--     FROM public."Transaction" WHERE "userId" <> '<USER_ID>';
--   -- hasil yang diharapkan: 1, >0, 0
-- COMMIT;
