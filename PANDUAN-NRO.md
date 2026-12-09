# Panduan langkah demi langkah: menghidupkan sistem NRO

Sistem ini ialah salinan sistem SRO (`sppe-sro`) yang telah disesuaikan untuk **Pulau Pinang, Kedah dan Perlis**. Kod sudah siap dan diuji (E2E 37/37 dan 22/22). Panduan ini menerangkan apa yang **anda** perlu buat supaya sistem ini hidup di Cloudflare, sama seperti `sppe-sro.pemantauan.workers.dev`.

Ada dua fasa:

- **Fasa A, mod demo (Langkah 1 hingga 8):** sistem hidup dengan data rekaan, sama seperti SRO sekarang. Log masuk guna kod demo.
- **Fasa B, data sebenar (Langkah 9 hingga 12):** gantikan data rekaan dengan data sebenar dan log masuk Microsoft.

Masa anggaran untuk Fasa A: 30 hingga 45 minit.

---

## Sebelum mula: apa yang anda perlukan

| Perkara | Di mana | Catatan |
|---|---|---|
| Akaun Cloudflare yang sama dengan SRO | dash.cloudflare.com | Subdomain Worker akaun ialah `pemantauan` |
| Node.js 20 atau lebih baharu | nodejs.org | Untuk arahan `npx wrangler` |
| Git | git-scm.com | Untuk klon repo |
| Akses ke repo `whothea-my/nro-sppe-sistem` | GitHub | Repo ini |

---

## Fasa A: mod demo

### Langkah 1: Tentukan siapa Sekretariat

Buka `wrangler.toml` dan tukar baris ini kepada e-mel sebenar Sekretariat **nasional** (yang boleh nampak semua):

```toml
ADMIN_EMAILS = "nama.anda@mpc.gov.my"
```

Lebih daripada seorang: pisahkan dengan koma, contoh `"a@mpc.gov.my,b@mpc.gov.my"`.

> Sekretariat **Wilayah Utara** (yang hanya nampak Pulau Pinang, Kedah dan Perlis) ditambah kemudian di dalam sistem (Langkah 8), bukan di sini.

### Langkah 2: Klon repo dan pasang alat

```bash
git clone https://github.com/whothea-my/nro-sppe-sistem.git
```

```bash
cd nro-sppe-sistem
```

```bash
npm install
```

```bash
npx wrangler login
```

Arahan terakhir membuka pelayar. Log masuk ke akaun Cloudflare yang sama dengan SRO dan tekan **Allow**.

### Langkah 3: Cipta pangkalan data D1

```bash
npx wrangler d1 create nro-sppe
```

Output akan menunjukkan `database_id`, contoh `"a1b2c3d4-...."`. Salin nilai itu ke `wrangler.toml`:

```toml
database_id = "a1b2c3d4-...."
```

> Jangan guna pangkalan data SRO (`pemantauan-mpb`). NRO mesti ada pangkalan data sendiri supaya data dua wilayah tidak bercampur.

### Langkah 4: Muatkan struktur dan data ke D1

Jalankan empat arahan ini **ikut urutan**. Setiap satu mengambil masa beberapa saat hingga seminit.

```bash
npx wrangler d1 execute nro-sppe --remote --file=schema.sql
```

```bash
npx wrangler d1 execute nro-sppe --remote --file=seed.sql
```

```bash
npx wrangler d1 execute nro-sppe --remote --file=seed-data.sql
```

```bash
npx wrangler d1 execute nro-sppe --remote --file=pilot-data.sql
```

- `schema.sql`: jadual, negeri, wilayah dan daerah Pulau Pinang, Kedah dan Perlis.
- `seed.sql`: 3 teras, 15 agenda dan sub-inisiatif MPB.
- `seed-data.sql`: agensi (termasuk agensi negeri utara), KPI dan sasaran.
- `pilot-data.sql`: **data demo rekaan** (14 inisiatif negeri, 19 program, firma, pegawai). Langkau fail ini jika anda terus mahu data sebenar (Fasa B).

Semak data sudah masuk:

```bash
npx wrangler d1 execute nro-sppe --remote --command="SELECT state, COUNT(*) AS firma FROM firms GROUP BY state"
```

Jangkaan untuk data demo: KDH sekitar 266, PLS 13, PNG sekitar 836.

### Langkah 5: Tetapkan rahsia

Tiga rahsia perlu ditetapkan. Setiap arahan akan meminta anda menaip nilai. Nilai tidak dipaparkan dan tidak disimpan dalam repo.

```bash
npx wrangler secret put SESSION_SECRET
```

```bash
npx wrangler secret put CRON_KEY
```

```bash
npx wrangler secret put DEMO_CODE
```

