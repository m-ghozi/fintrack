# Deploy Fintrack dengan Dokploy

Panduan ini menjelaskan cara men-deploy **frontend** (Vite/static) dan **backend**
(NestJS + Prisma) Fintrack sebagai dua *Application* terpisah di Dokploy, dengan
database PostgreSQL (Supabase) yang sudah dipakai saat ini.

Repo sudah menyertakan file deploy siap pakai:

| File | Fungsi |
| --- | --- |
| `Dockerfile` | Build & serve frontend (multi-stage, nginx) |
| `backend/Dockerfile` | Build & jalankan API NestJS |
| `deploy/nginx.conf` | SPA fallback, gzip, cache asset/PWA |
| `.dockerignore` | Mencegah `node_modules`, `dist`, dan `.env` ikut ke image |

---

## 1. Arsitektur target

```
Internet
  │
  ├── https://app.domain.com   → Dokploy App "web"  (container :80, nginx)
  │        └── bundle statis + VITE_API_URL
  │
  └── https://api.domain.com   → Dokploy App "api"  (container :3001)
           └── NestJS ──► Supabase PostgreSQL (RLS)
```

Dua aplikasi terpisah (bukan Docker Compose) dipilih karena:

- frontend dan backend punya siklus build & restart berbeda;
- domain, env, dan rollback bisa dikelola independen;
- backend tetap satu instance (cache in-process), frontend murah untuk di-scale.

> **Jangan pakai build type `Static`** untuk frontend. Build type itu hanya
> menyalin direktori tanpa menjalankan `vite build`. Gunakan **Dockerfile**
> (direkomendasikan, sudah disediakan) atau Nixpacks dengan *Publish Directory*
> `dist`.

---

## 2. Prasyarat

1. Dokploy sudah terpasang di server dan bisa diakses (mis. `https://dokploy.domain.com`).
2. Server punya Docker + Traefik dari Dokploy, port 80/443 terbuka.
3. DNS:
   - `app.domain.com` → A record ke IP server
   - `api.domain.com` → A record ke IP server
4. Repo GitHub `m-ghozi/fintrack` terhubung ke Dokploy (GitHub App atau Git provider + SSH key).
5. Akses ke database Supabase production (connection string + SQL Editor).

Nilai contoh yang dipakai di dokumen ini:

| Item | Contoh |
| --- | --- |
| Domain web | `fintrack.shirolabs.my.id` |
| Domain API | `api-fintrack.shirolabs.my.id` |
| API base URL | `https://api-fintrack.shirolabs.my.id/api/v1` |

---

## 3. Pilihan database

### Opsi A — tetap Supabase (disarankan)

RLS, role `fintrack_app`, dan policy di `backend/prisma/rls/` sudah dirancang
untuk Supabase. Tidak ada pekerjaan database baru; cukup pastikan environment
production memakai kredensial yang benar.

Lewat Supabase pooler, **username wajib membawa project ref**:

```
postgresql://fintrack_app.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Gunakan port `5432` (session mode) untuk backend long-running seperti ini.

### Opsi B — PostgreSQL milik Dokploy

Bisa, tetapi butuh langkah tambahan:

1. Buat database di Dokploy, catat host/port/internal hostname.
2. Buat role aplikasi terbatas, mis. `fintrack_app`, lalu beri grant seperti di
   `backend/prisma/rls/002_hardening.sql`.
3. Jalankan `002_hardening.sql` → `004_investments.sql` → `verify.sql`.
4. `AUTH_DATABASE_URL` memakai role owner/privileged, `APP_DATABASE_URL` memakai
   `fintrack_app`, dan keduanya **wajib berbeda** (backend menolak boot jika sama).

Jika tidak ada alasan khusus, tetap di Supabase agar tidak perlu menyusun ulang
RLS dan default privileges.

---

## 4. Deploy API (backend)

### 4.1 Buat application

1. **Projects → Create Project**: `fintrack`.
2. Di project tersebut: **Create Service → Application**, nama `api`.
3. Tab **General**:
   - Provider: **GitHub** (atau Git)
   - Repository: `m-ghozi/fintrack`
   - Branch: `main`
   - Build Type: **Dockerfile**
   - Dockerfile Path: `backend/Dockerfile`
   - Docker Context Path: `.`
   - Docker Build Stage: *(kosongkan)*
4. Tab **Advanced → Ports** / domain nanti di tab **Domains**:
   - Container port: `3001`

### 4.2 Environment variables

Tab **Environment** (API):

| Key | Nilai |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | `3001` |
| `DATABASE_URL` | connection string owner (`postgres.<ref>`) — dipakai Prisma migrate |
| `APP_DATABASE_URL` | connection string role `fintrack_app` |
| `AUTH_DATABASE_URL` | connection string privileged (`postgres.<ref>`) |
| `JWT_SECRET` | hasil `openssl rand -hex 48` (jangan pakai secret lama/dev) |
| `JWT_EXPIRES_IN` | `24h` |
| `CORS_ORIGIN` | `https://fintrack.shirolabs.my.id` |

