# OPPO Promotor KPI Salary Simulator (versi Netlify)

Aplikasi web dengan server sungguhan: login PIN diverifikasi di server, data tersimpan di
**Netlify Blobs** (bawaan Netlify, tanpa database tambahan). Promotor dan Admin tidak perlu akun
Claude atau akun Netlify; cukup membuka alamat situs.

## Isi paket
- `public/index.html` : tampilan (login, dashboard Promotor, dashboard Admin, simulasi, uji formula)
- `netlify/functions/api.mjs` + `handler.mjs` : API (login, data promotor, master produk, pengaturan)
- `netlify/functions/seed.mjs` : data awal (39 tipe produk, 20 promotor, pengaturan formula)
- `netlify.toml`, `package.json`, `public/_headers` : konfigurasi

## Cara memasang (pilih salah satu)

### A. Lewat GitHub (paling mudah dirawat)
1. Buat repository GitHub baru, unggah seluruh isi folder ini.
2. Di Netlify: **Add new site > Import an existing project**, pilih repository tadi.
3. Pengaturan build biarkan sesuai `netlify.toml`. Lanjutkan ke langkah "Environment variables".

### B. Lewat Netlify CLI
```
npm install
npx netlify-cli login
npx netlify-cli init        # buat situs baru
npx netlify-cli deploy --prod
```
Catatan: fitur seret-dan-lepas (drag and drop) folder di dashboard Netlify tidak cocok untuk paket
ini karena fungsi server membutuhkan `npm install`.

## Environment variables (wajib)
Netlify > Site configuration > Environment variables, tambahkan dua nilai, lalu deploy ulang:

| Nama | Isi |
|---|---|
| `SESSION_SECRET` | teks acak panjang (minimal 16 karakter, disarankan 40+). Dipakai menandatangani sesi login. |
| `ADMIN_SETUP_CODE` | kode rahasia sekali pakai untuk setup Admin pertama. |

## Setup pertama
1. Buka `https://NAMA-SITUS.netlify.app/#login-admin`.
2. Isi **Kode setup** (= `ADMIN_SETUP_CODE`) dan buat **PIN Admin** (minimal 6 karakter).
3. Sistem otomatis membuat 20 promotor (gaji pokok Rp3.805.000, PIN awal **123456**), master produk,
   dan pengaturan formula.
4. Bagikan alamat situs ke tim. Promotor memilih nama di halaman Login Promotor, masuk dengan PIN 123456,
   lalu sebaiknya langsung mengganti PIN di dashboard.

## Keamanan yang sudah ada
- PIN disimpan sebagai hash (scrypt), tidak pernah dikirim ke browser.
- Sesi memakai token bertanda tangan (berlaku 12 jam).
- Promotor hanya menerima dan hanya bisa mengubah datanya sendiri; Admin melihat semua.
- Server memvalidasi semua input (tidak percaya angka dari browser) dan membatasi apa yang boleh diubah promotor
  (transaksi, Avanto, apply, IoT, target jika diizinkan, PIN sendiri). Gaji pokok dan nama hanya Admin.
- Setelah 5 kali PIN salah, akun terkunci 10 menit.
- Setup Admin hanya bisa dilakukan sekali dan memerlukan `ADMIN_SETUP_CODE`.

## Perawatan
- **Lupa PIN Admin:** di Netlify buka Blobs untuk situs ini (store `oppo-kpi`), hapus kunci `cfg`, lalu ulangi
  setup. Data pengaturan akan kembali ke bawaan; data promotor (`pm:...`) tetap ada.
- **Reset PIN promotor:** Admin > Kelola Promotor > Reset PIN (kembali ke 123456).
- **Mengubah data awal** (nama promotor, gaji, produk): edit `seed.mjs` hanya berlaku untuk setup baru.
  Untuk situs yang sudah berjalan, ubah lewat dashboard Admin.
- Data bulan baru: saat ini tidak ada fitur arsip bulanan; reset transaksi dilakukan dengan mengosongkan input
  per promotor atau meminta fitur arsip bulanan ditambahkan.

## Catatan
- Rumus (KPI, insentif, reward, punishment) berjalan di browser dengan fungsi `calc` yang sama untuk Promotor dan Admin.
  Tab Admin > Uji Formula menjalankan 48 skenario uji.
- Data dari versi percobaan di Claude tidak ikut terbawa; situs Netlify mulai dengan data awal bersih.
