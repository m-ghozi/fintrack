# SQL operasional RLS

Script di folder ini **tidak** dijalankan oleh `prisma migrate`. Prisma tidak
memodelkan RLS, policy, maupun constraint yang dibuat manual, sehingga semuanya
dijalankan sekali lewat Supabase SQL Editor dengan role `postgres`.

Prasyarat: script RLS dasar (schema `private`, fungsi
`private.current_user_id()`, policy `*_own`, grant untuk `fintrack_app`) sudah
dijalankan.

| Urutan | File | Sifat |
| --- | --- | --- |
| 1 | `002_hardening.sql` | Idempoten, aman diulang. |
| 2 | `verify.sql` | Read-only, tidak mengubah apa pun. |
| 3 (opsional) | `003_composite_fk_optional.sql` | Baca peringatan di header file. |
| 4 | `004_investments.sql` | Idempoten, aman diulang. Grant + policy tabel investasi. |

## 002_hardening.sql

- **Default privileges**: mencabut grant otomatis Supabase ke `anon` dan
  `authenticated` untuk tabel/sequence/function baru di schema `public`.
- **Policy hardening**: menambahkan `EXISTS` pada `WITH CHECK` policy
  INSERT/UPDATE, sehingga `accountId`, `categoryId`, `savingGoalId`, `debtId`,
  dll. harus menunjuk baris milik user yang sama. Subquery `EXISTS` ikut
  terkena RLS tabel referensinya.

`ALTER DEFAULT PRIVILEGES FOR ROLE postgres` hanya mencabut default milik role
`postgres`. Kalau migration dijalankan oleh role lain, ulangi dengan
`FOR ROLE <role>`.

Di Supabase, `postgres` bukan superuser dan bukan anggota `supabase_admin`,
sehingga blok untuk `supabase_admin` akan di-skip dengan `NOTICE`. Artinya objek
yang dibuat lewat dashboard/SQL Editor (owner `supabase_admin`) masih memakai
default grant lama. Kalau kamu memang membuat tabel di luar `prisma migrate`,
jalankan pencabutan yang sama **sebagai** `supabase_admin`; kalau semua objek
dibuat lewat migration, ini tidak berpengaruh.

## 003_composite_fk_optional.sql

Alternatif tingkat FK untuk bagian policy hardening. Memberi jaminan yang sama,
tetapi constraint manual ini tidak tercatat di `prisma/migrations`, sehingga
`prisma migrate dev` berikutnya bisa mendeteksi drift dan menawarkan reset
database. Pakai hanya kalau alur migration-mu `migrate deploy` (bukan
`migrate dev`). Script ini punya pre-flight: berhenti kalau masih ada referensi
lintas user.

## Catatan

- `FORCE ROW LEVEL SECURITY` sengaja dikomentari di akhir `002_hardening.sql`.
  Policy yang ada hanya `TO fintrack_app`; kalau diaktifkan, role `postgres`
  (dipakai login/registrasi dan Prisma CLI) tidak melihat baris apa pun kecuali
  kamu menambahkan policy admin.
- `verify.sql` query #7 melaporkan referensi lintas user. Angka > 0 berarti ada
  data lama yang perlu dibersihkan sebelum `003` bisa dijalankan.
