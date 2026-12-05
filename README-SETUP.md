# Sistem Pemantauan MPB: panduan setup dan deploy

Aplikasi ini berjalan di **Cloudflare Pages** (laman + Functions) dengan pangkalan data **Cloudflare D1**.
Log masuk guna **Microsoft 365** (semua agensi). E-mel dihantar melalui **Microsoft Graph** daripada peti mel Sekretariat.

## Isi folder

| Fail / folder | Guna |
|---|---|
| `public/` | Laman (index.html, app.css, app.js). Ini "Build output directory". |
| `functions/api/`, `functions/auth/` | Pintu masuk Cloudflare Functions untuk `/api/*` dan `/auth/*`. |
| `lib/` | Logik pelayan: `core.js` (kiraan & kebenaran), `auth.js` (log masuk), `api.js` (data), `mail.js` (e-mel). |
| `schema.sql`, `seed.sql` | Struktur pangkalan data dan 3 teras / agenda / sub-inisiatif + rujukan MPB. |
| `cron-worker.js` | Worker berjadual untuk peringatan automatik. |
| `dev/` | Ujian tempatan sahaja (tidak dideploy). |

## Langkah 1: Repo GitHub (private)

1. Cipta repo **private** baharu, contoh `pemantauan-mpb`. Jangan guna repo SPPE (repo itu public).
2. Muat naik semua isi folder `mpb-app/` ke akar repo (public/, functions/, lib/, schema.sql, seed.sql, cron-worker.js, README-SETUP.md). Folder `dev/` boleh dimuat naik atau tidak.
3. Jangan sekali-kali masukkan rahsia (client secret, SESSION_SECRET) dalam fail. Semua rahsia ditetapkan di Cloudflare.

## Langkah 2: Pangkalan data D1

1. Cloudflare dashboard → **Storage & Databases → D1 → Create database**, nama `pemantauan-mpb`.
2. Buka database → **Console**. Tampal kandungan `schema.sql`, tekan Execute.
3. Tampal kandungan `seed.sql`, tekan Execute (171 item struktur + 87 rujukan MPB).
4. Tampal kandungan `seed-data.sql`, tekan Execute (59 agensi, agensi peneraju bagi 87 sub-inisiatif, 142 KPI SMART dan 1,279 sasaran tahunan 2026–2035).
5. Jika ada data pegawai, program atau firma: lihat **Data dan import** di bawah, kemudian tampal `import.sql`.

## Langkah 3: Projek Cloudflare Pages

1. **Workers & Pages → Create → Pages → Connect to Git**, pilih repo `pemantauan-mpb`.
2. Framework preset: **None**. Build command: *(kosong)*. Build output directory: **`public`**.
3. Selepas dicipta: **Settings → Bindings → Add → D1 database**. Variable name **`DB`**, pilih `pemantauan-mpb`.
4. Alamat awal: `https://pemantauan-mpb.pages.dev` (boleh tambah domain sendiri kemudian).

## Langkah 4: Pendaftaran aplikasi Microsoft Entra (oleh ICT MPC)

Minta ICT daftarkan **dua** aplikasi dalam tenant MPC:

**A. Log masuk (multi-tenant)**
- Supported account types: **Accounts in any organizational directory (Multitenant)**. Ini membolehkan pegawai MITI, MIDA, SME Corp dan lain-lain log masuk dengan akaun agensi mereka.
- Redirect URI (Web): `https://pemantauan-mpb.pages.dev/auth/callback`
- API permissions: Microsoft Graph delegated `openid`, `profile`, `email` (lalai).
- Cipta **client secret**. Simpan Application (client) ID dan secret.
- Nota: sesetengah agensi mungkin perlu admin mereka meluluskan aplikasi kali pertama ("admin consent"). Jika pegawai agensi nampak mesej "Need admin approval", minta ICT agensi itu luluskan.

**B. Penghantaran e-mel (tenant MPC sahaja)**
- Supported account types: **Single tenant**.
- API permissions: Microsoft Graph **Application** `Mail.Send` → **Grant admin consent**.
- Sangat disyorkan: hadkan kepada satu peti mel sahaja dengan *Application Access Policy* (Exchange Online), contoh peti mel `sekretariat-mpb@mpc.gov.my`.
- Cipta client secret.

## Langkah 5: Pemboleh ubah (Pages → Settings → Variables and Secrets, Production)

