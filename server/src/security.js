import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { one, many } from './db.js';
import { FEATURES } from './features.js';

const FEAT = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

export const JWT_SECRET = process.env.JWT_SECRET || 'smartcar-dev-secret-change-in-production';
const DATA_KEY = crypto.createHash('sha256').update(process.env.DATA_KEY || 'smartcar-cnic-encryption-key').digest();
const PEPPER = process.env.CNIC_PEPPER || 'smartcar-pepper';

// ---------- passwords ----------------------------------------------------
export const hashPassword = (pw) => bcrypt.hashSync(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compareSync(pw, hash);

// ---------- CNIC protection ----------------------------------------------
export function normalizeCnic(cnic) {
  const d = String(cnic || '').replace(/\D/g, '');
  if (d.length !== 13) return null;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}
export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', DATA_KEY, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
export function decrypt(payload) {
  if (!payload) return null;
  const [iv, tag, data] = payload.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', DATA_KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
export const cnicHash = (cnic) => crypto.createHash('sha256').update(PEPPER + cnic).digest('hex');
export const maskCnic = (cnic) => `${cnic.slice(0, 5)}-*******-${cnic.slice(-1)}`;
export function protectCnic(raw) {
  const cnic = normalizeCnic(raw);
  if (!cnic) return null;
  return { cnic_enc: encrypt(cnic), cnic_hash: cnicHash(cnic), cnic_masked: maskCnic(cnic) };
}
export const maskPhone = (p) => (p ? p.replace(/(\d{4})\d{4}(\d{3})$/, '$1****$2') : p);

// ---------- tokens -------------------------------------------------------
export const signToken = (user) =>
  jwt.sign({ sub: user.id, role: user.role_code }, JWT_SECRET, { expiresIn: '10h' });

// permission cache (refreshed when permissions are edited)
let permCache = null;
let roleFeat = {};
let userFeat = {};
export async function loadPermissions() {
  const rows = await many('select r.code, p.* from role_permissions p join roles r on r.id = p.role_id');
  roleFeat = {}; userFeat = {};
  try {
    for (const r of await many('select r.code, f.feature_key, f.allowed from role_features f join roles r on r.id = f.role_id')) (roleFeat[r.code] ??= {})[r.feature_key] = r.allowed;
    for (const r of await many('select user_id, feature_key, allowed from user_features')) (userFeat[r.user_id] ??= {})[r.feature_key] = r.allowed;
  } catch { /* tables not created yet */ }
  permCache = {};
  for (const r of rows) {
    permCache[r.code] ??= {};
    permCache[r.code][r.module] = {
      read: r.can_read, create: r.can_create, update: r.can_update, delete: r.can_delete, approve: r.can_approve,
    };
  }
  return permCache;
}
export function permsFor(roleCode) { return permCache?.[roleCode] || {}; }
export function can(user, module, action = 'read') {
  if (!user) return false;
  if (user.role_code === 'admin') return true;
  return !!permsFor(user.role_code)[module]?.[action];
}

// ---------- fine-grained features ---------------------------------------
export function featureDefault(roleCode, f) {
  if (roleCode === 'admin') return true;
  if (f.roles) return f.roles.includes(roleCode);
  return !!permsFor(roleCode)[f.module]?.[f.action];
}
export const roleOverride = (roleCode, key) => roleFeat[roleCode]?.[key];
export const userOverride = (userId, key) => userFeat[userId]?.[key];
/** Effective permission for one switchable element: user override → role override → default (needs module read). */
export function canF(user, key) {
  if (!user) return false;
  const f = FEAT[key];
  if (!f) return can(user, key.split('.')[0]);
  if (user.role_code === 'admin') {
    if (key.startsWith('security.')) return true; // admins can never lock themselves out
    const u = userFeat[user.id]?.[key];
    return u === undefined ? true : u;
  }
  if (!permsFor(user.role_code)[f.module]?.read) return false;
  const u = userFeat[user.id]?.[key];
  if (u !== undefined) return u;
  const r = roleFeat[user.role_code]?.[key];
  if (r !== undefined) return r;
  return featureDefault(user.role_code, f);
}
export const featureMap = (user) => Object.fromEntries(FEATURES.map((f) => [f.key, canF(user, f.key)]));

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Express middleware: verifies JWT and loads the user + role. */
export async function authenticate(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
    if (!token) throw new HttpError(401, 'Authentication required');
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); } catch { throw new HttpError(401, 'Session expired — please sign in again'); }
    const user = await one(
      `select u.id, u.full_name, u.email, u.branch_id, u.is_active, u.phone, r.code as role_code, r.name as role_name,
              b.name as branch_name, c.id as consultant_id
         from users u join roles r on r.id = u.role_id
         left join branches b on b.id = u.branch_id
         left join consultants c on c.user_id = u.id
        where u.id = $1`, [payload.sub]);
    if (!user || !user.is_active) throw new HttpError(401, 'Account disabled');
    req.user = user;
    next();
  } catch (e) { next(e); }
}

/** Authorization check before every protected operation. */
export const requirePerm = (module, action = 'read') => (req, res, next) => {
  if (can(req.user, module, action)) return next();
  next(new HttpError(403, `Your role (${req.user?.role_name}) is not allowed to ${action} in ${module}`));
};

export const requireFeature = (key) => (req, res, next) => {
  if (canF(req.user, key)) return next();
  next(new HttpError(403, `“${FEAT[key]?.label || key}” is switched off for your account`));
};

/** Branch scope: HQ users (branch_id null) see all; others see their branch. */
export function branchScope(user, requested) {
  if (!user.branch_id) return requested ? Number(requested) : null;
  return user.branch_id;
}
