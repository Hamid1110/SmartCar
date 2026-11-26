import { useEffect, useState } from 'react';
import { Check, X, UserPlus, KeyRound, DatabaseBackup, Download, ShieldCheck, Save, FileJson, BadgeCheck } from 'lucide-react';
import { api, useApi, download } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, dt, ago, date } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Field, Input, Textarea, KV, Loading, Stat, Note, useAction, cx, Tabs, Toggle, Empty, Money, When } from '../components/ui.jsx';
import { useList } from './crm.jsx';
import { FeaturePermissions, Branding } from './security-extra.jsx';

// ======================== APPROVALS ======================================
const TYPES = ['Discount', 'Vehicle Transfer', 'Booking Refund', 'Procurement', 'Trade-In Valuation', 'Expense'];

export function Approvals() {
  const { can } = useAuth();
  const [f, set] = useList({ status: 'Pending' });
  const [sel, setSel] = useState(null);
  const [note, setNote] = useState('');
  const [val, setVal] = useState('');
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/approvals', f, { topics: ['approvals'] });
  const counts = {};
  for (const c of data?.counts || []) { counts[c.status] = (counts[c.status] || 0) + Number(c.count); if (c.status === 'Pending') counts[c.request_type] = Number(c.count); }
  const decide = (decision) => run(() => api(`/approvals/${sel.id}/decide`, { method: 'POST', body: { decision, note, approved_value: val || undefined } }), `${sel.request_no} ${decision.toLowerCase()} — business action executed`)
    .then((r) => { if (r) { setSel(null); setNote(''); setVal(''); reload(true); } });
  return (
    <div>
      <PageHeader title="Approvals Center" subtitle="Maker-checker: requests wait in Pending; business logic runs only when an authorised checker approves — in the same transaction" />
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-5">
        {TYPES.map((t) => <Stat key={t} label={t} value={counts[t] || 0} sub="pending" tone={counts[t] ? 'amber' : 'slate'} onClick={() => set('type', f.type === t ? '' : t)} />)}
      </div>
      <Card pad={false}>
        <Tabs value={f.status} onChange={(v) => set('status', v)} tabs={[{ value: 'Pending', label: 'Pending', count: counts.Pending || 0 }, { value: 'Approved', label: 'Approved', perm: 'approvals.history' }, { value: 'Rejected', label: 'Rejected', perm: 'approvals.history' }, { value: '', label: 'All history', perm: 'approvals.history' }]} />
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Request no, reason, requester" />
          <Select className="w-48" value={f.type || ''} onChange={(e) => set('type', e.target.value)} placeholder="All types" options={TYPES} />
          {!can('approvals', 'approve') && <Badge tone="blue">Showing your requests</Badge>}
        </Toolbar>
        <DataTable loading={loading} rows={data?.rows} onRowClick={(r) => { setSel(r); setVal(''); setNote(''); }} columns={[
          { key: 'request_no', label: 'Request', render: (r) => <div><div className="font-semibold">{r.request_no}</div><When d={r.requested_at} /></div> },
          { key: 'request_type', label: 'Type', render: (r) => <Badge tone="indigo">{r.request_type}</Badge> },
          { key: 'details', label: 'Subject', render: (r) => <div className="text-[12.5px]"><div className="font-medium">{r.details?.booking_no || r.details?.transfer_no || r.details?.po_no || r.details?.trade_no || r.details?.expense_no}</div><div className="text-slate-500 truncate max-w-xs">{r.reason}</div></div> },
          { key: 'branch_name', label: 'Branch' }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => r.amount ? <Money v={r.amount} kind={r.status === 'Approved' ? 'total' : r.status === 'Rejected' ? 'muted' : 'due'} /> : '—' },
          { key: 'requested_by_name', label: 'Maker' }, { key: 'decided_by_name', label: 'Checker', render: (r) => r.decided_by_name || '—' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => r.canDecide && <Badge tone="amber">Action needed</Badge> },
        ]} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.request_no} · ${sel.request_type}` : ''} subtitle={sel && `Requested by ${sel.requested_by_name} · ${dt(sel.requested_at)}`} size="md"
        footer={sel?.canDecide ? <><Button variant="danger" icon={X} loading={busy} onClick={() => decide('Rejected')} disabled={!note}>Reject</Button><Button variant="success" icon={Check} loading={busy} onClick={() => decide('Approved')}>Approve & execute</Button></> : <Button onClick={() => setSel(null)}>Close</Button>}>
        {sel && <div className="space-y-4">
          <KV items={[['Status', <StatusBadge status={sel.status} />], ['Branch', sel.branch_name], ['Amount', sel.amount ? pkr(sel.amount) : '—'], ['Hours open', sel.hours_open],
            ...Object.entries(sel.details || {}).map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'number' && v > 1000 ? pkr(v) : String(v ?? '—')])]} />
          <div className="bg-slate-50 rounded-lg p-3 text-[13px]"><div className="text-[11px] uppercase font-bold text-slate-400 mb-1">Reason</div>{sel.reason}</div>
          {sel.status !== 'Pending' && <div className="bg-slate-50 rounded-lg p-3 text-[13px]"><div className="text-[11px] uppercase font-bold text-slate-400 mb-1">Decision by {sel.decided_by_name} · {dt(sel.decided_at)}</div>{sel.decision_note || '—'}</div>}
          {sel.canDecide && <>
            {sel.request_type === 'Trade-In Valuation' && <Field label="Approved value (optional override)"><Input type="number" value={val} onChange={(e) => setVal(e.target.value)} placeholder={String(sel.amount)} /></Field>}
            <Field label="Decision note" hint="Required for rejection"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Note>{{ Discount: 'Approving applies the discount to the booking (net price recalculated by a generated column).', 'Vehicle Transfer': 'Approving dispatches the vehicle (status → In Transit via trigger).', 'Booking Refund': 'Approving cancels the booking, frees the chassis, marks the lead Lost and posts a Refund entry to the ledger — atomically.',
              Procurement: 'Approving lets the warehouse receive the goods.', 'Trade-In Valuation': 'Approving makes the valuation usable as a credit note on a booking.', Expense: 'Approving posts the expense to the ledger (trigger) and counts it against the branch budget.' }[sel.request_type]}</Note>
          </>}
          {sel.status === 'Pending' && !sel.canDecide && <Note tone="amber">You cannot decide this request — either you are the maker (maker ≠ checker) or your role is not an authorised checker for {sel.request_type}.</Note>}
        </div>}
      </Modal>
    </div>
  );
}

// ======================== SECURITY =======================================
const MODULE_LABEL = { dashboard: 'Dashboard', crm: 'Inquiries & Bookings', sales_team: 'Sales Team', inventory: 'Car & Parts Stock', workshop: 'Service Workshop', installments: 'Installments & Recovery',
  expenses: 'Showroom Expenses', accounts: 'Accounts & Ledger', reports: 'MIS Reports', approvals: 'Approvals Center', security: 'Users & Security', tools: 'Smart Tools' };

function Users() {
  const meta = useMeta();
  const { user: me } = useAuth();
  const [run, busy] = useAction();
  const { data, reload } = useApi('/users', null, { topics: ['security'] });
  const [add, setAdd] = useState(null);
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState(null);
  return (
    <>
      <Toolbar><span className="text-[12.5px] text-slate-500">Passwords are bcrypt-hashed (cost 10) · sessions are JWT, 10-hour expiry · 5 failed logins lock the account</span>
        <Button perm="security.users.create" className="ml-auto" variant="primary" icon={UserPlus} onClick={() => setAdd({ role_id: 2, password: '' })}>Add user</Button></Toolbar>
      <DataTable rows={data?.rows} columns={[
        { key: 'full_name', label: 'User', render: (r) => <div><div className="font-semibold">{r.full_name}</div><div className="text-[11px] text-slate-400">{r.email}</div></div> },
        { key: 'role_name', label: 'Role', render: (r) => <Badge tone={r.role_code === 'admin' ? 'dark' : 'blue'}>{r.role_name}</Badge> },
        { key: 'branch_name', label: 'Branch scope', render: (r) => r.branch_name || <Badge>All branches</Badge> },
        { key: 'last_login_at', label: 'Last login', render: (r) => r.last_login_at ? ago(r.last_login_at) : 'Never' },
        { key: 'failed_attempts', label: 'Failed', align: 'right', render: (r) => r.failed_attempts >= 5 ? <Badge tone="rose">Locked</Badge> : r.failed_attempts },
        { key: 'is_active', label: 'Status', render: (r) => <StatusBadge status={r.is_active ? 'Active' : 'Rejected'} /> },
        { key: 'a', label: '', render: (r) => <div className="flex gap-1"><Button perm="security.users.edit" size="xs" onClick={() => setEdit({ id: r.id, full_name: r.full_name, role_id: r.role_id, branch_id: r.branch_id || '', is_active: r.is_active })}>Edit</Button><Button perm="security.users.reset_password" size="xs" variant="ghost" icon={KeyRound} onClick={() => setPw({ id: r.id, password: '' })} /></div> },
      ]} />
      <Modal open={!!add} onClose={() => setAdd(null)} title="Add user"
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/users', { method: 'POST', body: add }), 'User created').then((r) => { if (r) { setAdd(null); reload(true); } })}>Create</Button></>}>
        {add && <div className="grid grid-cols-2 gap-3">
          <Field label="Full name" className="col-span-2"><Input value={add.full_name || ''} onChange={(e) => setAdd({ ...add, full_name: e.target.value })} /></Field>
          <Field label="Email"><Input value={add.email || ''} onChange={(e) => setAdd({ ...add, email: e.target.value })} /></Field>
          <Field label="Temporary password" hint="Min 8 characters"><Input type="password" value={add.password} onChange={(e) => setAdd({ ...add, password: e.target.value })} /></Field>
          <Field label="Role"><Select value={add.role_id} onChange={(e) => setAdd({ ...add, role_id: +e.target.value })} options={meta.roles.map((r) => ({ value: r.id, label: r.name }))} /></Field>
          <Field label="Branch scope"><Select value={add.branch_id || ''} onChange={(e) => setAdd({ ...add, branch_id: e.target.value })} placeholder="All branches (HQ)" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} /></Field>
          {add.role_id === 2 && <Field label="Specialization" className="col-span-2"><Select value={add.specialization || 'New Cars'} onChange={(e) => setAdd({ ...add, specialization: e.target.value })} options={meta.enums.specializations} /></Field>}
        </div>}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit user" size="sm"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/users/${edit.id}`, { method: 'PATCH', body: { ...edit, branch_id: edit.branch_id || null } }), 'Saved').then((r) => { if (r) { setEdit(null); reload(true); } })}>Save</Button></>}>
        {edit && <div className="space-y-3">
          <Field label="Full name"><Input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
          <Field label="Role"><Select value={edit.role_id} disabled={edit.id === me.id} onChange={(e) => setEdit({ ...edit, role_id: +e.target.value })} options={meta.roles.map((r) => ({ value: r.id, label: r.name }))} /></Field>
          <Field label="Branch scope"><Select value={edit.branch_id} onChange={(e) => setEdit({ ...edit, branch_id: e.target.value })} placeholder="All branches (HQ)" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} /></Field>
          <label className="flex items-center gap-3 text-[13px]"><Toggle checked={edit.is_active} disabled={edit.id === me.id} onChange={(v) => setEdit({ ...edit, is_active: v })} />Account active (re-activating clears the lockout)</label>
        </div>}
      </Modal>
      <Modal open={!!pw} onClose={() => setPw(null)} title="Reset password" size="sm"
        footer={<><Button onClick={() => setPw(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/users/${pw.id}/reset-password`, { method: 'POST', body: pw }), 'Password reset').then((r) => r && setPw(null))}>Reset</Button></>}>
        {pw && <Field label="New password"><Input type="password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>}
      </Modal>
    </>
  );
}

function Roles() {
  const [run, busy] = useAction();
  const { data, reload } = useApi('/roles');
  const [sel, setSel] = useState(2);
  const [perm, setPerm] = useState([]);
  const role = data?.roles?.find((r) => r.id === sel);
  useEffect(() => { if (role) setPerm(role.permissions.map((p) => ({ ...p }))); }, [role]);
  if (!data) return <Loading />;
  const toggle = (m, k, v) => setPerm((ps) => ps.map((p) => (p.module === m ? { ...p, [k]: v } : p)));
  return (
    <div className="grid lg:grid-cols-[260px_1fr]">
      <div className="border-r border-slate-100 p-3 space-y-1">
        {data.roles.map((r) => (
          <button key={r.id} onClick={() => setSel(r.id)} className={cx('w-full text-left rounded-lg px-3 py-2.5', sel === r.id ? 'bg-slate-900 text-white' : 'hover:bg-slate-50')}>
            <div className="text-[13px] font-semibold">{r.name}</div><div className={cx('text-[11px]', sel === r.id ? 'text-slate-300' : 'text-slate-400')}>{r.users} user(s)</div>
          </button>
        ))}
      </div>
      <div>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-3"><div><div className="font-bold">{role?.name}</div><div className="text-[12px] text-slate-500">{role?.description}</div></div>
          {role?.code !== 'admin' && <Button perm="security.roles.edit" className="ml-auto" variant="primary" icon={Save} loading={busy} onClick={() => run(() => api(`/roles/${sel}/permissions`, { method: 'PUT', body: { permissions: perm } }), 'Permissions saved — applied immediately').then(() => reload(true))}>Save permissions</Button>}</div>
        <table className="w-full text-[13px]">
          <thead><tr className="text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50 border-b"><th className="text-left px-4 py-2">Module</th>{['Read', 'Create', 'Update', 'Delete', 'Approve'].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{perm.map((p) => (
            <tr key={p.module} className="border-b border-slate-100">
              <td className="px-4 py-2.5 font-medium">{MODULE_LABEL[p.module] || p.module}</td>
              {['can_read', 'can_create', 'can_update', 'can_delete', 'can_approve'].map((k) => <td key={k} className="text-center px-3"><Toggle checked={p[k]} disabled={role?.code === 'admin'} onChange={(v) => toggle(p.module, k, v)} /></td>)}
            </tr>
          ))}</tbody>
        </table>
        <div className="p-4"><Note>API middleware checks these permissions before every request; data visibility is further restricted by role-specific database views (e.g. <code>vw_sales_stock</code> hides purchase cost) and by branch scope. <code>05_db_roles.sql</code> mirrors the roles as PostgreSQL roles with GRANTs for defence-in-depth.</Note></div>
      </div>
    </div>
  );
}

function JsonDiff({ a }) {
  const keys = a.action === 'UPDATE' ? (a.changed_fields || []) : Object.keys(a.new_data || a.old_data || {});
  return (
    <table className="w-full text-[12px] font-mono">
      <thead><tr className="text-[10.5px] uppercase text-slate-400"><th className="text-left py-1">Field</th><th className="text-left">Old</th><th className="text-left">New</th></tr></thead>
      <tbody>{keys.map((k) => (
        <tr key={k} className="border-t border-slate-100 align-top"><td className="py-1 pr-2 font-semibold">{k}</td>
          <td className="pr-2 text-rose-600 break-all">{a.old_data ? JSON.stringify(a.old_data[k]) : ''}</td><td className="text-emerald-700 break-all">{a.new_data ? JSON.stringify(a.new_data[k]) : ''}</td></tr>
      ))}</tbody>
    </table>
  );
}

function Audit() {
  const [f, set] = useList({ pageSize: 40 });
  const [sel, setSel] = useState(null);
  const { data, loading } = useApi('/audit', f, { topics: ['security', 'crm', 'stock', 'approvals', 'accounts'] });
  return (
    <>
      <Toolbar>
        <Select className="w-48" value={f.table || ''} onChange={(e) => set('table', e.target.value)} placeholder="All tables" options={(data?.tables || []).map((t) => ({ value: t.table_name, label: `${t.table_name} (${t.count})` }))} />
        <Select className="w-32" value={f.action || ''} onChange={(e) => set('action', e.target.value)} placeholder="Action" options={['INSERT', 'UPDATE', 'DELETE']} />
        <Input className="w-28" placeholder="Record id" value={f.record_id || ''} onChange={(e) => set('record_id', e.target.value)} />
        <Input type="date" className="w-40" value={f.from || ''} onChange={(e) => set('from', e.target.value)} />
        <span className="ml-auto text-[12px] text-slate-500">Written by trigger <code>fn_audit()</code> on 22 tables — timestamped, with old vs new JSON</span>
      </Toolbar>
      <DataTable dense loading={loading} rows={data?.rows} onRowClick={setSel} columns={[
        { key: 'created_at', label: 'When', render: (r) => dt(r.created_at) }, { key: 'user_name', label: 'User', render: (r) => r.user_name || <span className="text-slate-400">system</span> },
        { key: 'action', label: 'Action', render: (r) => <StatusBadge status={r.action} /> }, { key: 'table_name', label: 'Table', render: (r) => <span className="font-mono text-[12px]">{r.table_name}</span> },
        { key: 'record_id', label: 'Record' }, { key: 'changed_fields', label: 'Changed', render: (r) => <span className="text-[12px] text-slate-500">{(r.changed_fields || []).join(', ') || (r.action === 'INSERT' ? 'new row' : '')}</span> },
      ]} />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel && `${sel.action} · ${sel.table_name} #${sel.record_id}`} subtitle={sel && `${dt(sel.created_at)} · ${sel.user_name || 'system / trigger'}`} size="lg">{sel && <JsonDiff a={sel} />}</Modal>
    </>
  );
}

function Activity() {
  const [f, set] = useList({ pageSize: 40 });
  const { data, loading } = useApi('/activity', f, { topics: ['security'] });
  return (
    <>
      <Toolbar><Select className="w-48" value={f.action || ''} onChange={(e) => set('action', e.target.value)} placeholder="All actions" options={['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'REVEAL_CNIC', 'EXPORT_CONTACTS', 'BACKUP', 'DOWNLOAD_BACKUP', 'RESET_PASSWORD']} /></Toolbar>
      <DataTable dense loading={loading} rows={data?.rows} columns={[{ key: 'created_at', label: 'When', render: (r) => dt(r.created_at) }, { key: 'user_name', label: 'User', render: (r) => <div><div>{r.user_name}</div><div className="text-[11px] text-slate-400">{r.email}</div></div> },
        { key: 'action', label: 'Action', render: (r) => <Badge tone={r.action.includes('FAIL') ? 'rose' : r.action === 'REVEAL_CNIC' ? 'amber' : 'slate'}>{r.action}</Badge> }, { key: 'details', label: 'Details' }, { key: 'ip', label: 'IP', render: (r) => <span className="font-mono text-[12px]">{r.ip}</span> }]} />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
    </>
  );
}

function Backups() {
  const [run, busy] = useAction();
  const { data, reload } = useApi('/backups', null, { topics: ['security'] });
  return (
    <>
      <Toolbar>
        <span className="text-[12.5px] text-slate-500">SQL snapshot of every base table (INSERT … json_populate_record) with SHA-256 checksum · stored in <code>{data?.dir}</code></span>
        <Button perm="security.backup.create" className="ml-auto" variant="primary" icon={DatabaseBackup} loading={busy} onClick={() => run(() => api('/backups', { method: 'POST' }), (b) => `${b.file_name} · ${num(b.rows_count)} rows`).then(() => reload(true))}>Create backup now</Button>
      </Toolbar>
      {!data?.rows?.length ? <Empty text="No backups yet" icon={DatabaseBackup} /> : (
        <DataTable rows={data.rows} columns={[{ key: 'file_name', label: 'File', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.file_name}</span> }, { key: 'created_at', label: 'Created', render: (r) => dt(r.created_at) },
          { key: 'created_by_name', label: 'By' }, { key: 'tables_count', label: 'Tables', align: 'right' }, { key: 'rows_count', label: 'Rows', align: 'right', render: (r) => num(r.rows_count) },
          { key: 'size_bytes', label: 'Size', align: 'right', render: (r) => `${(r.size_bytes / 1048576).toFixed(1)} MB` }, { key: 'checksum', label: 'SHA-256', render: (r) => <span className="font-mono text-[11px] text-slate-400">{r.checksum.slice(0, 12)}…</span> },
          { key: 'status', label: 'Status', render: (r) => <div><StatusBadge status={r.status} />{r.verified_at && <div className="text-[10.5px] text-slate-400">{ago(r.verified_at)}</div>}</div> },
          { key: 'a', label: '', render: (r) => <div className="flex gap-1"><Button perm="security.backup.create" size="xs" icon={BadgeCheck} onClick={() => run(() => api(`/backups/${r.id}/verify`, { method: 'POST' }), (x) => x.detail).then(() => reload(true))}>Verify</Button><Button perm="security.backup.download" size="xs" icon={Download} onClick={() => download(`/backups/${r.id}/download`)} /></div> }]} />
      )}
    </>
  );
}

export function Security() {
  const [tab, setTab] = useState('users');
  return (
    <div>
      <PageHeader title="Users, Roles & Security" subtitle="Users, module access, switch any button on/off, company branding, audit trail and backups" />
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'Users', perm: 'security.users.view' }, { value: 'roles', label: 'Module access', perm: 'security.roles.view' }, { value: 'features', label: 'Feature permissions', perm: 'security.features.view' }, { value: 'branding', label: 'Company branding', perm: 'security.branding.view' }, { value: 'audit', label: 'Audit log', perm: 'security.audit.view' }, { value: 'activity', label: 'User activity', perm: 'security.activity.view' }, { value: 'backup', label: 'Backup', perm: 'security.backup.view' }]} />
        {tab === 'users' && <Users />}
        {tab === 'roles' && <Roles />}
        {tab === 'audit' && <Audit />}
        {tab === 'activity' && <Activity />}
        {tab === 'backup' && <Backups />}
        {tab === 'features' && <FeaturePermissions />}
        {tab === 'branding' && <Branding />}
      </Card>
    </div>
  );
}