Catatan penting:

- `APP_DATABASE_URL` **tidak boleh** sama dengan `AUTH_DATABASE_URL`. Jika sama,
  backend sengaja `exit(1)` saat start.
- `JWT_SECRET` wajib ada di production. Mengganti nilai ini membuat semua token
  lama invalid (user harus login ulang).
- `CORS_ORIGIN` harus origin lengkap **tanpa trailing slash**. Untuk beberapa
  origin, pisahkan dengan koma: `https://a.com,https://b.com`.
- Jangan menaruh nilai secret di repo atau di build arg.

### 4.3 Domain & TLS

1. Tab **Domains → Add Domain**:
   - Host: `api-fintrack.shirolabs.my.id`
   - Path: `/`
   - Container Port: `3001`
   - HTTPS: aktif, Certificate Provider: Let's Encrypt
2. Simpan lalu **Deploy**.
3. Jika memakai Cloudflare (proxy aktif), set SSL/TLS mode **Full (strict)**.
   Bila issuance Let's Encrypt gagal, matikan proxy (DNS only) sementara sampai
   sertifikat terbit, lalu nyalakan lagi.

### 4.4 Migrasi database

Deployment pertama **harus** menjalankan migrasi sebelum API melayani request.
Pilih salah satu:

**A. Manual dari mesin lokal / CI (disarankan untuk produksi)**

```bash
DATABASE_URL='postgresql://postgres.<ref>:<password>@...:5432/postgres' \
  npx prisma migrate deploy --schema backend/prisma/schema.prisma
```

Lalu deploy aplikasi API di Dokploy. Untuk rilis berikutnya, jalankan lagi
sebelum deploy.

**B. Otomatis saat container start (satu instance)**

Di Dokploy, override command aplikasi API menjadi:

```sh
./node_modules/.bin/prisma migrate deploy --schema backend/prisma/schema.prisma && node backend/dist/main.js
```

Aman untuk satu replika, tetapi jangan dipakai saat scale-out tanpa koordinasi.

Setelah migrasi, jalankan skrip RLS di Supabase SQL Editor (sekali saja, idempoten):

```
002_hardening.sql → 004_investments.sql → verify.sql
```

`verify.sql` harus menunjukkan role `fintrack_app`, RLS aktif, dan tidak ada
grant liar ke `anon`/`authenticated`.

### 4.5 Verifikasi API

```bash
# Endpoint terlindungi: 401 = API hidup dan auth guard bekerja.
curl -sS -o /dev/null -w '%{http_code}\n' https://api-fintrack.shirolabs.my.id/api/v1/auth/me

# Cek log container: harus muncul role database yang benar.
# [PrismaService] Database connection role: fintrack_app
# [AuthPrismaService] Auth connection role: postgres
```

> Backend belum punya endpoint `/health`. Untuk saat ini **matikan health check**
> di Dokploy, atau tambahkan endpoint health sederhana sebelum mengaktifkannya.
> Health check ke `/api/v1/auth/me` akan selalu 401 dan container dianggap gagal.

---

## 5. Deploy Web (frontend)

### 5.1 Buat application

1. Dalam project yang sama: **Create Service → Application**, nama `web`.
2. Tab **General**:
   - Provider: **GitHub**
   - Repository: `m-ghozi/fintrack`
   - Branch: `main`
   - Build Type: **Dockerfile**
   - Dockerfile Path: `Dockerfile`
   - Docker Context Path: `.`
3. Tab **Environment → Build Time Arguments** (khusus build type Dockerfile):

| Key | Nilai |
| --- | --- |
| `VITE_API_URL` | `https://api-fintrack.shirolabs.my.id/api/v1` |

`VITE_API_URL` di-*bake* ke bundle saat build, jadi mengubahnya menuntut
**rebuild + redeploy**, bukan sekadar restart. Wajib menyertakan prefiks
`/api/v1` dan tanpa trailing slash.

Dockerfile sengaja **gagal build** kalau argumen ini kosong:

```
FATAL: VITE_API_URL build arg is required (e.g. https://api.example.com/api/v1)
```

Saat build berhasil, log juga mencetak `Building with VITE_API_URL=...` supaya
nilai yang benar-benar dipakai bisa diverifikasi.

### 5.2 Domain & TLS

