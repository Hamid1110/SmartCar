import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserPlus, Trophy, Medal } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, date, ago, initials } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, KV, Section, Loading, Stat, Progress, useAction, cx, Tabs, Money, When } from '../components/ui.jsx';
import { Bars } from '../components/charts.jsx';

function ConsultantDrawer({ id, onClose }) {
  const { can } = useAuth();
  const meta = useMeta();
  const [run, busy] = useAction();
  const nav = useNavigate();
  const { data: c, reload } = useApi(`/consultants/${id}`, null, { topics: ['team', 'crm'] });
  const [edit, setEdit] = useState(null);
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={c?.full_name || 'Loading…'}
      subtitle={c && <div className="flex gap-2 mt-1"><StatusBadge status={c.status} /><Badge>{c.specialization}</Badge><Badge tone="slate">{c.branch_name}</Badge></div>}
      actions={c && <>
        <Button perm="team.consultants.duty" size="sm" loading={busy} onClick={() => run(() => api(`/consultants/${id}`, { method: 'PATCH', body: { duty: c.status === 'Off Duty' ? 'On Duty' : 'Off Duty' } }), 'Duty status updated').then(() => reload(true))}>{c.status === 'Off Duty' ? 'Mark on duty' : 'Mark off duty'}</Button>
        <Button perm="team.consultants.edit" size="sm" variant="primary" onClick={() => setEdit({ specialization: c.specialization, branch_id: c.branch_id, discount_limit: c.discount_limit, monthly_target: c.monthly_target, max_active_leads: c.max_active_leads, commission_rate: c.commission_rate })}>Edit</Button>
      </>}>
      {!c ? <Loading /> : <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Active leads" value={`${c.active_leads} / ${c.max_active_leads}`} sub="capacity" />
          <Stat label="This month" value={`${c.bookings_this_month} / ${c.monthly_target}`} sub="bookings vs target" tone="blue" />
          <Stat label="Delivered (all time)" value={num(c.delivered)} sub={pkr(c.revenue, { compact: true })} tone="green" />
          <Stat perm="team.consultants.commission" label="Commission" value={<Money v={c.commission_earned} kind="out" compact />} sub={`${c.commission_rate}% on delivery`} tone="violet" />
        </div>
        <Section title="12-month performance"><Bars data={c.monthly} x="month" height={220} series={[{ key: 'bookings', label: 'Bookings' }, { key: 'delivered', label: 'Delivered', color: '#059669' }]} /></Section>
        <Section title="Profile">
          <KV cols={3} items={[['Login', c.user?.email || 'No login'], ['Last login', c.user?.last_login_at ? ago(c.user.last_login_at) : '—'], ['Discount limit', pkr(c.discount_limit)], ['Avg first response', c.avg_response_min ? `${c.avg_response_min} min` : '—'], ['Total leads', num(c.total_leads)], ['Bookings', num(c.total_bookings)]]} />
        </Section>
        <Section title={`Active pipeline (${c.activeLeads.length})`}>
          <DataTable dense rows={c.activeLeads} onRowClick={(r) => nav(`/crm/inquiries?open=${r.id}`)} columns={[
            { key: 'inquiry_no', label: 'Inquiry' }, { key: 'customer_name', label: 'Customer' }, { key: 'm', label: 'Model', render: (r) => r.make ? `${r.make} ${r.model}` : r.inquiry_type },
            { key: 'priority', label: 'Priority', render: (r) => <StatusBadge status={r.priority} /> }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} />
        </Section>
        <Section title="Assignment history (Assigned → Busy → Completed)">
          <DataTable dense rows={c.assignments} columns={[{ key: 'inquiry_no', label: 'Inquiry' }, { key: 'customer_name', label: 'Customer' }, { key: 'method', label: 'Method', render: (r) => <Badge>{r.method}</Badge> },
            { key: 'assigned_at', label: 'Assigned', render: (r) => date(r.assigned_at) }, { key: 'status', label: 'Assignment', render: (r) => <StatusBadge status={r.status} /> }, { key: 'inquiry_status', label: 'Lead', render: (r) => <StatusBadge status={r.inquiry_status} /> }]} />
        </Section>
      </>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit consultant" size="sm"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/consultants/${id}`, { method: 'PATCH', body: edit }), 'Saved').then(() => { setEdit(null); reload(true); })}>Save</Button></>}>
        {edit && <div className="grid grid-cols-2 gap-3">
          <Field label="Specialization" className="col-span-2"><Select value={edit.specialization} onChange={(e) => setEdit({ ...edit, specialization: e.target.value })} options={meta.enums.specializations} /></Field>
          <Field label="Branch" className="col-span-2"><Select value={edit.branch_id} onChange={(e) => setEdit({ ...edit, branch_id: +e.target.value })} options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
          <Field label="Discount limit"><Input type="number" value={edit.discount_limit} onChange={(e) => setEdit({ ...edit, discount_limit: +e.target.value })} /></Field>
          <Field label="Monthly target"><Input type="number" value={edit.monthly_target} onChange={(e) => setEdit({ ...edit, monthly_target: +e.target.value })} /></Field>
          <Field label="Max active leads"><Input type="number" value={edit.max_active_leads} onChange={(e) => setEdit({ ...edit, max_active_leads: +e.target.value })} /></Field>
          <Field label="Commission %"><Input type="number" step="0.1" value={edit.commission_rate} onChange={(e) => setEdit({ ...edit, commission_rate: +e.target.value })} /></Field>
        </div>}
      </Modal>
    </Drawer>
  );
}

export function Consultants() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [f, setF] = useState({});
  const [open, setOpen] = useState(null);
  const [add, setAdd] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/consultants', f, { topics: ['team', 'crm'] });
  const rows = data?.rows || [];
  const c = (s) => rows.filter((r) => r.status === s).length;
  return (
    <div>
      <PageHeader title="Sales Consultants" subtitle="Availability updates automatically from workload (Available → Assigned → Busy) via database triggers"
        actions={<Button perm="team.consultants.create" variant="primary" icon={UserPlus} onClick={() => setAdd({ specialization: 'New Cars', branch_id: user.branch_id || '' })}>Add consultant</Button>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="Available" value={c('Available')} tone="green" /><Stat label="Assigned" value={c('Assigned')} tone="blue" /><Stat label="Busy (at capacity)" value={c('Busy')} tone="rose" /><Stat label="Off duty" value={c('Off Duty')} />
      </div>
      <Card pad={false}>
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Search consultant" />
          {!user.branch_id && <Select className="w-48" value={f.branch_id || ''} onChange={(e) => setF({ ...f, branch_id: e.target.value })} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <Select className="w-44" value={f.specialization || ''} onChange={(e) => setF({ ...f, specialization: e.target.value })} placeholder="Specialization" options={meta.enums.specializations} />
          <Select className="w-32" value={f.status || ''} onChange={(e) => setF({ ...f, status: e.target.value })} placeholder="Status" options={['Available', 'Assigned', 'Busy', 'Off Duty']} />
        </Toolbar>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 p-3">
          {loading && !rows.length ? <Loading /> : rows.map((r) => (
            <button key={r.id} onClick={() => setOpen(r.id)} className="text-left rounded-xl border border-slate-200 p-4 hover:border-brand-500 hover:shadow-sm bg-white">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-brand-50 text-brand-700 font-bold flex items-center justify-center">{initials(r.full_name)}</div>
                <div className="min-w-0 flex-1"><div className="font-semibold text-slate-800 truncate">{r.full_name}</div><div className="text-[11.5px] text-slate-500 truncate">{r.branch_name}</div></div>
                <StatusBadge status={r.status} />
              </div>
              <div className="mt-3 flex items-center gap-2 text-[11.5px]"><Badge>{r.specialization}</Badge><span className="text-slate-400 ml-auto">{r.avg_response_min ? `${r.avg_response_min} min resp.` : ''}</span></div>
              <div className="mt-3 text-[11.5px] text-slate-500 flex justify-between"><span>Workload</span><span className="font-semibold text-slate-700">{r.active_leads}/{r.max_active_leads}</span></div>
              <Progress className="mt-1" value={(r.active_leads / r.max_active_leads) * 100} tone={r.active_leads >= r.max_active_leads ? 'rose' : r.active_leads / r.max_active_leads > 0.7 ? 'amber' : 'green'} />
              <div className="mt-2 text-[11.5px] text-slate-500 flex justify-between"><span>Target this month</span><span className="font-semibold text-slate-700">{r.bookings_this_month}/{r.monthly_target}</span></div>
              <Progress className="mt-1" value={(r.bookings_this_month / r.monthly_target) * 100} tone="blue" />
            </button>
          ))}
        </div>
      </Card>
      {open && <ConsultantDrawer id={open} onClose={() => setOpen(null)} />}
      <Modal open={!!add} onClose={() => setAdd(null)} title="Add sales consultant" subtitle="Optionally creates a login with the Sales Consultant role"
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/consultants', { method: 'POST', body: add }), 'Consultant added').then((r) => { if (r) { setAdd(null); reload(true); } })}>Save</Button></>}>
        {add && <div className="grid grid-cols-2 gap-3">
          <Field label="Full name" required className="col-span-2"><Input value={add.full_name || ''} onChange={(e) => setAdd({ ...add, full_name: e.target.value })} /></Field>
          <Field label="Branch" required><Select value={add.branch_id} onChange={(e) => setAdd({ ...add, branch_id: e.target.value })} placeholder="Select" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
          <Field label="Specialization" required><Select value={add.specialization} onChange={(e) => setAdd({ ...add, specialization: e.target.value })} options={meta.enums.specializations} /></Field>
          <Field label="Mobile"><Input value={add.phone || ''} onChange={(e) => setAdd({ ...add, phone: e.target.value })} /></Field>
          <Field label="Login email" hint="Leave blank for no login"><Input value={add.email || ''} onChange={(e) => setAdd({ ...add, email: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

export function Leaderboard() {
  const meta = useMeta();
  const { user } = useAuth();
  const [days, setDays] = useState('30');
  const [branch, setBranch] = useState('');
  const { data } = useApi('/consultants/leaderboard', { days, branch_id: branch }, { topics: ['crm', 'team'] });
  const rows = data?.rows || [];
  const medal = ['text-amber-500', 'text-slate-400', 'text-orange-700'];
  return (
    <div>
      <PageHeader title="Sales Leaderboard" subtitle="Bookings, deliveries and commission — commission accrues only after delivery"
        actions={<>
          {!user.branch_id && <Select className="w-48" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <Select className="w-36" value={days} onChange={(e) => setDays(e.target.value)} options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last 12 months' }]} />
        </>} />
      <div className="grid md:grid-cols-3 gap-4 mb-5">
        {rows.slice(0, 3).map((r, i) => (
          <div key={r.id} className={cx('rounded-2xl p-5 border', i === 0 ? 'bg-tint-sand border-amber-200' : 'bg-white border-slate-200')}>
            <div className="flex items-center gap-2"><Medal className={cx('h-6 w-6', medal[i])} /><span className="text-[12px] font-bold uppercase tracking-wider text-slate-500">#{i + 1}</span></div>
            <div className="text-[18px] font-extrabold mt-2">{r.full_name}</div>
            <div className="text-[12px] text-slate-500">{r.branch_name} · {r.specialization}</div>
            <div className="grid grid-cols-3 gap-2 mt-4 text-center">
              <div><div className="text-[20px] font-extrabold">{r.delivered}</div><div className="text-[10.5px] uppercase font-semibold text-slate-500">Delivered</div></div>
              <div><div className="text-[20px] font-extrabold">{r.bookings}</div><div className="text-[10.5px] uppercase font-semibold text-slate-500">Booked</div></div>
              <div><div className="text-[20px] font-extrabold">{r.conversion}%</div><div className="text-[10.5px] uppercase font-semibold text-slate-500">Conversion</div></div>
            </div>
          </div>
        ))}
      </div>
      <Card pad={false} title="All consultants">
        <DataTable rows={rows} columns={[
          { key: 'rank', label: '#', render: (r) => <b>{rows.indexOf(r) + 1}</b> },
          { key: 'full_name', label: 'Consultant', render: (r) => <div><div className="font-semibold">{r.full_name}</div><div className="text-[11px] text-slate-400">{r.branch_name}</div></div> },
          { key: 'specialization', label: 'Specialization' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'bookings', label: 'Bookings', align: 'right' },
          { key: 'delivered', label: 'Delivered', align: 'right' }, { key: 'conversion', label: 'Conversion', align: 'right', render: (r) => `${r.conversion}%` },
          { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => <Money v={r.revenue} kind="total" compact /> }, { key: 'commission', label: 'Commission', perm: 'team.consultants.commission', align: 'right', render: (r) => <Money v={r.commission} kind="out" /> },
        ]} />
      </Card>
    </div>
  );
}