| Nama | Nilai | Jenis |
|---|---|---|
| `AZURE_CLIENT_ID` | Client ID aplikasi A | text |
| `AZURE_CLIENT_SECRET` | Secret aplikasi A | **secret** |
| `SESSION_SECRET` | Rentetan rawak ≥ 32 aksara (contoh jana dengan pengurus kata laluan) | **secret** |
| `ADMIN_EMAILS` | E-mel Sekretariat pertama, dipisah koma, contoh `nama@mpc.gov.my` | text |
| `APP_URL` | `https://pemantauan-mpb.pages.dev` | text |
| `GRAPH_TENANT_ID` | Tenant ID MPC | text |
| `GRAPH_CLIENT_ID` | Client ID aplikasi B | text |
| `GRAPH_CLIENT_SECRET` | Secret aplikasi B | **secret** |
| `MAIL_FROM` | Peti mel penghantar, contoh `sekretariat-mpb@mpc.gov.my` | text |
| `CRON_KEY` | Rentetan rawak ≥ 32 aksara | **secret** |

Jangan tetapkan `DEV_LOGIN` atau `LOCAL_HARNESS` di Cloudflare. Ia untuk ujian tempatan sahaja (dan `DEV_LOGIN` hanya berfungsi pada `localhost`).

Selepas menetapkan pemboleh ubah: **Deployments → Retry deployment** supaya nilai baharu digunakan.

Jika GRAPH_* belum ada, sistem tetap berjalan. E-mel hanya direkod dalam jadual `outbox` (D1 Console) dengan status "belum disetup".

## Langkah 6: Peringatan automatik (Worker berjadual)

1. **Workers & Pages → Create → Worker**, nama `pemantauan-mpb-cron`. Gantikan kod dengan `cron-worker.js`, Deploy.
2. Settings → Variables: `APP_URL` (sama seperti di atas) dan `CRON_KEY` (secret, **sama** dengan projek Pages).
3. Settings → Triggers → **Cron Triggers → Add**: `0 1 * * *` (9:00 pagi waktu Malaysia setiap hari).
4. Worker memanggil `/api/cron`. Sistem menghantar sekali sahaja bagi setiap bulan tertunggak:
   - lewat 1 bulan → PM dan APM;
   - lewat 2 bulan atau lebih → PM, APM dan PM/APM teras/agenda di atasnya.

## Langkah 7: Mula guna

1. Sekretariat (e-mel dalam `ADMIN_EMAILS`) log masuk. Akaun dicipta automatik sebagai Sekretariat.
2. **Pengguna**: tambah Sekretariat lain jika perlu.
3. **Pelantikan**: lantik PM dan APM bagi teras, agenda dan sub-inisiatif. Peraturan: kedua-duanya wajib, dua orang berbeza, sekurang-kurangnya seorang pegawai `@mpc.gov.my`. Setiap pegawai yang dilantik menerima e-mel jemputan.
4. PM/APM log masuk → isi butiran, KPI SMART (1–5, satu utama) dan sasaran tahunan → **Hantar** → lapor kemajuan setiap bulan sebelum hari ke-5 bulan berikutnya.
5. PM/APM teras/agenda melihat semua sub-inisiatif di bawahnya dan memberi ulasan. PM/APM sub-inisiatif membalas.
6. PM/APM boleh menjemput **viewer** (lihat sahaja) untuk sub-inisiatif mereka.

## Peranan dan kebenaran

| Peranan | Lihat | Kemas kini | Ulasan |
|---|---|---|---|
| Sekretariat MPC | Semua | Pelantikan, pengguna, peringatan | Tidak |
| Sekretariat wilayah (contoh SRO) | Rangka kerja nasional dan inisiatif negeri di bawah pejabatnya | Pelantikan dan peringatan bagi inisiatif negerinya | Tidak |
| PM/APM teras atau agenda | Semua di bawahnya | Tidak | Mula ulasan dan balas |
| PM/APM sub-inisiatif | Sub-inisiatif sendiri | Butiran, KPI, sasaran, laporan bulanan, pencapaian, viewer | Balas sahaja |
| Viewer | Sub-inisiatif yang dijemput | Tidak | Tidak nampak ulasan |

**Pengasingan negeri.** PIC inisiatif negeri (contoh `1.1.MLK01`) hanya nampak inisiatif, program, peta dan firma negerinya. Ini termasuk carian, loceng, aktiviti, Ringkasan eksekutif dan eksport CSV. Daftar firma bagi pegawai yang dilantik dihadkan kepada:
- firma di negeri inisiatif mereka;
- firma dalam program yang mereka boleh lihat;
- firma yang mereka daftar sendiri.