1. Tab **Domains → Add Domain**:
   - Host: `fintrack.shirolabs.my.id`
   - Path: `/`
   - Container Port: `80`
   - HTTPS: aktif (Let's Encrypt)
2. Deploy, lalu buka domain di browser.
3. Pastikan `CORS_ORIGIN` di API memuat domain ini (termasuk saat memakai
   `www`, jika ada — tambahkan sebagai origin terpisah).

### 5.3 Verifikasi web

```bash
curl -sSI https://fintrack.shirolabs.my.id/ | head -20
# Harus 200, content-type text/html

curl -sSI https://fintrack.shirolabs.my.id/assets/<file>.js | grep -i cache-control
# Harus public, max-age=31536000, immutable
```

Uji di browser:

- Login berhasil (network request menuju domain API, bukan localhost).
- Refresh di halaman dalam (mis. `/investments`) tidak 404 → SPA fallback benar.
- DevTools → Application → Service Worker aktif, dan setelah deploy baru
  `sw.js` tidak tersangkut cache lama.

---

## 6. Auto deploy

### GitHub App (disarankan)

Hubungkan repository di **Settings → Git Sources → GitHub**, lalu di tiap
Application aktifkan **Auto Deploy**. Setiap push ke `main` memicu build.

### Webhook generik

Salin **Deploy Webhook** dari tab General aplikasi, lalu tambahkan sebagai
webhook repository. Gunakan secret/token bila tersedia.

### Watch paths (monorepo)

Karena satu repo berisi dua aplikasi, batasi trigger agar tidak saling build:

| App | Watch Paths |
| --- | --- |
| `api` | `backend/**`, `package.json`, `package-lock.json` |
| `web` | `src/**`, `public/**`, `index.html`, `vite.config.ts`, `scripts/**`, `package.json`, `package-lock.json` |

Perubahan `package.json`/lockfile memengaruhi keduanya, jadi sertakan di kedua
watch path.

---

## 7. Checklist keamanan produksi

- [ ] `JWT_SECRET` acak kuat dan hanya disimpan di Dokploy env.
- [ ] `APP_DATABASE_URL` ≠ `AUTH_DATABASE_URL`; log start menunjukkan
      `fintrack_app` untuk koneksi data.
- [ ] `CORS_ORIGIN` hanya domain frontend, bukan `*`.
- [ ] RLS `002` + `004` sudah dijalankan dan `verify.sql` bersih.
- [ ] HTTPS aktif di kedua domain; HTTP redirect ke HTTPS.
- [ ] `.env` tidak pernah ikut ke image (sudah dicegah `.dockerignore`).
- [ ] Backup database Supabase aktif.
- [ ] Replika API tetap **1** selama cache masih in-process (lihat catatan).

Catatan teknis:

- **Rate limit per IP**: di belakang Traefik, `req.ip` bisa berisi IP proxy.
  Agar `ThrottlerGuard` membatasi per IP user, tambahkan `app.set('trust proxy', 1)`
  di `backend/src/main.ts` (perubahan kode terpisah).
- **Cache in-process**: `CacheService` hidup di memori proses. Scale-out butuh
  Redis atau sticky session.

---

## 8. Rollback

- Dokploy menyimpan 10 deployment terakhir: tab **Deployments → Rollback**.
- Rollback image **tidak** membatalkan migrasi database. Jika rilis berisi
  migrasi yang tidak kompatibel ke belakang, siapkan migrasi balik / restore
  backup sebelum rollback.
- Frontend aman di-rollback kapan saja; service worker akan update otomatis.

---

## 9. Troubleshooting

| Gejala | Penyebab umum | Solusi |
| --- | --- | --- |
| Container API restart terus | Env production kurang (`JWT_SECRET`, `APP_DATABASE_URL`, `AUTH_DATABASE_URL`) | Cek log; `src/env.ts` sengaja exit saat env wajib kosong |
| `no tenant identifier provided` | Username pooler tanpa project ref | Pakai `role.<ref>@...pooler.supabase.com` |
| 502 dari Traefik | Port domain ≠ port container | API `3001`, web `80` |
| Login sukses tapi semua request 401 | `JWT_SECRET` berubah / beda antar instance | Samakan env, login ulang |
| CORS error di browser | `CORS_ORIGIN` salah/trailing slash | Set origin persis, tanpa `/` di akhir, lalu restart API |
| Asset 404 setelah deploy | Build gagal / publish salah | Cek log build; pastikan Dockerfile web dipakai |
| Perubahan tidak terlihat | Cache `index.html`/SW | Pastikan `deploy/nginx.conf` dipakai; hard refresh sekali |
| Prisma error `libssl` | OpenSSL tidak ada di image | Dockerfile sudah memasang `openssl`; jangan hapus baris itu |
| Build frontend memakai API localhost | `VITE_API_URL` tidak diisi saat build | Isi Build Time Arguments, lalu redeploy |

---

## 10. Ringkasan urutan deploy

1. Siapkan DNS `app` dan `api`.
2. Pastikan migrasi + skrip RLS dijalankan di database.
3. Buat Application **api** (Dockerfile `backend/Dockerfile`, port 3001, env).
4. Tambahkan domain API + HTTPS, deploy, cek `401` di `/api/v1/auth/me`.
5. Buat Application **web** (Dockerfile `Dockerfile`, port 80, build arg `VITE_API_URL`).
6. Tambahkan domain web + HTTPS, deploy.
7. Uji login, navigasi SPA, PWA, dan CORS.
8. Aktifkan auto deploy + watch paths.
