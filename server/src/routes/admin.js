import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { one, many, query, tx, dbMode, DATA_DIR } from '../db.js';
import { requirePerm, requireFeature, hashPassword, loadPermissions } from '../security.js';
import { h, HttpError, where, paginate, required, emit } from '../lib.js';

const r = Router();
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

// ======================== USERS ==========================================
r.get('/users', requirePerm('security'), h(async (req, res) => {
  const rows = await many(`select u.id, u.full_name, u.email, u.phone, u.is_active, u.failed_attempts, u.last_login_at, u.created_at, u.role_id, r.name as role_name, r.code as role_code,
      u.branch_id, b.name as branch_name, c.id as consultant_id from users u join roles r on r.id = u.role_id left join branches b on b.id = u.branch_id
      left join consultants c on c.user_id = u.id order by u.role_id, u.full_name`);
  res.json({ rows });
}));

r.post('/users', requireFeature('security.users.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['full_name', 'email', 'password', 'role_id']);
  if (String(b.password).length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  const u = await tx(async (q) => {
    const user = await q.one(`insert into users(full_name, email, password_hash, role_id, branch_id, phone) values ($1, lower($2), $3, $4, $5, $6)
                              returning id, full_name, email, role_id, branch_id`, [b.full_name, b.email, hashPassword(b.password), b.role_id, b.branch_id || null, b.phone || null]);
    const role = await q.one('select code from roles where id = $1', [b.role_id]);
    if (role.code === 'sales') {
      if (!b.branch_id) throw new HttpError(400, 'Sales consultants must belong to a branch');
      await q(`insert into consultants(user_id, full_name, phone, branch_id, specialization) values ($1,$2,$3,$4,$5)`, [user.id, b.full_name, b.phone || null, b.branch_id, b.specialization || 'New Cars']);
    }
    return user;
  }, req.user.id);
  emit('security', 'team');
  res.status(201).json(u);
}));

r.patch('/users/:id', requireFeature('security.users.edit'), h(async (req, res) => {
  const b = req.body || {};
  if (Number(req.params.id) === req.user.id && (b.is_active === false || b.role_id)) throw new HttpError(400, 'You cannot disable or change the role of your own account');
  const u = await tx((q) => q.one(`update users set full_name = coalesce($2, full_name), role_id = coalesce($3, role_id),
       branch_id = case when $4::boolean then $5::int else branch_id end, is_active = coalesce($6, is_active), phone = coalesce($7, phone),
       failed_attempts = case when $6 = true then 0 else failed_attempts end
     where id = $1 returning id, full_name, email, role_id, branch_id, is_active`,
    [req.params.id, b.full_name || null, b.role_id || null, 'branch_id' in b, b.branch_id || null, b.is_active ?? null, b.phone || null]), req.user.id);
  if (!u) throw new HttpError(404, 'User not found');
  emit('security');
  res.json(u);
}));

r.post('/users/:id/reset-password', requireFeature('security.users.reset_password'), h(async (req, res) => {
  required(req.body, ['password']);
  if (String(req.body.password).length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  await tx((q) => q('update users set password_hash = $2, failed_attempts = 0 where id = $1', [req.params.id, hashPassword(req.body.password)]), req.user.id);
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'RESET_PASSWORD', $2, $3)`, [req.user.id, `Reset password for user #${req.params.id}`, req.ip]);
  res.json({ ok: true });
}));

// ======================== ROLES & PERMISSIONS ============================
r.get('/roles', requirePerm('security'), h(async (req, res) => {
  const roles = await many(`select r.*, (select count(*) from users u where u.role_id = r.id) as users from roles r order by id`);
  const perms = await many(`select * from role_permissions order by role_id, module`);
  res.json({ roles: roles.map((x) => ({ ...x, permissions: perms.filter((p) => p.role_id === x.id) })) });
}));

