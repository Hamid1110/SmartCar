import { EventEmitter } from 'node:events';
import { HttpError } from './security.js';

export { HttpError };

/** async route wrapper */
export const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Dynamic WHERE builder with $n placeholders. Use '?' in fragments. */
export function where(initial = []) {
  const parts = [...initial];
  const params = [];
  const api = {
    params,
    add(sql, ...vals) {
      let s = sql;
      for (const v of vals) { params.push(v); s = s.replace('?', `$${params.length}`); }
      parts.push(s);
      return api;
    },
    when(cond, sql, ...vals) { if (cond !== undefined && cond !== null && cond !== '') api.add(sql, ...vals); return api; },
    next(v) { params.push(v); return `$${params.length}`; },
    get sql() { return parts.length ? `WHERE ${parts.join(' AND ')}` : ''; },
  };
  return api;
}

export function paginate(req, def = 25, max = 5000) {
  const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || def, 1), max);
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  return { pageSize, page, offset: (page - 1) * pageSize };
}

export function sortClause(req, allowed, fallback) {
  const s = req.query.sort;
  if (!s) return fallback;
  const desc = s.startsWith('-');
  const col = desc ? s.slice(1) : s;
  if (!allowed.includes(col)) return fallback;
  return `${col} ${desc ? 'DESC' : 'ASC'} NULLS LAST`;
}

export function required(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === null || body[f] === '');
  if (missing.length) throw new HttpError(400, `Missing required field(s): ${missing.join(', ')}`);
}

export const num = (v, name = 'value') => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `Invalid ${name}`);
  return n;
};

// ---------- real-time event bus (Server-Sent Events) ---------------------
export const bus = new EventEmitter();
bus.setMaxListeners(500);
export const emit = (...topics) => bus.emit('change', { topics, at: Date.now() });

export function sseHandler(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(`event: hello\ndata: {"ok":true}\n\n`);
  const onChange = (e) => res.write(`event: change\ndata: ${JSON.stringify(e)}\n\n`);
  bus.on('change', onChange);
  const hb = setInterval(() => res.write(`: ping\n\n`), 25000);
  req.on('close', () => { clearInterval(hb); bus.off('change', onChange); });
}

// ---------- messaging (WhatsApp / SMS gateway simulation) ----------------
export function render(body, vars = {}) {
  return body.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`));
}
export const pkr = (n) => Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 });

export async function sendMessage(q, { template, customerId, phone, vars = {}, refType = null, refId = null, userId = null, body = null, channel = null }) {
  let tpl = null;
  if (template) tpl = await q.one('select * from message_templates where code = $1', [template]);
  let to = phone;
  if (!to && customerId) to = (await q.one('select phone from customers where id = $1', [customerId]))?.phone;
  if (!to) return null;
  let text = body || render(tpl?.body || '', vars);
  const sig = (await q.one('select message_signature from company_settings where id = 1').catch(() => null))?.message_signature;
  if (sig && !text.includes(sig)) text += `
${sig}`;
  return q.one(
    `insert into messages(channel, to_phone, customer_id, template_code, body, status, ref_type, ref_id, sent_by)
     values ($1,$2,$3,$4,$5,'Sent',$6,$7,$8) returning *`,
    [channel || tpl?.channel || 'WhatsApp', to, customerId || null, template || null, text, refType, refId, userId]);
}

// ---------- approvals ----------------------------------------------------
export async function createApproval(q, { type, refType, refId, branchId, amount = null, details = {}, reason = null, userId }) {
  return q.one(
    `insert into approvals(request_no, request_type, ref_type, ref_id, branch_id, amount, details, reason, requested_by)
     values (fn_doc_no('APR'), $1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [type, refType, refId, branchId, amount, JSON.stringify(details), reason, userId]);
}

// ---------- PostgreSQL error → HTTP --------------------------------------
const FRIENDLY = {
  uq_active_booking_vehicle: 'This chassis already has an active booking — another consultant booked it first.',
  uq_active_booking_customer: 'This CNIC already holds an active, undelivered booking (one vehicle per CNIC rule).',
  customers_cnic_hash_key: 'A customer with this CNIC already exists.',
  vehicles_vin_key: 'A vehicle with this VIN / chassis number already exists.',
  vehicles_engine_no_key: 'A vehicle with this engine number already exists.',
  users_email_key: 'A user with this email already exists.',
  parts_sku_key: 'A part with this SKU already exists.',
  part_stock_quantity_check: 'Stock cannot go negative.',
};

export function errorHandler(err, req, res, _next) {
  let status = err.status || 500;
  let message = err.message || 'Unexpected error';
  if (err.code === 'P0001') status = 400;                    // RAISE EXCEPTION from triggers
  else if (err.code === '23505') { status = 409; message = FRIENDLY[err.constraint] || `Duplicate value (${err.constraint})`; }
  else if (err.code === '23514') { status = 400; message = FRIENDLY[err.constraint] || `Validation failed (${err.constraint})`; }
  else if (err.code === '23503') { status = 400; message = 'Referenced record does not exist'; }
  else if (err.code === '22P02' || err.code === '22007' || err.code === '22008') { status = 400; message = 'Invalid input format'; }
  else if (err.code === '40001' || err.code === '55P03') { status = 409; message = 'Record is locked by another transaction — please retry.'; }
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message, code: err.code || undefined });
}
