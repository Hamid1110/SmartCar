import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Wrench, Zap, Siren, CheckCircle2, Truck, Package, Undo2, ShieldCheck, Gauge, Clock, UserPlus } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, date, dt, ago } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, Textarea, KV, Section, Loading, Stat, Note, useAction, cx, Tabs, Progress, Timeline, Empty, Money, When, Term, SortToggle, ExportButton } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const workshops = (meta) => meta.branches.filter((b) => b.has_workshop).map((b) => ({ value: b.id, label: b.name }));

export function NewJobModal({ open, onClose, onCreated }) {
  const meta = useMeta();
  const { user } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState(null);
  useEffect(() => {
    setF(open ? { branch_id: user.branch_id || 1, service_type: 'Periodic Service', priority: 'Normal', labour_charges: 3500, load_balance: false, customer: { full_name: '', phone: '' } } : null);
  }, [open, user.branch_id]);
  return (
    <Modal open={open && !!f} onClose={onClose} size="lg" title="New job card" subtitle="Bay + mechanic are assigned automatically by trigger when capacity is free; otherwise the job is queued (urgent & warranty first)"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Wrench} loading={busy} onClick={() => run(() => api('/workshop/jobs', { method: 'POST', body: f }), (j) => `${j.job_no} · ${j.status === 'In Progress' ? `assigned to bay ${j.bay_no} · ${j.mechanic_name}` : 'queued'} at ${j.branch_name}`).then((r) => { if (r) { onCreated?.(r); onClose(); } })}>Create job card</Button></>}>
      {f && <div className="grid md:grid-cols-2 gap-3">
        <Field label="Customer name" required><Input value={f.customer.full_name} onChange={(e) => setF({ ...f, customer: { ...f.customer, full_name: e.target.value } })} /></Field>
        <Field label="Mobile" required><Input value={f.customer.phone} onChange={(e) => setF({ ...f, customer: { ...f.customer, phone: e.target.value } })} placeholder="0300-1234567" /></Field>
        <Field label="Registration no."><Input value={f.reg_no || ''} onChange={(e) => setF({ ...f, reg_no: e.target.value.toUpperCase() })} placeholder="LEA-22-1234" /></Field>
        <Field label="Model"><Select value={f.model_id || ''} onChange={(e) => setF({ ...f, model_id: e.target.value })} placeholder="Select" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
        <Field label="Service type"><Select value={f.service_type} onChange={(e) => setF({ ...f, service_type: e.target.value })} options={meta.enums.serviceTypes} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} options={['Normal', 'Urgent']} /></Field>
        <Field label="Workshop"><Select value={f.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value })} options={workshops(meta)} /></Field>
        <Field label="Odometer (km)"><Input type="number" value={f.odometer_km || ''} onChange={(e) => setF({ ...f, odometer_km: e.target.value })} /></Field>
        <label className="md:col-span-2 flex items-center gap-2 text-[13px] bg-brand-50 rounded-lg px-3 py-2"><input type="checkbox" checked={f.load_balance} onChange={(e) => setF({ ...f, load_balance: e.target.checked })} /><Gauge className="h-4 w-4 text-brand-600" />Load-balance: send to the least-loaded workshop in the same city</label>
        <Field label="Labour charges (PKR)" hint={f.service_type === 'Warranty Repair' ? 'Warranty: billed to manufacturer (0 to customer)' : ''}><Input type="number" disabled={f.service_type === 'Warranty Repair'} value={f.labour_charges} onChange={(e) => setF({ ...f, labour_charges: e.target.value })} /></Field>
        <Field label="VIN (optional)"><Input value={f.vehicle_vin || ''} onChange={(e) => setF({ ...f, vehicle_vin: e.target.value })} /></Field>
        <Field label="Complaint / work required" className="md:col-span-2"><Textarea value={f.complaint || ''} onChange={(e) => setF({ ...f, complaint: e.target.value })} /></Field>
      </div>}
    </Modal>
  );
}

