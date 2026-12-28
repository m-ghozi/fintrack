# Database & Row Level Security

Backend memakai tiga koneksi database dengan peran berbeda. Ini bukan gaya-gayaan:
Supabase RLS hanya berlaku kalau backend **tidak** terhubung sebagai pemilik tabel.

| Env | Peran | Dipakai untuk |
| --- | --- | --- |
| `DATABASE_URL` | `postgres` (owner) | Prisma CLI: `migrate`, `studio` |
| `APP_DATABASE_URL` | `fintrack_app.<ref>` | Semua query data runtime |
| `AUTH_DATABASE_URL` | `postgres.<ref>` | Hanya lookup login/registrasi |

Lewat pooler Supabase (Supavisor), username **wajib** menyertakan project ref
(`role.<ref>`); tanpa itu koneksi gagal dengan
`no tenant identifier provided (external_id or sni_hostname required)`.

Di produksi (`NODE_ENV=production`) `APP_DATABASE_URL` dan `AUTH_DATABASE_URL`
wajib diisi; `src/env.ts` menolak boot kalau kosong supaya RLS tidak diam-diam
nonaktif. Di development, kalau `APP_DATABASE_URL` kosong backend memakai
`DATABASE_URL` dan menulis peringatan ke log.

## Alur per request

1. `JwtAuthGuard` memvalidasi token dan mengisi `request.user.userId`.
2. `DbContextInterceptor` menjalankan handler di dalam
   `PrismaService.runAsUser(userId, ...)`.
3. `runAsUser` membuka satu transaksi lalu mengeksekusi
   `SELECT set_config('app.user_id', $1, true)`. Flag `true` = `SET LOCAL`,
   jadi nilainya hilang saat transaksi selesai dan tidak bocor ke request lain
   yang memakai koneksi pool yang sama.
4. Semua service memakai `this.prisma.db`, yang mengembalikan transaction client
   tersebut. Policy RLS membandingkan `private.current_user_id()` dengan kolom
   `userId` (atau `id` untuk tabel `User`).

`prisma.db` adalah proxy tipis: `$transaction` di dalam request memakai
transaksi yang sudah berjalan (Prisma tidak mendukung nested transaction),
sehingga `$transaction([...])` dan `$transaction(async (tx) => ...)` tetap bisa
dipakai seperti biasa.

## Login & registrasi

Keduanya tidak mungkin dijalankan di bawah RLS:

- login mencari user berdasarkan email **sebelum** id-nya diketahui;
- registrasi membuat user yang belum ada, sedangkan policy `user_insert_own`
  mensyaratkan `id = current_user_id()`.

Karena itu `AuthService` memakai `AuthPrismaService` (koneksi privileged) hanya
untuk dua operasi tersebut, plus pengecekan email duplikat saat ganti profil.
Endpoint `GET/PATCH /auth/me` tetap memakai `prisma.db` karena sudah punya
konteks user.

## Berkas SQL operasional

Setelah `prisma migrate deploy`, jalankan skrip di `backend/prisma/rls/` sebagai
pemilik tabel melalui `psql` atau Supabase SQL Editor. Prisma mengelola skema
tabel, sedangkan skrip ini memasang role dan policy. Untuk database baru, atur
kata sandi `fintrack_app` sebelum mengisi `APP_DATABASE_URL`.
Lihat [langkah pemasangan](../backend/prisma/rls/README.md).

| File | Isi |
| --- | --- |
| `002_hardening.sql` | Siapkan role dan helper RLS, aktifkan policy tabel utama, cabut grant browser, serta perketat `WITH CHECK` untuk referensi antar tabel. Idempoten. |
| `003_composite_fk_optional.sql` | Opsional: composite FK `(id, "userId")` sebagai jaminan di level database. Baca header dulu — berdampak pada `prisma migrate dev`. |
| `004_investments.sql` | Grant + policy RLS untuk `InvestmentHolding`, `InvestmentTransaction`, dan `InvestmentValuation`. Idempoten. |
| `verify.sql` | Query read-only: role aktif, status RLS, grant, policy, dan referensi lintas user. |

Urutan pemakaian: `002_hardening.sql` → `004_investments.sql` → `verify.sql`. Jalankan `003` hanya kalau
butuh jaminan di level FK dan menerima konsekuensi drift-nya.

Default privileges untuk role `postgres` (pembuat tabel via Prisma) sudah tidak
lagi memberi grant ke `anon`/`authenticated`. Default milik `supabase_admin`
tidak bisa diubah dari koneksi `postgres` (bukan anggota role itu), jadi kalau
kamu membuat tabel lewat dashboard Supabase, cabut manual sebagai
`supabase_admin`.

Bagian `FORCE ROW LEVEL SECURITY` di akhir `002_hardening.sql` sengaja
dikomentari. Policy yang ada hanya `TO fintrack_app`, jadi kalau diaktifkan,
`postgres` (dipakai login/registrasi lewat `AUTH_DATABASE_URL` dan Prisma CLI)
tidak bisa melihat baris apa pun.

### Referensi lintas user

Policy `userId = current_user_id()` hanya mengamankan kolom `userId`. Pengecekan
foreign key berjalan sebagai owner dan melewati RLS, sehingga tanpa tambahan,
seorang user bisa membuat baris yang menunjuk `accountId`/`categoryId` milik
user lain. `002_hardening.sql` menutup ini lewat `EXISTS` di `WITH CHECK`
(subquery-nya ikut terkena RLS tabel referensi), `003` menawarkannya sebagai
composite FK.

Saat verifikasi di database dev ditemukan **2 baris lama** yang sudah melanggar
(`Transaction` milik `test@labs.id` menunjuk `Account` milik `shiro@labs.id`,
dibuat sebelum RLS aktif). `002` hanya mencegah baris baru dan `003` akan
berhenti di pre-flight selama data itu masih ada. Cek dan perbaiki dulu:

```sql
-- daftar pelanggaran (harus kosong sebelum 003)
SELECT t.id, t."userId" AS trx_owner, t."accountId", a."userId" AS account_owner
FROM public."Transaction" t
JOIN public."Account" a ON a.id = t."accountId"
WHERE a."userId" <> t."userId";
```

## Verifikasi

Cek role yang benar-benar dipakai backend — log saat start:

```
[PrismaService] Database connection role: fintrack_app
[AuthPrismaService] Auth connection role: postgres
```

Untuk simulasi policy, buka koneksi `psql` sebagai `fintrack_app`.

```sql
BEGIN;
  SELECT set_config('app.user_id', '<id-user>', true);
  SELECT count(*) FROM "Transaction";                                  -- hanya milik user itu
  SELECT count(*) FROM "Transaction" WHERE "userId" <> '<id-user>';    -- 0
ROLLBACK;
```

## Catatan performa

Transaksi per request membuat query yang tadinya paralel (`Promise.all` di
dashboard/reports) dieksekusi berurutan pada satu koneksi, karena Prisma
menyerialkan query di dalam transaksi. Ini trade-off yang disengaja demi
konsistensi konteks RLS; hasil dashboard/reports juga di-cache 30 detik per user.