| Rahsia | Nilai | Cara jana |
|---|---|---|
| `SESSION_SECRET` | Rentetan rawak, sekurang-kurangnya 32 aksara | Pengurus kata laluan, atau `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `CRON_KEY` | Rentetan rawak lain, sekurang-kurangnya 32 aksara | Sama seperti di atas (jana sekali lagi, jangan guna nilai yang sama) |
| `DEMO_CODE` | Kod untuk masuk mod demo, sekurang-kurangnya 6 aksara | Pilih sendiri, contoh `NRO2026demo`. Kongsi dengan penguji sahaja |

> Jika `wrangler secret put` mengatakan Worker belum wujud, buat Langkah 6 dahulu, kemudian ulang langkah ini.

### Langkah 6: Deploy

```bash
npx wrangler deploy
```

Arahan ini membina `worker/dist/index.js`, memuat naik Worker `nro-sppe-mpb-sistem`, menyambung D1 dan menetapkan jadual peringatan harian (9 pagi waktu Malaysia).

Pada akhir output, anda akan nampak alamat seperti `https://nro-sppe-mpb-sistem.pemantauan.workers.dev`. Jika alamat itu **berbeza** daripada `APP_URL` dalam `wrangler.toml`, betulkan `APP_URL` dan jalankan `npx wrangler deploy` sekali lagi.

### Langkah 7: Uji

1. Buka `https://nro-sppe-mpb-sistem.pemantauan.workers.dev`.
2. Masukkan `DEMO_CODE`. Senarai akaun demo akan dipaparkan.
3. Semak perkara ini:

| Log masuk sebagai | Semak |
|---|---|
| Sekretariat MPB Pejabat Wilayah Utara | Utama memaparkan inisiatif PNG, KDH, PLS; Pentadbiran → Pelantikan hanya boleh lantik untuk inisiatif negeri utara |
| Pengurusan atasan | Nampak semua, tiada butang ubah |
| Mana-mana PM perintis Wilayah Utara | Boleh isi laporan bulanan dan milestone untuk sub sendiri |
| Program → Peta daerah | Tab Pulau Pinang, Kedah dan Perlis dengan peta daerah |

4. Peringatan harian berjalan sendiri pada 9 pagi. Dalam mod demo e-mel tidak dihantar. Ia hanya direkod dalam jadual `outbox`.

### Langkah 8: Tambah Sekretariat Wilayah Utara yang sebenar (pilihan dalam mod demo)

1. Log masuk sebagai Sekretariat nasional.
2. **Pentadbiran → Pelantikan & pengguna**, kemudian tab **Pengguna**.
3. Isi e-mel, nama dan agensi. Pada **Akses**, pilih **Sekretariat NRO**, kemudian tambah.

Pegawai ini hanya nampak dan boleh melantik untuk inisiatif Pulau Pinang, Kedah dan Perlis.

Fasa A selesai. Sistem NRO kini hidup dalam mod demo, sama seperti SRO.

---

## Fasa B: data sebenar

Buat fasa ini apabila data Wilayah Utara yang sebenar sudah sedia. **Cipta pangkalan data baharu** supaya data rekaan tidak bercampur dengan data sebenar.

### Langkah 9: Sahkan senarai agensi

Buka `data/agencies.csv`. Baris dengan negeri `PNG`, `KDH`, `PLS` serta `MPCNRO` dan `NCIA` ialah **cadangan**. Semak nama rasmi, singkatan dan laman web. Tambah agensi lain yang terlibat. Kemudian jana semula:

```bash
node dev/build-seed.mjs
```

### Langkah 10: Isi templat data sebenar

1. Salin semua fail dari `data/templates/` ke folder baharu `data/import/`. Folder ini tidak dimuat naik ke GitHub kerana mengandungi data peribadi (PDPA).
2. Isi dalam Excel, simpan sebagai CSV:

| Fail | Isi | Catatan |
|---|---|---|
| `sekretariat.csv` | Sekretariat Wilayah Utara | Lajur `region` = `NRO` |
| `pelantikan.csv` | PM dan APM setiap sub-inisiatif | Sekurang-kurangnya seorang (PM atau APM) mesti `@mpc.gov.my` |
| `program.csv` | Program | Lajur `state` = `PNG`, `KDH` atau `PLS` |
| `firma.csv` | Firma peserta | Daerah mesti tepat seperti dalam senarai di bawah |
| `penyertaan.csv` | Firma dalam setiap program dan data sebelum/selepas | |

Nama daerah yang sah:

- **PNG:** Timur Laut, Barat Daya, Seberang Perai Utara, Seberang Perai Tengah, Seberang Perai Selatan
- **KDH:** Baling, Bandar Baharu, Kota Setar, Kuala Muda, Kubang Pasu, Kulim, Langkawi, Padang Terap, Pendang, Pokok Sena, Sik, Yan
- **PLS:** Perlis

3. Semak dan jana `import.sql`:

```bash
node dev/build-import.mjs
```

Jika ada ralat (contoh daerah salah eja), skrip menyenaraikannya dan **tidak** menulis `import.sql`. Betulkan CSV dan jalankan semula.

