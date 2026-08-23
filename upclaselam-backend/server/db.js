const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// ==== Ambil DATABASE_URL dengan beberapa fallback nama variable ====
// Railway kadang expose DATABASE_URL, DATABASE_PUBLIC_URL, atau POSTGRES_URL
// tergantung cara plugin di-attach. Kita coba semua supaya tidak gampang gagal.
const connectionString =
  process.env.DATABASE_URL ||
  process.env.DATABASE_PUBLIC_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRESQL_URL;

if (!connectionString) {
  console.error('====================================================');
  console.error('[db] FATAL: Tidak ada environment variable database yang ditemukan.');
  console.error('[db] Cek salah satu ini harus ada di Railway > Variables:');
  console.error('[db]   DATABASE_URL, DATABASE_PUBLIC_URL, atau POSTGRES_URL');
  console.error('[db] Pastikan juga service Postgres SUDAH ditambahkan di project ini');
  console.error('[db] (klik + New > Database > Add PostgreSQL di Railway).');
  console.error('====================================================');
}

const pool = new Pool({
  connectionString: connectionString || 'postgres://invalid:invalid@localhost:5432/invalid',
  ssl: connectionString && !connectionString.includes('localhost')
    ? { rejectUnauthorized: false }
    : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected error pada idle client:', err.message);
});

// ==== Retry logic: coba connect beberapa kali sebelum menyerah ====
// Ini penting karena Railway kadang butuh beberapa detik sebelum
// service Postgres siap menerima koneksi setelah baru dibuat/redeploy.
async function waitForDb(retries = 10, delayMs = 3000) {
  if (!connectionString) {
    console.warn('[db] Melewati koneksi awal karena DATABASE_URL kosong. Server tetap jalan tapi endpoint DB akan error sampai variable diisi.');
    return false;
  }
  for (let i = 1; i <= retries; i++) {
    try {
      const client = await pool.connect();
      await client.query('SELECT 1');
      client.release();
      console.log('[db] Koneksi database OK.');
      return true;
    } catch (err) {
      console.warn(`[db] Percobaan koneksi ${i}/${retries} gagal: ${err.message}`);
      if (i === retries) {
        console.error('[db] Gagal konek setelah beberapa percobaan. Server tetap jalan (tidak crash), cek DATABASE_URL & status service Postgres di Railway.');
        return false;
      }
      await new Promise((res) => setTimeout(res, delayMs));
    }
  }
  return false;
}

async function initSchema() {
  if (!connectionString) return false;
  try {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(schema);
    console.log('[db] Schema OK (tabel dibuat / sudah ada).');
    return true;
  } catch (err) {
    console.error('[db] Gagal menjalankan schema.sql:', err.message);
    return false;
  }
}

module.exports = { pool, initSchema, waitForDb, hasDbConfigured: !!connectionString };
