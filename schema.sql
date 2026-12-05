-- Sistem Pemantauan MPB: skema pangkalan data (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '',
  org TEXT NOT NULL DEFAULT '', is_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  admin_region TEXT, -- NULL = Sekretariat nasional; kod pejabat (contoh SRO) = Sekretariat wilayah
  tid TEXT, oid TEXT, created_at TEXT NOT NULL, last_login TEXT);
-- Pejabat wilayah MPC dan negeri di bawahnya. Negeri ialah peringkat data (DOSM terbit ikut negeri).
CREATE TABLE IF NOT EXISTS regions(code TEXT PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS states(code TEXT PRIMARY KEY, name TEXT NOT NULL, region TEXT, sort INTEGER NOT NULL DEFAULT 0);
-- level 1 teras, 2 agenda (rangka kerja nasional); 3 sub-inisiatif (state NULL = nasional, atau kod negeri seperti 2.4.JHR01).
-- Struktur ditetapkan oleh Sekretariat semasa persediaan (seed), tidak diubah melalui laman web.
CREATE TABLE IF NOT EXISTS nodes(
  id TEXT PRIMARY KEY, level INTEGER NOT NULL, parent TEXT, name TEXT NOT NULL DEFAULT '',
  mk INTEGER, lb TEXT, sort INTEGER NOT NULL DEFAULT 0,
  state TEXT, lead_agency TEXT);
CREATE INDEX IF NOT EXISTS ix_node_state ON nodes(state);
CREATE TABLE IF NOT EXISTS mpb_ref(node_id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS appointments(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('PM','APM')),
  user_id INTEGER NOT NULL, start_at TEXT NOT NULL, end_at TEXT, by_user INTEGER);
CREATE INDEX IF NOT EXISTS ix_appt_node ON appointments(node_id, end_at);
CREATE INDEX IF NOT EXISTS ix_appt_user ON appointments(user_id, end_at);
CREATE TABLE IF NOT EXISTS details(
  node_id TEXT PRIMARY KEY, kpi_text TEXT, hasil TEXT, kelas TEXT, unit TEXT,
  u30 REAL, u35 REAL, rm REAL, k30 REAL, k35 REAL, pe30 REAL, pe35 REAL, atr REAL, dd REAL,
  just TEXT, nota TEXT, submitted_at TEXT, updated_at TEXT, updated_by INTEGER);
CREATE TABLE IF NOT EXISTS kpis(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'kiraan' CHECK(type IN ('kiraan','kadar')), baseline REAL, baseline_year INTEGER,
  source TEXT, is_primary INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT,
  kind TEXT NOT NULL DEFAULT 'output' CHECK(kind IN ('output','outcome')),
  direction TEXT NOT NULL DEFAULT 'naik' CHECK(direction IN ('naik','turun')));
CREATE INDEX IF NOT EXISTS ix_kpi_node ON kpis(node_id);
CREATE TABLE IF NOT EXISTS targets(kpi_id INTEGER NOT NULL, year INTEGER NOT NULL, target REAL NOT NULL, PRIMARY KEY(kpi_id, year));
CREATE TABLE IF NOT EXISTS monthly(
  kpi_id INTEGER NOT NULL, year INTEGER NOT NULL, month INTEGER NOT NULL, value REAL NOT NULL,
  note TEXT, by_user INTEGER, at TEXT NOT NULL, PRIMARY KEY(kpi_id, year, month));
CREATE TABLE IF NOT EXISTS milestones(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, name TEXT NOT NULL, due TEXT,
  status TEXT NOT NULL DEFAULT 'Belum mula', done_at TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, parent_id INTEGER, user_id INTEGER NOT NULL,
  role_label TEXT, body TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS viewers(node_id TEXT NOT NULL, user_id INTEGER NOT NULL, invited_by INTEGER, at TEXT NOT NULL, PRIMARY KEY(node_id, user_id));
CREATE TABLE IF NOT EXISTS reminders(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, period TEXT, at TEXT NOT NULL, by_user INTEGER);
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, error TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO settings(key, value) VALUES ('deadline_day','5'), ('mpc_domain','mpc.gov.my');
-- Pejabat wilayah MPC yang disahkan setakat ini. Sekretariat wilayah hanya melihat inisiatif negeri di bawah pejabatnya.
INSERT OR IGNORE INTO regions(code, name, sort) VALUES ('SRO','Pejabat Wilayah Selatan',1), ('NRO','Pejabat Wilayah Utara',2);
INSERT OR IGNORE INTO states(code, name, region, sort) VALUES
 ('JHR','Johor','SRO',1), ('MLK','Melaka','SRO',2), ('KDH','Kedah','NRO',3), ('PLS','Perlis','NRO',4), ('PNG','Pulau Pinang','NRO',5),
 ('PRK','Perak',NULL,6), ('SGR','Selangor',NULL,7), ('KUL','W.P. Kuala Lumpur',NULL,8), ('PJY','W.P. Putrajaya',NULL,9),
 ('NSN','Negeri Sembilan',NULL,10), ('PHG','Pahang',NULL,11), ('TRG','Terengganu',NULL,12), ('KTN','Kelantan',NULL,13),
 ('SBH','Sabah',NULL,14), ('SWK','Sarawak',NULL,15), ('LBN','W.P. Labuan',NULL,16);

-- ===== Rujukan dan modul program/firma =====
-- Kementerian, agensi dan badan pelaksana (sumber: data/agencies.csv).
CREATE TABLE IF NOT EXISTS agencies(
  code TEXT PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL DEFAULT '', parent TEXT,
  kind TEXT NOT NULL DEFAULT 'agensi' CHECK(kind IN ('kementerian','agensi','badan','negeri','pbt','industri')),
  state TEXT, website TEXT, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
-- Agensi peneraju dan rakan bagi setiap nod. confirmed = 0 bermaksud cadangan, belum disahkan Sekretariat.
CREATE TABLE IF NOT EXISTS node_agencies(
  node_id TEXT NOT NULL, agency_code TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('peneraju','rakan')),
  confirmed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(node_id, agency_code));
CREATE INDEX IF NOT EXISTS ix_na_agency ON node_agencies(agency_code);
-- Seksyen MSIC 2008 (DOSM).
CREATE TABLE IF NOT EXISTS msic_sections(code TEXT PRIMARY KEY, name TEXT NOT NULL);
-- Daerah bagi negeri yang sedang dilaksanakan.
CREATE TABLE IF NOT EXISTS districts(state TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(state, name));
-- Definisi PKS SME Corp (berkuat kuasa 2014): firma ialah saiz terkecil yang mana jualan ATAU pekerja dipenuhi.
CREATE TABLE IF NOT EXISTS sme_size_rules(
  sector_group TEXT NOT NULL CHECK(sector_group IN ('pembuatan','perkhidmatan')), size TEXT NOT NULL CHECK(size IN ('mikro','kecil','sederhana')),
  max_sales_rm REAL NOT NULL, max_employees INTEGER NOT NULL, PRIMARY KEY(sector_group, size));
-- Program yang dijalankan di bawah sub-inisiatif (contoh: satu kohort Productivity Health Check Johor 2026).
CREATE TABLE IF NOT EXISTS programs(
  id INTEGER PRIMARY KEY, node_id TEXT NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  agency_code TEXT, state TEXT, delivery TEXT NOT NULL DEFAULT 'lain'
    CHECK(delivery IN ('diagnostik','latihan','khidmat nasihat','geran','pembiayaan','platform','pensijilan','kawal selia','infrastruktur','lain')),
  description TEXT, start_date TEXT, end_date TEXT, budget_rm REAL, target_firms INTEGER,
  status TEXT NOT NULL DEFAULT 'dirancang' CHECK(status IN ('dirancang','aktif','selesai','ditangguh')),
  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_prog_node ON programs(node_id);
-- Firma penerima manfaat. ssm_no = nombor pendaftaran SSM (format baharu 12 digit).
CREATE TABLE IF NOT EXISTS firms(
  id INTEGER PRIMARY KEY, ssm_no TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  state TEXT, district TEXT, msic_section TEXT, msic_code TEXT, sector_group TEXT CHECK(sector_group IN ('pembuatan','perkhidmatan')),
  size TEXT CHECK(size IN ('mikro','kecil','sederhana','besar')), employees INTEGER, annual_sales_rm REAL,
  bumiputera INTEGER NOT NULL DEFAULT 0, contact_name TEXT, contact_email TEXT,
  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_firm_state ON firms(state, district);
-- Penyertaan firma dalam program, dengan ukuran sebelum dan selepas.
-- Produktiviti buruh = nilai ditambah / pekerja. Perubahan % dikira daripada base_* dan post_*.
CREATE TABLE IF NOT EXISTS participations(
  id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, firm_id INTEGER NOT NULL, joined_on TEXT,
  status TEXT NOT NULL DEFAULT 'berdaftar' CHECK(status IN ('berdaftar','aktif','tamat','tarik diri')),
  base_year INTEGER, base_sales_rm REAL, base_value_added_rm REAL, base_employees INTEGER,
  post_year INTEGER, post_sales_rm REAL, post_value_added_rm REAL, post_employees INTEGER,
  note TEXT, by_user INTEGER, at TEXT NOT NULL, UNIQUE(program_id, firm_id));
CREATE INDEX IF NOT EXISTS ix_part_firm ON participations(firm_id);
-- KPI SMART program: khusus (nama), boleh diukur (unit, asas, sasaran, cara ukur), berkaitan (link_kpi_id kepada KPI sub-inisiatif,
-- yang menyumbang kepada objektif teras MPB), bertempoh (due). actual dikemas kini oleh PM/APM.
CREATE TABLE IF NOT EXISTS program_kpis(
  id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, name TEXT NOT NULL, unit TEXT, kind TEXT NOT NULL DEFAULT 'output' CHECK(kind IN ('output','outcome')),
  direction TEXT NOT NULL DEFAULT 'naik' CHECK(direction IN ('naik','turun')), baseline REAL, target REAL NOT NULL, due TEXT NOT NULL,
  actual REAL, actual_at TEXT, measure TEXT, link_kpi_id INTEGER, sort INTEGER NOT NULL DEFAULT 0, by_user INTEGER, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_pkpi_prog ON program_kpis(program_id);
-- Pengurusan atasan (contoh Menteri, KSU): lihat semua, tidak mengubah apa-apa.
CREATE TABLE IF NOT EXISTS exec_viewers(user_id INTEGER PRIMARY KEY, title TEXT, at TEXT NOT NULL);
-- Notifikasi: masa terakhir pengguna membuka loceng.
CREATE TABLE IF NOT EXISTS notif_seen(user_id INTEGER PRIMARY KEY, at TEXT NOT NULL);
-- Acara program (bengkel, latihan, lawatan): objektif dan agenda. Satu program boleh ada beberapa acara (contoh kohort).
-- objectives = JSON senarai teks; days = JSON [{date, rows:[{time, title, who, desc, kind}]}]; kind: sesi | rehat | tamat.
CREATE TABLE IF NOT EXISTS program_events(
  id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, title TEXT NOT NULL, subtitle TEXT, venue TEXT, date_from TEXT, date_to TEXT,
  objectives TEXT NOT NULL DEFAULT '[]', days TEXT NOT NULL DEFAULT '[]', template TEXT,
  status TEXT NOT NULL DEFAULT 'draf' CHECK(status IN ('draf','muktamad')), by_user INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_pev_prog ON program_events(program_id);

INSERT OR IGNORE INTO msic_sections(code, name) VALUES
 ('A','Pertanian, perhutanan dan perikanan'), ('B','Perlombongan dan pengkuarian'), ('C','Pembuatan'),
 ('D','Bekalan elektrik, gas, wap dan pendingin udara'), ('E','Bekalan air; pembetungan, pengurusan sisa dan aktiviti pemulihan'),
 ('F','Pembinaan'), ('G','Perdagangan borong dan runcit; pembaikan kenderaan bermotor dan motosikal'), ('H','Pengangkutan dan penyimpanan'),
 ('I','Penginapan dan aktiviti perkhidmatan makanan dan minuman'), ('J','Maklumat dan komunikasi'), ('K','Aktiviti kewangan dan insurans/takaful'),
 ('L','Aktiviti hartanah'), ('M','Aktiviti profesional, saintifik dan teknikal'), ('N','Aktiviti pentadbiran dan khidmat sokongan'),
 ('O','Pentadbiran awam dan pertahanan; aktiviti keselamatan sosial wajib'), ('P','Pendidikan'), ('Q','Aktiviti kesihatan kemanusiaan dan kerja sosial'),
 ('R','Kesenian, hiburan dan rekreasi'), ('S','Aktiviti perkhidmatan lain'), ('T','Aktiviti isi rumah sebagai majikan'),
 ('U','Aktiviti badan dan pertubuhan luar wilayah');
INSERT OR IGNORE INTO districts(state, name) VALUES
 ('PNG','Timur Laut'), ('PNG','Barat Daya'), ('PNG','Seberang Perai Utara'), ('PNG','Seberang Perai Tengah'), ('PNG','Seberang Perai Selatan'),
 ('KDH','Baling'), ('KDH','Bandar Baharu'), ('KDH','Kota Setar'), ('KDH','Kuala Muda'), ('KDH','Kubang Pasu'), ('KDH','Kulim'),
 ('KDH','Langkawi'), ('KDH','Padang Terap'), ('KDH','Pendang'), ('KDH','Pokok Sena'), ('KDH','Sik'), ('KDH','Yan'),
 ('PLS','Perlis');
INSERT OR IGNORE INTO sme_size_rules(sector_group, size, max_sales_rm, max_employees) VALUES
 ('pembuatan','mikro',299999.99,4), ('pembuatan','kecil',14999999.99,74), ('pembuatan','sederhana',50000000,200),
 ('perkhidmatan','mikro',299999.99,4), ('perkhidmatan','kecil',2999999.99,29), ('perkhidmatan','sederhana',20000000,75);