function JobDrawer({ id, onClose }) {
  const meta = useMeta();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const { data: j, reload } = useApi(`/workshop/jobs/${id}`, null, { topics: ['workshop'] });
  const { data: parts } = useApi(j ? '/parts' : null, { branch_id: j?.branch_id }, { skip: !j });
  const { data: board } = useApi(j?.status === 'Queued' ? '/workshop/board' : null, { branch_id: j?.branch_id }, { skip: j?.status !== 'Queued' });
  const [issue, setIssue] = useState(null);
  const [start, setStart] = useState(null);
  const [method, setMethod] = useState('Cash');
  const edit = can('workshop', 'update');
  const st = (status) => run(() => api(`/workshop/jobs/${id}`, { method: 'PATCH', body: { status } }), `Job ${status}`).then(() => reload(true));
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={j ? `${j.job_no} · ${j.customer_name}` : 'Loading…'}
      subtitle={j && <div className="flex gap-2 mt-1"><StatusBadge status={j.status} /><StatusBadge status={j.priority} />{j.is_warranty && <Badge tone="violet">Warranty</Badge>}{j.escalation_level > 0 && <Badge tone="rose">Escalated L{j.escalation_level}</Badge>}</div>}>
      {!j ? <Loading /> : <>
        {edit && !['Delivered', 'Cancelled'].includes(j.status) && (
          <Section title="Actions">
            <div className="flex flex-wrap gap-2">
              {j.status === 'Queued' && <Button perm="workshop.jobs.start" variant="primary" onClick={() => setStart({})}>Start manually</Button>}
              {j.status === 'In Progress' && <><Button perm="workshop.jobs.issue_parts" icon={Package} onClick={() => setIssue({ quantity: 1 })}>Issue parts</Button><Button perm="workshop.jobs.complete" variant="success" icon={CheckCircle2} loading={busy} onClick={() => st('Completed')}>Mark completed</Button><Button perm="workshop.jobs.complete" onClick={() => st('Queued')}>Re-queue</Button></>}
              {j.status === 'Completed' && <><Select className="w-36" value={method} onChange={(e) => setMethod(e.target.value)} options={['Cash', 'POS', 'Bank Transfer']} />
                <Button perm="workshop.jobs.deliver" variant="primary" icon={Truck} loading={busy} onClick={() => run(() => api(`/workshop/jobs/${id}/deliver`, { method: 'POST', body: { method } }), (r) => r.invoice ? `Delivered · invoice ${r.invoice.invoice_no}` : 'Delivered (no charge)').then(() => reload(true))}>Bill & deliver ({pkr(j.total)})</Button></>}
              {['Queued', 'In Progress'].includes(j.status) && <Button perm="workshop.jobs.cancel" variant="ghost" className="text-rose-600" onClick={() => st('Cancelled')}>Cancel job</Button>}
            </div>
          </Section>
        )}
        <Section title="Job">
          <KV cols={3} items={[['Service', j.service_type], ['Vehicle', `${j.make || ''} ${j.model || ''}`], ['Reg no.', j.reg_no], ['Workshop', j.branch_name], ['Bay', j.bay_no ? `${j.bay_no} (${j.bay_type})` : 'Queued'], ['Mechanic', j.mechanic_name ? `${j.mechanic_name} · ${j.skill}` : '—'],
            ['Received', dt(j.created_at)], ['Promised', <span className={cx(new Date(j.promised_at) < new Date() && ['Queued', 'In Progress'].includes(j.status) && 'text-rose-600 font-bold')}>{dt(j.promised_at)}</span>], ['Odometer', j.odometer_km ? `${num(j.odometer_km)} km` : '—'],
            ['Started', dt(j.started_at)], ['Completed', dt(j.completed_at)], ['Customer phone', j.phone]]} />
          {j.complaint && <p className="mt-3 text-[12.5px] bg-slate-50 rounded-lg p-2.5 text-slate-600">{j.complaint}</p>}
        </Section>
        <Section title={`Parts issued (${pkr(j.parts_amount)})`}>
          {!j.parts.length ? <span className="text-[12px] text-slate-400">No parts issued</span> : (
            <DataTable dense rows={j.parts} columns={[{ key: 'sku', label: 'SKU', render: (r) => <span className="font-mono text-[12px]">{r.sku}</span> }, { key: 'name', label: 'Part', render: (r) => <>{r.name}{r.is_oem && <Badge tone="green" className="ml-1">OEM</Badge>}</> },
              { key: 'quantity', label: 'Qty', align: 'right' }, { key: 'unit_price', label: 'Price', align: 'right', render: (r) => pkr(r.unit_price) }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'a', label: '', render: (r) => r.status === 'Issued' && edit && <Button perm="workshop.jobs.return_parts" size="xs" variant="ghost" icon={Undo2} onClick={() => run(() => api(`/workshop/jobs/${id}/parts/${r.id}/return`, { method: 'POST' }), 'Returned to store').then(() => reload(true))}>Return</Button> }]} />
          )}
          <div className="flex justify-end gap-6 mt-3 text-[13px]"><span>Labour <b>{pkr(j.labour_charges)}</b></span><span>Parts <b>{pkr(j.parts_amount)}</b></span><span>Total <b className="text-brand-700">{pkr(j.total)}</b></span></div>
        </Section>
        {j.invoice && <Section title="Billing"><div className="flex items-center gap-3 text-[13px]"><b>{j.invoice.invoice_no}</b><span>{pkr(j.invoice.total)}</span><StatusBadge status={j.invoice.status} /><Button size="xs" className="ml-auto" onClick={() => window.open(`/invoice/${j.invoice.id}`, '_blank')}>Print invoice</Button></div></Section>}
        <Section title="Lifecycle (audit)"><Timeline items={j.audit.map((a) => ({ title: a.old_status && a.old_status !== a.new_status ? `${a.old_status} → ${a.new_status}` : a.new_status ? `Created (${a.new_status})` : (a.changed_fields || []).join(', '), sub: `${dt(a.created_at)} · ${a.full_name || 'trigger'}` }))} /></Section>
      </>}
      <Modal open={!!issue} onClose={() => setIssue(null)} title="Issue parts to job card" subtitle="Trigger chain: job_parts → stock_movements (Issue) → part_stock guard (blocks negative stock)" size="sm"
        footer={<><Button onClick={() => setIssue(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/workshop/jobs/${id}/parts`, { method: 'POST', body: issue }), 'Part issued').then((r) => { if (r) { setIssue(null); reload(true); } })}>Issue</Button></>}>
        {issue && <div className="space-y-3">
          <Field label="Part (this workshop's store)"><Select value={issue.part_id || ''} onChange={(e) => setIssue({ ...issue, part_id: e.target.value })} placeholder="Select" options={(parts?.rows || []).map((p) => ({ value: p.part_id, label: `${p.sku} · ${p.name} · ${p.quantity} in stock` }))} /></Field>
          <Field label="Quantity"><Input type="number" min={1} value={issue.quantity} onChange={(e) => setIssue({ ...issue, quantity: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!start} onClose={() => setStart(null)} title="Start job manually" size="sm"
        footer={<><Button onClick={() => setStart(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/workshop/jobs/${id}`, { method: 'PATCH', body: { status: 'In Progress', ...start } }), 'Job started').then((r) => { if (r) { setStart(null); reload(true); } })}>Start</Button></>}>
        {start && <div className="space-y-3">
          <Field label="Free bay"><Select value={start.bay_id || ''} onChange={(e) => setStart({ ...start, bay_id: e.target.value })} placeholder={board?.bays?.some((b) => b.bay_status === 'Free') ? 'Select' : 'No free bay'} options={(board?.bays || []).filter((b) => b.bay_status === 'Free').map((b) => ({ value: b.bay_id, label: `${b.bay_no} · ${b.bay_type}` }))} /></Field>
          <Field label="Available mechanic"><Select value={start.mechanic_id || ''} onChange={(e) => setStart({ ...start, mechanic_id: e.target.value })} placeholder="Select" options={meta.mechanics.filter((m) => m.branch_id === j?.branch_id).map((m) => ({ value: m.id, label: `${m.full_name} · ${m.skill}` }))} /></Field>
        </div>}
      </Modal>
    </Drawer>
  );
}

