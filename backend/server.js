require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 24) { console.error('Set JWT_SECRET (24+ characters) in .env'); process.exit(1); }

const app = express();
app.set('trust proxy', 1); // running behind Render's proxy
app.use(helmet({ contentSecurityPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' } })); // referrer needed so OpenStreetMap tiles load
app.use(express.json({ limit: '50kb' }));
app.use(cookieParser());

const ROLES = ['driver', 'dispatcher', 'officer']; // admin is never self-registered
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600 * 1000 };
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, message: { error: 'Too many attempts, try again later' } });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: 'Server error' }); });

// Authentication: is this a signed-in user?
const auth = (req, res, next) => {
  try { req.user = jwt.verify(req.cookies.token || '', SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in' }); }
};
// Authorization: is this user's role allowed to do this?
const need = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Your role is not allowed to do this' });

app.post('/api/auth/register', authLimit, wrap(async (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || String(name).length > 80 || !/^\S+@\S+\.\S+$/.test(email || '') || String(password || '').length < 8 || !ROLES.includes(role))
    return res.status(400).json({ error: 'Enter a name, a valid email, a password of 8+ characters and a role' });
  const hash = await bcrypt.hash(password, 12);
  const isOwner = process.env.ADMIN_EMAIL && email.toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase();
  const finalRole = isOwner ? 'admin' : role; // the owner email becomes admin
  const approved = isOwner || role === 'driver'; // dispatchers and officers need admin approval
  try {
    await pool.query('INSERT INTO users(name,email,password_hash,role,approved) VALUES($1,$2,$3,$4,$5)',
      [String(name).trim(), email.toLowerCase(), hash, finalRole, approved]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This email is already registered' });
    throw e;
  }
  res.status(201).json({ pending: !approved });
}));

app.post('/api/auth/login', authLimit, wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [String(email || '').toLowerCase()]);
  const u = rows[0];
  const ok = u && await bcrypt.compare(String(password || ''), u.password_hash);
  if (!ok) return res.status(401).json({ error: 'Wrong email or password' });
  if (!u.approved) return res.status(403).json({ error: 'Your account is waiting for admin approval' });
  const token = jwt.sign({ id: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '8h' });
  res.cookie('token', token, cookieOpts).json({ user: publicUser(u) });
}));

app.post('/api/auth/logout', (req, res) => res.clearCookie('token').json({ ok: true }));

app.get('/api/auth/me', auth, wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM users WHERE id=$1 AND approved', [req.user.id]);
  if (!rows[0]) return res.status(401).json({ error: 'Please sign in' });
  res.json({ user: publicUser(rows[0]) });
}));

// Signals: everyone signed in can view; only officers and admins can override
app.get('/api/signals', auth, wrap(async (req, res) => {
  res.json((await pool.query('SELECT * FROM signals ORDER BY id')).rows);
}));
app.post('/api/signals/:id/override', auth, need('officer', 'admin'), wrap(async (req, res) => {
  const state = (req.body || {}).state;
  if (!['normal', 'green', 'red'].includes(state)) return res.status(400).json({ error: 'State must be normal, green or red' });
  const { rows } = await pool.query('UPDATE signals SET state=$1 WHERE id=$2 RETURNING *', [state, Number(req.params.id)]);
  if (!rows[0]) return res.status(404).json({ error: 'Signal not found' });
  await pool.query('INSERT INTO signal_log(signal_id,action,user_id) VALUES($1,$2,$3)', [rows[0].id, 'override to ' + state, req.user.id]);
  res.json(rows[0]);
}));

// Trips: only dispatchers and admins create; dispatchers, officers and admins view
app.post('/api/trips', auth, need('dispatcher', 'admin'), wrap(async (req, res) => {
  const { ambulance_id, pickup, hospital, priority } = req.body || {};
  if (!ambulance_id || !pickup || !hospital || !['critical', 'urgent', 'stable'].includes(priority))
    return res.status(400).json({ error: 'Ambulance, pickup, hospital and a valid priority are required' });
  const { rows } = await pool.query(
    'INSERT INTO trips(ambulance_id,pickup,hospital,priority,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [ambulance_id, pickup, hospital, priority, req.user.id]);
  res.status(201).json(rows[0]);
}));
app.get('/api/trips', auth, need('dispatcher', 'officer', 'admin'), wrap(async (req, res) => {
  res.json((await pool.query('SELECT * FROM trips ORDER BY id DESC LIMIT 100')).rows);
}));

// Admin: approve dispatcher and officer accounts
app.get('/api/admin/users', auth, need('admin'), wrap(async (req, res) => {
  res.json((await pool.query('SELECT id,name,email,role,approved,created_at FROM users ORDER BY id')).rows);
}));
app.post('/api/admin/users/:id/approve', auth, need('admin'), wrap(async (req, res) => {
  const { rows } = await pool.query('UPDATE users SET approved=true WHERE id=$1 RETURNING id,name,email,role,approved', [Number(req.params.id)]);
  rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'User not found' });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));
const PORT = process.env.PORT || 3000;
pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')) // creates tables on first start
  .then(() => app.listen(PORT, () => console.log('Green Corridor running on http://localhost:' + PORT)))
  .catch((e) => { console.error('Database setup failed:', e.message); process.exit(1); });