Sekretariat wilayah nampak firma negeri di bawah wilayahnya sahaja. Untuk mengelak pendaftaran berganda, carian dengan nombor SSM penuh tetap menemui firma di negeri lain, tetapi hanya nama, SSM dan negeri dipaparkan.

Semua peraturan ini disemak di pelayan, bukan hanya di skrin. Setiap perubahan direkod dalam jadual `audit`.

Struktur teras, agenda dan sub-inisiatif (termasuk inisiatif negeri seperti `2.4.JHR01`) ditetapkan dalam `seed.sql` dan tidak diubah melalui laman web.

## Ujian tempatan (komputer ini)

Dalam Claude Code: jalankan konfigurasi `mpb-app`, atau dalam terminal `node dev/server.mjs` dari folder `mpb-app` (pelayan di `http://localhost:8788`, perlu Node sahaja). Pangkalan data ujian disimpan dalam browser sahaja.
Pada skrin log masuk: **Isi data contoh**, kemudian log masuk sebagai mana-mana akaun ujian. **Set semula pangkalan data** untuk mula semula.

## Data dan import

Semua data rujukan disimpan sebagai CSV dalam `data/` supaya Sekretariat boleh menyemak dan membetulkannya dalam Excel.

| Fail | Kandungan | Status |
|---|---|---|
| `data/agencies.csv` | Kementerian, agensi dan badan pelaksana (persekutuan dan Johor) | Nama rasmi; semak jika ada penstrukturan semula kementerian |
| `data/node-agencies.csv` | Agensi peneraju dan rakan bagi 87 sub-inisiatif | **Cadangan**: perlu disahkan Sekretariat |
| `data/kpi-mpb.csv` | 142 KPI SMART: nama, unit, jenis, arah, nilai asas, sasaran 2030 dan 2035, sumber data | Sasaran daripada fail MPB; nilai asas yang belum diterbitkan dibiarkan kosong |

Selepas menyunting CSV: `node dev/build-seed.mjs` menjana semula `seed-data.sql`. Ia selamat dijalankan semula: KPI yang sudah wujud tidak digandakan, dan KPI yang telah diubah oleh PM/APM tidak ditimpa.

Sasaran tahunan dijana begini:
- KPI **kiraan** (jumlah semua bulan, contoh bilangan firma): sasaran 2030 dan 2035 ialah jumlah terkumpul. 2026–2030 naik beransur (10%, 15%, 20%, 25%, 30%), 2031–2035 sama rata.
- KPI **kadar** (nilai terkini, contoh %): garis lurus dari nilai asas ke sasaran 2030, kemudian ke 2035. Jika nilai asas 2025 belum diketahui, hanya 2030–2035 diisi; PM/APM mengisi 2026–2029 selepas nilai asas disahkan.
- **Arah**: kebanyakan KPI "naik" (lebih tinggi lebih baik). KPI "turun" (contoh tempoh kutipan bayaran dalam hari) dikira sebagai sasaran ÷ pencapaian.

66 sub-inisiatif (keutamaan Sederhana dan Rendah) belum mempunyai nama dalam `seed.sql`, jadi belum ada KPI. Tambah nama dan KPI apabila fail MPB penuh diterima.

### Program dan firma di laman

- Halaman sub-inisiatif ada bahagian **Program dan firma peserta**. PM/APM sub-inisiatif itu (dan Sekretariat) menambah program: kod, agensi pelaksana, kaedah, tempoh, bajet dan sasaran firma.
- Menu **Firma**: daftar firma ikut nombor SSM. Saiz dikira automatik. Butiran hubungan hanya dilihat dan diisi oleh Sekretariat (PDPA).
- Halaman program: tambah firma peserta dengan jualan, nilai ditambah dan pekerja sebelum dan selepas. Laman mengira perubahan produktiviti setiap firma dan purata program.
- Agensi peneraju dan rakan dipaparkan di bawah tajuk sub-inisiatif, bertanda "cadangan" sehingga Sekretariat menetapkan `confirmed = 1` dalam jadual `node_agencies`.

### Import pegawai, program dan firma