export function BayBoard() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [branch, setBranch] = useState(user.branch_id || '');
  const [open, setOpen] = useState(null);
  const [newJob, setNewJob] = useState(false);
  const [run, busy] = useAction();
  const { data, reload } = useApi('/workshop/board', { branch_id: branch }, { topics: ['workshop'] });
  if (!data) return <Loading />;
  const byBranch = {};
  for (const b of data.bays) (byBranch[b.branch_id] ||= { name: b.branch_name, city: b.city, bays: [] }).bays.push(b);
  return (
    <div>
      <PageHeader title="Service Bay Board" subtitle="Live bays across workshops — jobs auto-assigned on capacity, overdue/urgent jobs escalated every minute"
        actions={<>
          {!user.branch_id && <Select className="w-52" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All workshops" options={workshops(meta)} />}
          {<Button perm="workshop.board.auto_assign" icon={Zap} loading={busy} onClick={() => run(() => api('/workshop/auto-assign', { method: 'POST', body: { branch_id: branch || undefined } }), (r) => `${r.assigned} queued job(s) assigned`).then(() => reload(true))}>Run auto-assign</Button>}
          <Button perm="workshop.board.escalate" icon={Siren} onClick={() => run(() => api('/workshop/escalate', { method: 'POST' }), (r) => `Escalation run: ${r.jobs} job(s), ${r.deliveries} delivery, ${r.installments} installment alerts`)}>Run escalations</Button>
          {<Button perm="workshop.jobs.create" variant="primary" icon={Plus} onClick={() => setNewJob(true)}>New job card</Button>}
        </>} />
      <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-5">
        {data.load.map((l) => (
          <div key={l.branch_id} className={cx('bg-white rounded-xl border p-4 shadow-card cursor-pointer', String(branch) === String(l.branch_id) ? 'border-brand-500' : 'border-slate-200')} onClick={() => !user.branch_id && setBranch(String(branch) === String(l.branch_id) ? '' : l.branch_id)}>
            <div className="text-[11px] font-semibold uppercase text-slate-500">{l.city}</div>
            <div className="text-[13px] font-bold truncate">{l.branch_name}</div>
            <div className="flex items-end justify-between mt-2"><span className="text-[24px] font-extrabold">{l.load_pct ?? 0}%</span><span className="text-[11px] text-slate-500">{l.occupied}/{l.total_bays} bays · {l.queued} queued</span></div>
            <Progress className="mt-1.5" value={l.load_pct} tone={l.load_pct >= 100 ? 'rose' : l.load_pct > 70 ? 'amber' : 'green'} />
            <div className="text-[11px] text-slate-500 mt-1.5">{l.mechanics_free} mechanics free{l.overdue > 0 && <span className="text-rose-600 font-semibold"> · {l.overdue} overdue</span>}</div>
          </div>
        ))}
      </div>
      {Object.entries(byBranch).map(([bid, b]) => (
        <Card key={bid} title={b.name} subtitle={b.city} className="mb-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            {b.bays.map((bay) => (
              <div key={bay.bay_id} onClick={() => bay.job_id && setOpen(bay.job_id)}
                className={cx('rounded-xl border-2 p-3 min-h-[150px] flex flex-col', bay.bay_status === 'Free' ? 'border-emerald-200 bg-emerald-50/50' : bay.bay_status === 'Maintenance' ? 'border-slate-200 bg-slate-50' : bay.is_overdue ? 'border-rose-300 bg-rose-50/60 cursor-pointer' : 'border-brand-200 bg-brand-50/40 cursor-pointer')}>
                <div className="flex items-center justify-between"><span className="text-[15px] font-extrabold">{bay.bay_no}</span><StatusBadge status={bay.bay_status} /></div>
                <div className="text-[11px] text-slate-500">{bay.bay_type}</div>
                {bay.job_id ? (
                  <div className="mt-2 text-[12px] space-y-0.5">
                    <div className="font-bold text-slate-800">{bay.job_no}</div>
                    <div className="text-slate-600 truncate">{bay.make} {bay.model} · {bay.reg_no}</div>
                    <div className="text-slate-500 truncate">{bay.service_type}</div>
                    <div className="flex items-center gap-1 text-slate-500"><Wrench className="h-3 w-3" />{bay.mechanic_name}</div>
                    <div className={cx('flex items-center gap-1', bay.is_overdue ? 'text-rose-600 font-semibold' : 'text-slate-500')}><Clock className="h-3 w-3" />{bay.is_overdue ? `Overdue ${ago(bay.promised_at).replace(' ago', '')}` : `Due ${ago(bay.promised_at)}`}</div>
                    <div className="flex gap-1 pt-1">{bay.priority === 'Urgent' && <Badge tone="rose">Urgent</Badge>}{bay.is_warranty && <Badge tone="violet">Warranty</Badge>}{bay.escalation_level > 0 && <Badge tone="rose">L{bay.escalation_level}</Badge>}</div>
                  </div>
                ) : (
                  <div className="mt-auto">{bay.bay_status !== 'Occupied' && <Button perm="workshop.board.bay_toggle" size="xs" onClick={(e) => { e.stopPropagation(); run(() => api(`/workshop/bays/${bay.bay_id}`, { method: 'PATCH', body: { status: bay.bay_status === 'Free' ? 'Maintenance' : 'Free' } }), 'Bay updated').then(() => reload(true)); }}>{bay.bay_status === 'Free' ? 'Set maintenance' : 'Set free'}</Button>}</div>
                )}
              </div>
            ))}
          </div>
        </Card>
      ))}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title={`Queue (${data.queue.length})`} subtitle="Urgent → warranty → oldest first" pad={false}>
          {!data.queue.length ? <Empty text="No jobs waiting" /> : <DataTable dense rows={data.queue} onRowClick={(r) => setOpen(r.id)} columns={[{ key: 'job_no', label: 'Job' }, { key: 'branch_name', label: 'Workshop' }, { key: 'service_type', label: 'Service' },
            { key: 'priority', label: 'Priority', render: (r) => <StatusBadge status={r.priority} /> }, { key: 'created_at', label: 'Waiting', render: (r) => ago(r.created_at) }]} />}
        </Card>
        <Card title={`Ready for pickup (${data.completed.length})`} subtitle="Completed — bill & deliver" pad={false}>
          {!data.completed.length ? <Empty text="Nothing awaiting pickup" /> : <DataTable dense rows={data.completed} onRowClick={(r) => setOpen(r.id)} columns={[{ key: 'job_no', label: 'Job' }, { key: 'customer_name', label: 'Customer' }, { key: 'reg_no', label: 'Reg' },
            { key: 'total', label: 'Bill', align: 'right', render: (r) => pkr(r.total) }, { key: 'completed_at', label: 'Done', render: (r) => ago(r.completed_at) }]} />}
        </Card>
      </div>
      {open && <JobDrawer id={open} onClose={() => setOpen(null)} />}
      <NewJobModal open={newJob} onClose={() => setNewJob(false)} onCreated={(j) => setOpen(j.id)} />
    </div>
  );
}