r.put('/roles/:id/permissions', requireFeature('security.roles.edit'), h(async (req, res) => {
  const list = req.body?.permissions;
  if (!Array.isArray(list)) throw new HttpError(400, 'permissions[] required');
  await tx(async (q) => {
    const role = await q.one('select * from roles where id = $1', [req.params.id]);
    if (role.code === 'admin') throw new HttpError(400, 'Administrator permissions cannot be reduced');
    for (const p of list) {
      await q(`update role_permissions set can_read=$3, can_create=$4, can_update=$5, can_delete=$6, can_approve=$7 where role_id=$1 and module=$2`,
        [role.id, p.module, !!p.can_read, !!p.can_create, !!p.can_update, !!p.can_delete, !!p.can_approve]);
    }
  }, req.user.id);
  await loadPermissions();
  emit('security');
  res.json({ ok: true });
}));

// ======================== AUDIT & ACTIVITY ===============================
r.get('/audit', requireFeature('security.audit.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const w = where();
  w.when(req.query.table, 'a.table_name = ?', req.query.table);
  w.when(req.query.action, 'a.action = ?', req.query.action);
  w.when(req.query.user_id, 'a.user_id = ?', req.query.user_id);
  w.when(req.query.record_id, 'a.record_id = ?', req.query.record_id);
  w.when(req.query.from, 'a.created_at >= ?', req.query.from);
  w.when(req.query.to, 'a.created_at < (?::date + 1)', req.query.to);
  const [rows, cnt, tables] = await Promise.all([
    many(`select a.*, u.full_name as user_name from audit_log a left join users u on u.id = a.user_id ${w.sql} order by a.id desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from audit_log a ${w.sql}`, w.params),
    many(`select table_name, count(*) from audit_log group by 1 order by 2 desc`),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize, tables });
}));

r.get('/activity', requireFeature('security.activity.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const w = where();
  w.when(req.query.user_id, 'a.user_id = ?', req.query.user_id);
  w.when(req.query.action, 'a.action = ?', req.query.action);
  const [rows, cnt] = await Promise.all([
    many(`select a.*, u.full_name as user_name, u.email from user_activity a left join users u on u.id = a.user_id ${w.sql} order by a.id desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from user_activity a ${w.sql}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize });
}));

// ======================== BACKUPS ========================================
async function baseTables() {
  return (await many(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
                        and table_name not like 'bench\\_%' order by table_name`)).map((x) => x.table_name);
}

r.get('/backups', requirePerm('security'), h(async (req, res) => {
  res.json({ rows: await many(`select b.*, u.full_name as created_by_name from backup_log b left join users u on u.id = b.created_by order by b.id desc`), dir: BACKUP_DIR });
}));

r.post('/backups', requireFeature('security.backup.create'), h(async (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const tables = await baseTables();
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = `smartcar-backup-${stamp}.sql`;
  const out = fs.createWriteStream(path.join(BACKUP_DIR, file));
  const hash = crypto.createHash('sha256');
  const write = (s) => { out.write(s); hash.update(s); };
  let rows = 0;
  write(`-- Smart Car Showroom MIS data snapshot\n-- Created ${new Date().toISOString()} by ${req.user.email}\n-- Restore into a database built from sql/01..05 with: SET session_replication_role = replica;\nSET session_replication_role = replica;\n`);
  for (const t of tables) {
    const cnt = (await one(`select count(*) as c from "${t}"`)).c;
    write(`\n-- ${t}: ${cnt} rows\n`);
    for (let off = 0; off < cnt; off += 5000) {
      const chunk = await many(`select format('INSERT INTO %I SELECT * FROM json_populate_record(NULL::%I, %L);', $1::text, $1::text, row_to_json(x)::text) as s
                                  from (select * from "${t}" order by 1 limit 5000 offset ${off}) x`, [t]);
      for (const c of chunk) write(c.s + '\n');
      rows += chunk.length;
    }
  }
  write(`SET session_replication_role = DEFAULT;\n`);
  await new Promise((ok) => out.end(ok));
  const size = fs.statSync(path.join(BACKUP_DIR, file)).size;
  const row = await one(`insert into backup_log(file_name, tables_count, rows_count, size_bytes, checksum, created_by) values ($1,$2,$3,$4,$5,$6) returning *`,
    [file, tables.length, rows, size, hash.digest('hex'), req.user.id]);
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'BACKUP', $2, $3)`, [req.user.id, `Created ${file}`, req.ip]);
  emit('security');
  res.status(201).json(row);
}));

r.post('/backups/:id/verify', requireFeature('security.backup.create'), h(async (req, res) => {
  const b = await one('select * from backup_log where id = $1', [req.params.id]);
  if (!b) throw new HttpError(404, 'Backup not found');
  const p = path.join(BACKUP_DIR, b.file_name);
  let ok = false, detail = '';
  if (!fs.existsSync(p)) detail = 'File missing on disk';
  else {
    const buf = fs.readFileSync(p);
    const sum = crypto.createHash('sha256').update(buf).digest('hex');
    const inserts = (buf.toString('utf8').match(/^INSERT INTO /gm) || []).length;
    ok = sum === b.checksum && inserts === Number(b.rows_count);
    detail = ok ? `Checksum matches · ${inserts.toLocaleString()} rows readable` : `Checksum ${sum === b.checksum ? 'ok' : 'MISMATCH'} · rows ${inserts}/${b.rows_count}`;
  }
  const row = await one(`update backup_log set status = $2, verified_at = now() where id = $1 returning *`, [b.id, ok ? 'Verified' : 'Failed']);
  res.json({ ...row, detail });
}));

r.get('/backups/:id/download', requireFeature('security.backup.download'), h(async (req, res) => {
  const b = await one('select * from backup_log where id = $1', [req.params.id]);
  if (!b) throw new HttpError(404, 'Backup not found');
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'DOWNLOAD_BACKUP', $2, $3)`, [req.user.id, b.file_name, req.ip]);
  res.download(path.join(BACKUP_DIR, b.file_name));
}));

