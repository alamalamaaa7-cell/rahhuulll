# UpclaseLam Backend

Backend Express + Postgres untuk UpclaseLam. Didesain supaya **tidak crash** walaupun environment variable belum lengkap saat deploy pertama kali di Railway.

## Cara Deploy ke Railway

1. Push folder ini ke GitHub repo (terpisah dari frontend, atau di sub-folder `backend/`).
2. Di Railway, buat/gunakan project → **+ New → GitHub Repo** → pilih repo ini.
3. **Tambahkan Postgres**: di project yang sama, klik **+ New → Database → Add PostgreSQL**.
   - Ini WAJIB dilakukan dulu sebelum service backend bisa connect. Kalau service Postgres belum ada, `DATABASE_URL` reference tidak akan resolve, walaupun sudah diisi manual sekalipun.
4. Buka service backend kamu → tab **Variables** → klik **New Variable**:
   - Nama: `DATABASE_URL`
   - Value: klik ikon `{}` (Add Reference) → pilih service **Postgres** → pilih `DATABASE_URL`
5. Isi variable lain (lihat `.env.example`):
   - `JWT_SECRET` — generate dengan `openssl rand -hex 32` atau string acak panjang apapun
   - `ADMIN_EMAIL` — email yang otomatis jadi admin
   - `FRONTEND_URL` — URL Vercel frontend kamu, contoh `https://upclaselam.vercel.app`
   - `NODE_ENV` = `production`
   - (Opsional) `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` — kalau belum ada, login Google otomatis nonaktif tanpa bikin server crash; email/password tetap jalan.
6. Redeploy service.
7. Cek `https://NAMA-SERVICE-KAMU.up.railway.app/api/health` — kalau muncul `{"status":"ok","db":"connected"}` berarti sudah beres.

## Setup Google OAuth (opsional, kalau mau aktifkan)

1. Buka https://console.cloud.google.com/apis/credentials
2. Buat **OAuth Client ID** tipe **Web application**
3. Authorized redirect URI: `https://NAMA-SERVICE-KAMU.up.railway.app/api/auth/google/callback`
4. Copy Client ID & Client Secret ke Variables Railway (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`)
5. Set `GOOGLE_CALLBACK_URL` sama persis dengan redirect URI di atas
6. Redeploy

## Deploy Frontend ke Vercel

Frontend (file HTML) tinggal di-deploy sebagai static site di Vercel. Pastikan di dalam HTML, semua `fetch()` ke backend mengarah ke URL Railway backend kamu (bukan localhost), dan gunakan `credentials: 'include'` supaya cookie JWT ikut terkirim (contoh sudah ada di `frontend-api-patch.js`).

## Kenapa desain ini "anti-bug" saat install

- Server **listen port dulu**, baru connect ke DB di background — jadi Railway tidak akan menganggap deploy gagal hanya karena DB belum siap.
- Kalau `DATABASE_URL` kosong, server **tetap hidup**, hanya endpoint API yang mengembalikan pesan error jelas (503), bukan crash total.
- Ada retry logic (10x percobaan, jeda 3 detik) untuk kondisi Postgres baru saja dibuat dan belum fully ready.
- `schema.sql` aman dijalankan berkali-kali (`IF NOT EXISTS`), jadi redeploy berulang tidak bikin error "table already exists".
- Fallback nama variable (`DATABASE_URL`, `DATABASE_PUBLIC_URL`, `POSTGRES_URL`) mengantisipasi variasi cara Railway expose koneksi.

## Endpoint yang tersedia

| Method | Path | Keterangan |
|---|---|---|
| POST | `/api/auth/register` | Daftar akun email/password |
| POST | `/api/auth/login` | Login email/password |
| GET | `/api/auth/google` | Mulai login Google (kalau diaktifkan) |
| GET | `/api/auth/me` | Data user yang sedang login |
| POST | `/api/auth/logout` | Logout |
| POST | `/api/admin/grant-vip` | (admin) kasih VIP ke user |
| POST | `/api/admin/revoke-vip` | (admin) cabut VIP |
| GET | `/api/admin/users` | (admin) list user VIP |
| GET | `/api/admin/login-history` | (admin) riwayat login |
| GET | `/api/admin/stats` | (admin) statistik |
| GET | `/api/settings/qris` | Ambil gambar QRIS aktif |
| POST | `/api/admin/settings/qris` | (admin) update gambar QRIS |
| GET | `/api/health` | Cek status koneksi database |