export function JobCards() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [f, set] = useList();
  const [open, setOpen] = useState(sp.get('open'));
  const [newJob, setNewJob] = useState(sp.get('new') === '1');
  const { data, loading } = useApi('/workshop/jobs', f, { topics: ['workshop'] });
  return (
    <div>
      <PageHeader title="Job Cards" subtitle="Repairs, periodic services, warranty claims and PDI"
        actions={<Button perm="workshop.jobs.create" variant="primary" icon={Plus} onClick={() => setNewJob(true)}>New job card</Button>} />
      <Card pad={false}>
        <Tabs value={f.status || ''} onChange={(v) => set('status', v)} tabs={['', 'Queued', 'In Progress', 'Completed', 'Delivered', 'Cancelled'].map((s) => ({ value: s, label: s || 'All' }))} />
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Job no, reg no, customer" />
          <Select className="w-44" value={f.service_type || ''} onChange={(e) => set('service_type', e.target.value)} placeholder="Service type" options={meta.enums.serviceTypes} />
          <Select className="w-28" value={f.priority || ''} onChange={(e) => set('priority', e.target.value)} placeholder="Priority" options={['Normal', 'Urgent']} />
          {!user.branch_id && <Select className="w-48" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All workshops" options={workshops(meta)} />}
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.warranty === '1'} onChange={(e) => set('warranty', e.target.checked ? '1' : '')} />Warranty</label>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.overdue === '1'} onChange={(e) => set('overdue', e.target.checked ? '1' : '')} />Overdue</label>
          <SortToggle value={f.order || 'desc'} onChange={(v) => set('order', v)} />
          <div className="ml-auto"><ExportButton path="/workshop/jobs" query={f} name="job-cards" perm="workshop.jobs.export" columns={[{ key: 'job_no', label: 'Job' }, { key: 'created_at', label: 'Created' }, { key: 'customer_name', label: 'Customer' }, { key: 'reg_no', label: 'Reg no' }, { key: 'service_type', label: 'Service' }, { key: 'branch_name', label: 'Workshop' }, { key: 'priority', label: 'Priority' }, { key: 'status', label: 'Status' }, { key: 'total', label: 'Bill' }]} /></div>
        </Toolbar>
        <DataTable loading={loading} rows={data?.rows} onRowClick={(r) => setOpen(r.id)} rowClass={(r) => r.is_overdue ? 'bg-rose-50/40' : ''} columns={[
          { key: 'job_no', label: 'Job', render: (r) => <div><div className="font-semibold">{r.job_no}</div><When d={r.created_at} /></div> },
          { key: 'customer_name', label: 'Customer', render: (r) => <div><div>{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.reg_no} · {r.make} {r.model}</div></div> },
          { key: 'service_type', label: 'Service', render: (r) => <div>{r.service_type}{r.is_warranty && <Badge tone="violet" className="ml-1">W</Badge>}</div> },
          { key: 'branch_name', label: 'Workshop' }, { key: 'bay', label: 'Bay / mechanic', render: (r) => r.bay_no ? `${r.bay_no} · ${r.mechanic_name}` : '—' },
          { key: 'priority', label: 'Priority', render: (r) => <StatusBadge status={r.priority} /> },
          { key: 'total', label: 'Bill', align: 'right', render: (r) => <Money v={r.total} kind={r.status === 'Delivered' ? 'in' : 'due'} /> },
          { key: 'status', label: 'Status', render: (r) => <div className="flex gap-1"><StatusBadge status={r.status} />{r.escalation_level > 0 && <Badge tone="rose">L{r.escalation_level}</Badge>}</div> },
        ]} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      {open && <JobDrawer id={open} onClose={() => { setOpen(null); sp.delete('open'); setSp(sp, { replace: true }); }} />}
      <NewJobModal open={newJob} onClose={() => { setNewJob(false); sp.delete('new'); setSp(sp, { replace: true }); }} onCreated={(j) => setOpen(j.id)} />
    </div>
  );
}

