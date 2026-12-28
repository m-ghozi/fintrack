# SQL operasional RLS

Setelah `prisma migrate deploy` selesai, jalankan skrip berikut sebagai role
pemilik tabel (`postgres`), sebelum API menerima request. Gunakan Supabase
SQL Editor atau `psql` untuk PostgreSQL biasa.

| Urutan | File | Fungsi |
| --- | --- | --- |
| 1 | `002_hardening.sql` | Siapkan role, helper, grant, dan policy RLS untuk tabel utama. |
| 2 | `004_investments.sql` | Pasang grant dan policy RLS untuk tabel investasi. |
| 3 | `verify.sql` | Periksa konfigurasi dan data tanpa mengubahnya. |
| Opsional | `003_composite_fk_optional.sql` | Baca peringatan di header file. |

```sh
psql "$OWNER_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f backend/prisma/rls/002_hardening.sql \
  -f backend/prisma/rls/004_investments.sql \
  -f backend/prisma/rls/verify.sql
```

Gunakan URL PostgreSQL biasa untuk `psql`, tanpa parameter khusus Prisma
seperti `schema`. Kedua skrip pemasangan aman dijalankan ulang. Untuk role baru,
atur kata sandi `fintrack_app` lewat perintah interaktif
`\password fintrack_app` di `psql`, lalu simpan kredensial di
`APP_DATABASE_URL`. Gunakan koneksi pemilik tabel untuk `AUTH_DATABASE_URL`.
Periksa hasil nomor 3 dan 4 di `verify.sql`. Keduanya harus kosong.

## 002_hardening.sql

- Membuat `fintrack_app` dan `private.current_user_id()` jika belum tersedia.
- Memberi akses CRUD ke role aplikasi pada tabel utama, mengaktifkan RLS,
  dan memasang policy dengan konteks `app.user_id`.
- Mencabut grant tabel Fintrack dari `PUBLIC`, `anon`, dan `authenticated`
  bila role tersebut tersedia.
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