// ======================== DATABASE OBJECTS (viva helper) =================
r.get('/system/objects', requirePerm('reports'), h(async (req, res) => {
  const [tables, triggers, views, indexes, functions] = await Promise.all([
    many(`select c.relname as name, c.reltuples::bigint as est_rows, pg_total_relation_size(c.oid) as bytes,
            (select count(*) from information_schema.columns col where col.table_name = c.relname and col.table_schema = 'public') as columns
           from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'bench\\_%' order by c.relname`),
    many(`select t.tgname as name, c.relname as table_name, p.proname as function_name,
            case when t.tgtype & 2 = 2 then 'BEFORE' else 'AFTER' end as timing,
            concat_ws(' OR ', case when t.tgtype & 4 = 4 then 'INSERT' end, case when t.tgtype & 8 = 8 then 'DELETE' end, case when t.tgtype & 16 = 16 then 'UPDATE' end) as events
           from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = c.relnamespace
          where not t.tgisinternal and n.nspname = 'public' order by c.relname, t.tgname`),
    many(`select table_name as name, 'VIEW' as kind from information_schema.views where table_schema = 'public'
          union all select matviewname, 'MATERIALIZED' from pg_matviews where schemaname = 'public' order by 1`),
    many(`select indexname as name, tablename as table_name, indexdef from pg_indexes where schemaname = 'public' and tablename not like 'bench\\_%' order by tablename, indexname`),
    many(`select p.proname as name, pg_get_function_result(p.oid) as returns from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'fn\\_%' order by 1`),
  ]);
  res.json({ mode: dbMode(), tables, triggers, views, indexes, functions });
}));

r.get('/system/object-source', requirePerm('reports'), h(async (req, res) => {
  const { kind, name } = req.query;
  let src = null;
  if (kind === 'view') src = (await one(`select pg_get_viewdef($1::regclass, true) as s`, [name]))?.s;
  if (kind === 'function') src = (await one(`select pg_get_functiondef(p.oid) as s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and proname = $1 limit 1`, [name]))?.s;
  if (kind === 'trigger') src = (await one(`select pg_get_triggerdef(oid, true) as s from pg_trigger where tgname = $1`, [name]))?.s;
  res.json({ source: src });
}));

export default r;