export function Mechanics() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [branch, setBranch] = useState('');
  const [add, setAdd] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/workshop/mechanics', { branch_id: branch }, { topics: ['workshop'] });
  return (
    <div>
      <PageHeader title="Mechanics" subtitle="Technicians, skills and live job allocation"
        actions={<>{!user.branch_id && <Select className="w-52" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All workshops" options={workshops(meta)} />}
          {<Button perm="workshop.mechanics.create" variant="primary" icon={UserPlus} onClick={() => setAdd({ skill: 'General', branch_id: user.branch_id || 1 })}>Add mechanic</Button>}</>} />
      <Card pad={false}>
        <DataTable loading={loading} rows={data?.rows} columns={[
          { key: 'full_name', label: 'Mechanic', render: (r) => <b>{r.full_name}</b> }, { key: 'branch_name', label: 'Workshop' }, { key: 'skill', label: 'Skill', render: (r) => <Badge>{r.skill}</Badge> },
          { key: 'current_job', label: 'Current job', render: (r) => r.current_job || '—' }, { key: 'jobs_30d', label: 'Jobs (30d)', align: 'right' }, { key: 'avg_hours', label: 'Avg hours / job', align: 'right', render: (r) => r.avg_hours ?? '—' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => r.status !== 'Busy' && <Button perm="workshop.mechanics.clock" size="xs" onClick={() => run(() => api(`/workshop/mechanics/${r.id}`, { method: 'PATCH', body: { status: r.status === 'Off Duty' ? 'Available' : 'Off Duty' } }), 'Updated').then(() => reload(true))}>{r.status === 'Off Duty' ? 'Clock in' : 'Clock out'}</Button> },
        ]} />
      </Card>
      <Modal open={!!add} onClose={() => setAdd(null)} title="Add mechanic" size="sm"
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/workshop/mechanics', { method: 'POST', body: add }), 'Mechanic added').then((r) => { if (r) { setAdd(null); reload(true); } })}>Save</Button></>}>
        {add && <div className="space-y-3">
          <Field label="Full name"><Input value={add.full_name || ''} onChange={(e) => setAdd({ ...add, full_name: e.target.value })} /></Field>
          <Field label="Mobile"><Input value={add.phone || ''} onChange={(e) => setAdd({ ...add, phone: e.target.value })} /></Field>
          <Field label="Workshop"><Select value={add.branch_id} onChange={(e) => setAdd({ ...add, branch_id: e.target.value })} options={workshops(meta)} disabled={!!user.branch_id} /></Field>
          <Field label="Skill"><Select value={add.skill} onChange={(e) => setAdd({ ...add, skill: e.target.value })} options={meta.enums.skills} /></Field>
        </div>}
      </Modal>
    </div>
  );
}
