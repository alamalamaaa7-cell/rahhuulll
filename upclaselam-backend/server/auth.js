const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'ubah_secret_ini_di_railway_variables_jangan_dipakai_produksi';

if (!process.env.JWT_SECRET) {
  console.warn('[auth] PERINGATAN: JWT_SECRET belum diset di environment variable. Pakai fallback (TIDAK aman untuk produksi).');
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

// Middleware: wajib login
function requireAuth(req, res, next) {
  const token = req.cookies?.token || (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Belum login.' });
  const decoded = verifyToken(token);
  if (!decoded) return res.status(401).json({ error: 'Sesi tidak valid atau sudah kedaluwarsa.' });
  req.user = decoded;
  next();
}

// Middleware: wajib admin
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Akses ditolak. Khusus admin.' });
    }
    next();
  });
}

module.exports = { signToken, verifyToken, requireAuth, requireAdmin, JWT_SECRET };
