const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('./db');
const { signToken, requireAuth, requireAdmin } = require('./auth');

const router = express.Router();

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').toLowerCase();

function checkDb(req, res, next) {
  if (!pool || pool.ended) {
    return res.status(503).json({ error: 'Database belum siap. Cek konfigurasi DATABASE_URL di server.' });
  }
  next();
}
router.use(checkDb);

async function recordLogin(email, method) {
  await pool.query(
    'INSERT INTO login_history (email, method) VALUES ($1, $2)',
    [email.toLowerCase(), method]
  );
}

function roleForEmail(email) {
  return email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user';
}

function setAuthCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

// ================= AUTH: Register (email/password) =================
router.post('/auth/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email dan password wajib diisi.' });

    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email sudah terdaftar. Silakan login.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const role = roleForEmail(email);
    const result = await pool.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id, email, role, package, vip_expires_at',
      [email.toLowerCase(), hash, role]
    );
    const user = result.rows[0];
    await recordLogin(email, 'Email/Password (Daftar)');

    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({ user, token });
  } catch (err) {
    console.error('[register]', err.message);
    res.status(500).json({ error: 'Gagal mendaftar. Coba lagi.' });
  }
});

// ================= AUTH: Login (email/password) =================
router.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email dan password wajib diisi.' });

    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    const user = result.rows[0];
    if (!user || !user.password_hash) {
      return res.status(401).json({ error: 'Email atau password salah.' });
    }
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: 'Email atau password salah.' });

    await recordLogin(email, 'Email/Password');
    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({
      user: {
        id: user.id, email: user.email, role: user.role,
        package: user.package, vip_expires_at: user.vip_expires_at,
      },
      token,
    });
  } catch (err) {
    console.error('[login]', err.message);
    res.status(500).json({ error: 'Gagal login. Coba lagi.' });
  }
});

// ================= AUTH: Google OAuth callback (dipanggil dari passport, lihat index.js) ==
// Endpoint ini dipakai passport strategy untuk upsert user setelah verifikasi Google
async function upsertGoogleUser(profile) {
  const email = profile.emails[0].value.toLowerCase();
  const googleId = profile.id;

  const existing = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    await pool.query('UPDATE users SET google_id = $1, updated_at = NOW() WHERE email = $2', [googleId, email]);
    return existing.rows[0];
  }
  const role = roleForEmail(email);
  const result = await pool.query(
    'INSERT INTO users (email, google_id, role) VALUES ($1, $2, $3) RETURNING *',
    [email, googleId, role]
  );
  return result.rows[0];
}

// ================= AUTH: Get current user =================
router.get('/auth/me', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, email, role, package, vip_expires_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'User tidak ditemukan.' });
    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('[auth/me]', err.message);
    res.status(500).json({ error: 'Gagal mengambil data user.' });
  }
});

router.post('/auth/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

// ================= VIP: Admin grant VIP ke user =================
router.post('/admin/grant-vip', requireAdmin, async (req, res) => {
  try {
    const { email, package: pkg, days } = req.body;
    if (!email || !pkg) return res.status(400).json({ error: 'Email dan paket wajib diisi.' });
    const durationDays = parseInt(days) || 30;
    const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

    const result = await pool.query(
      `INSERT INTO users (email, role, package, vip_expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE
       SET package = $3, vip_expires_at = $4, updated_at = NOW()
       RETURNING id, email, role, package, vip_expires_at`,
      [email.toLowerCase(), roleForEmail(email), pkg, expiresAt]
    );
    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('[grant-vip]', err.message);
    res.status(500).json({ error: 'Gagal memberikan VIP.' });
  }
});

router.post('/admin/revoke-vip', requireAdmin, async (req, res) => {
  try {
    const { email } = req.body;
    await pool.query(
      `UPDATE users SET package = 'free', vip_expires_at = NULL, updated_at = NOW() WHERE email = $1`,
      [email.toLowerCase()]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('[revoke-vip]', err.message);
    res.status(500).json({ error: 'Gagal mencabut VIP.' });
  }
});

router.get('/admin/users', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT email, role, package, vip_expires_at FROM users
       WHERE package != 'free' ORDER BY vip_expires_at DESC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    console.error('[admin/users]', err.message);
    res.status(500).json({ error: 'Gagal mengambil data user.' });
  }
});

router.get('/admin/login-history', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT email, method, logged_in_at FROM login_history ORDER BY logged_in_at DESC LIMIT 50'
    );
    res.json({ history: result.rows });
  } catch (err) {
    console.error('[admin/login-history]', err.message);
    res.status(500).json({ error: 'Gagal mengambil riwayat login.' });
  }
});

router.get('/admin/stats', requireAdmin, async (req, res) => {
  try {
    const totalUsers = await pool.query('SELECT COUNT(*) FROM users');
    const totalLogins = await pool.query('SELECT COUNT(*) FROM login_history');
    res.json({
      totalUsers: parseInt(totalUsers.rows[0].count),
      totalLogins: parseInt(totalLogins.rows[0].count),
    });
  } catch (err) {
    console.error('[admin/stats]', err.message);
    res.status(500).json({ error: 'Gagal mengambil statistik.' });
  }
});

// ================= QRIS image setting =================
router.get('/settings/qris', async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM app_settings WHERE key = 'qris_image'");
    res.json({ qrisImage: result.rows[0]?.value || '' });
  } catch (err) {
    console.error('[settings/qris get]', err.message);
    res.status(500).json({ error: 'Gagal mengambil QRIS.' });
  }
});

router.post('/admin/settings/qris', requireAdmin, async (req, res) => {
  try {
    const { qrisImage } = req.body;
    await pool.query(
      `INSERT INTO app_settings (key, value) VALUES ('qris_image', $1)
       ON CONFLICT (key) DO UPDATE SET value = $1`,
      [qrisImage]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('[settings/qris post]', err.message);
    res.status(500).json({ error: 'Gagal menyimpan QRIS.' });
  }
});

// ================= Health check =================
router.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

module.exports = { router, upsertGoogleUser };