1. Salin templat dari `data/templates/` ke folder `data/import/` (folder ini **tidak** dimuat naik ke GitHub kerana mengandungi data peribadi).
2. Isi dalam Excel, simpan sebagai CSV UTF-8:
   - `sekretariat.csv`: e-mel, nama, pejabat wilayah (kosong = nasional, atau `SRO`, `NRO`).
   - `pelantikan.csv`: kod nod, PM atau APM, e-mel, nama, kod agensi. Peraturan sama seperti di laman: kedua-dua PM dan APM, dua orang berbeza, sekurang-kurangnya seorang `@mpc.gov.my`.
   - `program.csv`: program di bawah sub-inisiatif (kod unik, contoh `PHC-JHR-2026`), agensi, negeri, kaedah, tarikh, bajet, sasaran firma.
   - `firma.csv`: nombor SSM 12 digit, nama, negeri, daerah, seksyen dan kod MSIC, pekerja, jualan tahunan. Saiz (mikro/kecil/sederhana/besar) dikira automatik ikut definisi PKS SME Corp.
   - `penyertaan.csv`: firma dalam program, dengan jualan, nilai ditambah dan pekerja sebelum dan selepas (produktiviti = nilai ditambah ÷ pekerja).
3. `node dev/build-import.mjs` menyemak setiap baris. Jika ada ralat, ia menyenaraikan fail dan nombor baris, dan tiada apa ditulis. Jika lulus, ia menulis `data/import/import.sql`.
4. Tampal `import.sql` dalam D1 Console. Ia selamat dijalankan semula (kemas kini, bukan gandaan).

Pelantikan melalui import tidak menghantar e-mel jemputan. Maklumkan pegawai secara berasingan, atau lantik melalui **Pelantikan** di laman untuk e-mel automatik.

## Penyelenggaraan

- Tukar tarikh akhir laporan atau domain MPC: D1 Console, `UPDATE settings SET value = ... WHERE key = 'deadline_day'` (atau `mpc_domain`).
- Tukar PM/APM: **Pelantikan → Tukar**. Pelantikan lama ditamatkan dan disimpan dalam sejarah.
- Pegawai bersara/bertukar: lantik pengganti dahulu, kemudian **Pengguna → Nyahaktif**.
- Sandaran data: D1 → database → **Time Travel** (pemulihan hingga 30 hari) atau eksport dari Console.
- Eksport laporan: butang **Muat turun CSV** pada halaman Pemantauan.

## Ciri baharu (Dis 2026)

- **Navigasi**: Utama · Inisiatif · Program ▾ (Senarai program, Firma peserta, Peta liputan daerah) · Milestone · Kemas kini saya (PM/APM sahaja) · Pentadbiran ▾ (Pelantikan & pengguna, Peringatan, Log audit) · Cari (Ctrl+K) · loceng · akaun.
- **Laman Utama**: ringkasan eksekutif (4 angka, 5 paling ketinggalan dan 5 paling cemerlang), tindakan seterusnya, kemas kini terkini, kemajuan teras dan satu baris milestone.
- **Inisiatif** (dahulu "Pemantauan"): struktur teras → agenda → sub-inisiatif.
- **Program**: semua program dalam skop, tapisan, tambah program, dan KPI SMART setiap program yang dipautkan kepada KPI sub-inisiatif.
- **Peta liputan daerah**: Johor dan Melaka, firma dan program mengikut daerah.
- **Firma peserta**: senarai penyertaan yang datanya belum lengkap (daerah, MSIC, data asas, data selepas program).
- **Milestone**: kemajuan semasa, senarai lewat, milestone seterusnya dan kalendar.
- **Kemas kini saya**: sub-inisiatif dan program milik PM/APM, status update tempoh semasa, butang terus ke borang. Bilangan yang perlu tindakan ditunjuk pada menu.
- **Aktiviti** (dari loceng, "Lihat semua aktiviti"): kemas kini 30 hari lalu dengan tapisan jenis.
- **Laporan bulanan bertab**: tab pertama isi semua KPI untuk satu bulan; satu tab bagi setiap KPI; jadual tahunan.
- **Loceng notifikasi**: ulasan, balasan, update, milestone hampir tiba, tarikh akhir update.
- **Pentadbiran → Log audit** (Sekretariat nasional).
- **Pengurusan atasan**: jadual `exec_viewers`; pengguna di dalamnya nampak semua, lihat sahaja.
- Sempadan daerah dalam `lib/geo.js`: OpenStreetMap admin_level=6, © penyumbang OpenStreetMap, ODbL.

Pangkalan data sedia ada perlu jadual baharu: jalankan semula `schema.sql` (semua `CREATE ... IF NOT EXISTS`, selamat diulang).
