require('dotenv').config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const rateLimit = require('express-rate-limit');

const { initSchema, waitForDb, hasDbConfigured } = require('./db');
const { router: apiRouter, upsertGoogleUser } = require('./routes');
const { signToken } = require('./auth');

const app = express();
const PORT = process.env.PORT || 8080;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

// ================= Middleware dasar =================
app.set('trust proxy', 1);
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,
}));
app.use(express.json({ limit: '15mb' })); // limit dinaikkan supaya upload gambar QRIS base64 tidak gagal
app.use(cookieParser());

const limiter = rateLimit({ windowMs: 60 * 1000, max: 100 });
app.use('/api/', limiter);

// ================= Google OAuth (passport) =================
// Kalau credential belum diisi, strategy TIDAK didaftarkan supaya server tidak crash saat start.
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: process.env.GOOGLE_CALLBACK_URL || '/api/auth/google/callback',
  }, async (accessToken, refreshToken, profile, done) => {
    try {
      const user = await upsertGoogleUser(profile);
      done(null, user);
    } catch (err) {
      done(err, null);
    }
  }));

  app.use(passport.initialize());

  app.get('/api/auth/google', passport.authenticate('google', {
    scope: ['profile', 'email'],
    session: false,
  }));

  app.get('/api/auth/google/callback',
    passport.authenticate('google', { session: false, failureRedirect: `${FRONTEND_URL}/?login=failed` }),
    (req, res) => {
      const token = signToken(req.user);
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
      res.redirect(`${FRONTEND_URL}/?login=success`);
    }
  );
} else {
  console.warn('[auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET belum diset. Login Google dinonaktifkan sementara (endpoint /api/auth/google akan 404).');
}

// ================= API routes =================
app.use('/api', apiRouter);

// ================= Root & health check (di luar /api, buat cek cepat) =================
app.get('/', (req, res) => {
  res.json({
    status: 'UpclaseLam backend jalan',
    dbConfigured: hasDbConfigured,
    time: new Date().toISOString(),
  });
});

// ================= 404 handler =================
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
});

// ================= Error handler global (supaya server TIDAK crash) =================
app.use((err, req, res, next) => {
  console.error('[server error]', err.message);
  res.status(500).json({ error: 'Terjadi kesalahan di server.' });
});

// ================= Start server =================
// PENTING: server listen DULUAN, baru nyambung ke DB di background.
// Ini supaya Railway healthcheck / port binding tidak gagal walaupun
// DB belum siap atau DATABASE_URL belum keisi saat startup pertama.
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`[startup] Server listening di port ${PORT}`);
  console.log(`[startup] NODE_ENV = ${process.env.NODE_ENV || '(belum diset)'}`);

  if (!hasDbConfigured) {
    console.warn('[startup] PERINGATAN: DATABASE_URL belum diset. Endpoint API akan mengembalikan error 503 sampai variable ini diisi & server di-redeploy.');
    return;
  }

  const connected = await waitForDb();
  if (connected) {
    await initSchema();
  }
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err.message);
});