> **Inisiatif negeri (contoh 1.1.PNG01):** senarai sub-inisiatif Pulau Pinang, Kedah dan Perlis yang sebenar, berserta agensi peneraju, KPI dan sasaran, belum ada templat. Hantar senarai itu (Excel) kepada pembangun untuk dimasukkan.

### Langkah 11: Pangkalan data sebenar

```bash
npx wrangler d1 create nro-sppe-prod
```

Tukar `database_name` dan `database_id` dalam `wrangler.toml` kepada pangkalan data baharu ini. Kemudian muatkan **tanpa** `pilot-data.sql`:

```bash
npx wrangler d1 execute nro-sppe-prod --remote --file=schema.sql
```

```bash
npx wrangler d1 execute nro-sppe-prod --remote --file=seed.sql
```

```bash
npx wrangler d1 execute nro-sppe-prod --remote --file=seed-data.sql
```

```bash
npx wrangler d1 execute nro-sppe-prod --remote --file=import.sql
```

### Langkah 12: Log masuk Microsoft dan e-mel

1. Minta ICT MPC daftarkan aplikasi Microsoft Entra seperti dalam `README-SETUP.md` (Langkah 4), dengan **Redirect URI**:
   `https://nro-sppe-mpb-sistem.pemantauan.workers.dev/auth/callback`
2. Dalam `wrangler.toml`, **buang** baris `DEMO_LOGIN = "1"` dan tambah:

```toml
GRAPH_TENANT_ID = "tenant ID MPC"
AZURE_CLIENT_ID = "client ID aplikasi log masuk"
GRAPH_CLIENT_ID = "client ID aplikasi e-mel"
MAIL_FROM = "peti mel penghantar, contoh sekretariat-mpb@mpc.gov.my"
```

3. Tetapkan dua rahsia lagi:

```bash
npx wrangler secret put AZURE_CLIENT_SECRET
```

```bash
npx wrangler secret put GRAPH_CLIENT_SECRET
```

4. Deploy semula:

```bash
npx wrangler deploy
```

5. Sekretariat (e-mel dalam `ADMIN_EMAILS`) log masuk dengan akaun Microsoft dan semak pelantikan. PM/APM menerima e-mel jemputan.

---

## Sambungan nasional (Halatuju 2035)

Sistem NRO menghantar ringkasan inisiatif negeri (Perlis, Kedah, Pulau Pinang) ke sistem nasional Halatuju 2035 setiap hari selepas cron 9:00 pagi. Ia dipaparkan di Halatuju dalam **Struktur › Negeri**. Yang dihantar: capaian KPI utama, status, laporan lewat, milestone dan bilangan program/firma. Tiada nama atau e-mel pegawai, tiada data firma individu.

1. Jana satu rahsia panjang (contoh `openssl rand -hex 32`). Nilai yang **sama** dipasang di kedua-dua sistem.
2. Halatuju (Cloudflare Pages › halatuju2035 › Settings › Variables and Secrets): tambah rahsia `WILAYAH_KEY_NRO`.
3. Worker NRO: `npx wrangler secret put NASIONAL_KEY` (nilai sama), dan tambah pemboleh ubah `NASIONAL_URL = "https://halatuju-2035.pages.dev/api/wilayah/terima"` dalam `wrangler.toml` › `[vars]`.
4. `npx wrangler deploy`. Tiada butang: ringkasan dihantar automatik sebaik data dikemas kini (maksimum seminit sekali), sejam sekali semasa sistem digunakan, dan setiap hari 9:00 pagi. Status: Pentadbiran › **Sambungan Nasional**.

Jika `NASIONAL_URL` atau `NASIONAL_KEY` tiada, penghantaran dilangkau tanpa ralat. Setiap penghantaran direkod dalam log audit.

## Rujukan pantas

| Mahu | Arahan |
|---|---|
| Deploy selepas ubah kod | `npx wrangler deploy` |
| Lihat log Worker secara langsung | `npx wrangler tail nro-sppe-mpb-sistem` |
| Uji di komputer sendiri (data demo dalam pelayar) | `npm run dev` kemudian buka `http://localhost:8788` |
| Jana semula data demo | `node dev/build-pilot.mjs` |
| Jana semula fail untuk D1 Console (tampal tanpa wrangler) | `node dev/build-console.mjs` → folder `d1-console/` |

## Masalah biasa

| Gejala | Punca dan penyelesaian |
|---|---|
| `wrangler deploy` gagal: database_id tidak sah | Langkah 3 belum disalin ke `wrangler.toml` |
| Halaman log masuk tiada senarai akaun demo | `DEMO_LOGIN` bukan `"1"` atau `DEMO_CODE` kurang 6 aksara (Langkah 5) |
| "Halaman tidak dijumpai" atau data kosong | `pilot-data.sql` atau `seed.sql` belum dimuat (Langkah 4) |
| Daftar firma ditolak: daerah tidak sah | Eja daerah tepat seperti senarai dalam Langkah 10 |
| Log masuk Microsoft: "redirect URI mismatch" | Redirect URI dalam Entra mesti sama tepat dengan `APP_URL` + `/auth/callback` |
