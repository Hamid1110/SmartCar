import { useState } from 'react';
import { Send, Phone, MessageCircle, Ban, ShieldAlert, Handshake, UserCheck, Wallet, Gavel, FileWarning } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta, useBrand } from '../lib/auth.jsx';
import { pkr, num, date, dt, waLink, today } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, Textarea, KV, Section, Loading, Stat, Note,
  useAction, cx, Tabs, Progress, Money, When, Term, LateChip, LATE_DOT, RiskMeter, SortToggle, ExportButton, Timeline, Empty, Gate } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const showrooms = (meta) => meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }));
const STAGES = ['Normal', 'Follow-up', 'Final Notice', 'Legal Notice', 'Repossession', 'Settled'];
const STAGE_TONE = { Normal: 'slate', 'Follow-up': 'blue', 'Final Notice': 'amber', 'Legal Notice': 'rose', Repossession: 'rose', Settled: 'green' };
const ACTIONS = ['Call', 'WhatsApp', 'SMS', 'Visit', 'Promise to Pay', 'Final Notice', 'Legal Notice', 'Repossession', 'Note'];
const ACTION_COLOR = { Call: 'bg-brand-600', WhatsApp: 'bg-emerald-500', SMS: 'bg-sky-500', Visit: 'bg-violet-500', 'Promise to Pay': 'bg-amber-500', 'Final Notice': 'bg-orange-500', 'Legal Notice': 'bg-rose-600', Repossession: 'bg-rose-800', Payment: 'bg-emerald-600', Note: 'bg-slate-400' };
const CAT_DESC = { Late: '1–30 days overdue', 'Very Late': '31–60 days', 'Extra Late': '61–90 days · defaulter', Critical: '90+ days · legal / repossession' };

function CustomerDrawer({ planId, onClose }) {
  const meta = useMeta();
  const brand = useBrand();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const { data: p, reload } = useApi(`/recovery/plans/${planId}`, null, { topics: ['installments'] });
  const { data: officers } = useApi('/recovery/officers');
  const [act, setAct] = useState(null);
  const [pay, setPay] = useState(null);
  const [bl, setBl] = useState(null);
  if (!p) return <Drawer open onClose={onClose} title="Loading…"><Loading /></Drawer>;
  const wa = (code) => {
    const t = meta.templates.find((x) => x.code === code);
    const text = (t?.body || '').replace('{name}', p.customer_name).replace('{booking_no}', p.booking_no).replace('{days}', p.days_overdue).replace('{amount}', pkr(p.overdue_amount).replace('Rs ', ''));
    return `${text}\n${brand.message_signature || ''}`;
  };
  const sendWa = (code) => {
    window.open(waLink(p.phone, wa(code)), '_blank');
    run(() => api(`/recovery/plans/${planId}/actions`, { method: 'POST', body: { action_type: 'WhatsApp', outcome: 'Sent from ERP', notes: wa(code) } }), 'WhatsApp logged').then(() => reload(true));
  };
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={<span className="flex items-center gap-2">{p.customer_name}{p.is_blacklisted && <Badge tone="dark">BLACKLISTED</Badge>}</span>}
      subtitle={<div className="flex flex-wrap gap-2 mt-1 items-center"><LateChip c={p.late_category} days={p.days_overdue} /><Badge tone={STAGE_TONE[p.recovery_stage]}>{p.recovery_stage}</Badge><span>{p.booking_no} · {p.branch_name}</span><RiskMeter score={p.risk_score} /></div>}>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Overdue now" value={<Money v={p.overdue_amount} kind="overdue" />} sub={`${p.overdue_count} installment(s)`} />
        <Stat label="Total outstanding" value={<Money v={p.outstanding} kind="due" compact />} />
        <Stat perm="recovery.late_charges" label={<Term k="Late charges">Late charges</Term>} value={<Money v={p.late_charges} kind="out" />} sub="charity in Ijarah" />
        <Stat label="Paid late before" value={`${p.paid_late_count} / ${p.paid_count}`} sub={`${p.broken_promises} broken promise(s)`} tone={p.paid_late_count > 2 ? 'rose' : 'slate'} valueClass={p.paid_late_count > 2 ? 'text-rose-600' : undefined} />
      </div>
      <Section title="Take action">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={Phone} perm="recovery.log_action" onClick={() => { window.open(`tel:${p.phone}`); setAct({ action_type: 'Call', outcome: '' }); }}>Call {p.phone}</Button>
          <Button size="sm" icon={MessageCircle} perm="recovery.log_action" className="text-emerald-700" onClick={() => sendWa(p.days_overdue > 60 ? 'FINAL_NOTICE' : 'LATE_NOTICE')}>WhatsApp {p.days_overdue > 60 ? 'final notice' : 'late notice'}</Button>
          <Button size="sm" icon={Handshake} perm="recovery.log_action" onClick={() => setAct({ action_type: 'Promise to Pay', promise_date: today(), promise_amount: p.monthly_amount })}>Record <Term k="PTP">promise to pay</Term></Button>
          <Button size="sm" perm="recovery.log_action" onClick={() => setAct({ action_type: 'Visit', outcome: '' })}>Log visit / note</Button>
          <Button size="sm" variant="primary" icon={Wallet} perm="recovery.collect" onClick={() => { const i = p.schedule.find((x) => x.status !== 'Paid'); if (i) setPay({ id: i.id, amount: i.amount - i.paid_amount, method: 'Cash', seq: i.seq_no }); }}>Collect payment</Button>
        </div>
        <div className="grid md:grid-cols-3 gap-3 mt-4">
          <Gate f="recovery.stage"><Field label="Recovery stage"><Select value={p.recovery_stage} onChange={(e) => run(() => api(`/recovery/plans/${planId}`, { method: 'PATCH', body: { recovery_stage: e.target.value } }), 'Stage updated').then(() => reload(true))} options={STAGES} /></Field></Gate>
          <Gate f="recovery.assign_officer"><Field label="Recovery officer"><Select value={p.recovery_officer_id || ''} onChange={(e) => run(() => api(`/recovery/plans/${planId}`, { method: 'PATCH', body: { recovery_officer_id: e.target.value || null } }), 'Officer assigned').then(() => reload(true))} placeholder="Unassigned" options={(officers?.rows || []).map((o) => ({ value: o.id, label: o.full_name }))} /></Field></Gate>
          <Gate f="recovery.blacklist"><Field label={<Term k="Blacklist">Blacklist</Term>}><Button className="w-full" variant={p.is_blacklisted ? 'outline' : 'danger'} icon={Ban} onClick={() => setBl({ blacklisted: !p.is_blacklisted, reason: '' })}>{p.is_blacklisted ? 'Remove from blacklist' : 'Blacklist customer'}</Button></Field></Gate>
        </div>
        {p.is_blacklisted && <Note tone="amber">Blacklisted: {p.blacklist_reason}</Note>}
      </Section>
      <div className="grid md:grid-cols-2 gap-4">
        <Section title="Follow-up history">
          {!p.actions.length ? <span className="text-[12.5px] text-slate-400">No follow-up yet</span> : (
            <Timeline items={p.actions.map((a) => ({ color: ACTION_COLOR[a.action_type], title: <span className="flex items-center gap-2">{a.action_type}{a.promise_status && <StatusBadge status={a.promise_status === 'Kept' ? 'Paid' : a.promise_status === 'Broken' ? 'Rejected' : 'Pending'} />}</span>,
              sub: <span>{dt(a.created_at)} · {a.officer_name || '—'}{a.outcome ? ` · ${a.outcome}` : ''}{a.promise_date ? ` · promised ${pkr(a.promise_amount)} by ${date(a.promise_date)}` : ''}{a.notes && a.action_type !== 'WhatsApp' ? ` · ${a.notes}` : ''}</span> }))} />
          )}
        </Section>
        <Section title="Installment schedule">
          <div className="max-h-[420px] overflow-y-auto">
            <DataTable dense rows={p.schedule} columns={[
              { key: 'seq_no', label: '#' }, { key: 'due_date', label: 'Due', render: (r) => date(r.due_date) },
              { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind={r.status === 'Paid' ? 'in' : r.days_overdue > 0 ? 'overdue' : 'muted'} /> },
              { key: 'st', label: 'Status', render: (r) => r.status === 'Paid' ? (r.paid_days_late > 5 ? <Badge tone="amber">Paid {r.paid_days_late}d late</Badge> : <Badge tone="green">On time</Badge>)
                : r.days_overdue > 0 ? <LateChip c={r.days_overdue > 90 ? 'Critical' : r.days_overdue > 60 ? 'Extra Late' : r.days_overdue > 30 ? 'Very Late' : 'Late'} days={r.days_overdue} /> : <Badge>Upcoming</Badge> },
            ]} />
          </div>
        </Section>
      </div>
      {p.otherPlans.length > 0 && <Note tone="amber">This customer has other plans too: {p.otherPlans.map((o) => `${o.booking_no} (${o.late_category})`).join(', ')}</Note>}
      <Modal open={!!act} onClose={() => setAct(null)} title={`Log · ${act?.action_type}`} size="sm"
        footer={<><Button onClick={() => setAct(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/recovery/plans/${planId}/actions`, { method: 'POST', body: act }), 'Follow-up saved').then((r) => { if (r) { setAct(null); reload(true); } })}>Save</Button></>}>
        {act && <div className="space-y-3">
          <Field label="Action"><Select value={act.action_type} onChange={(e) => setAct({ ...act, action_type: e.target.value })} options={ACTIONS} /></Field>
          {act.action_type === 'Promise to Pay' ? <div className="grid grid-cols-2 gap-3">
            <Field label="Promised date"><Input type="date" value={act.promise_date} onChange={(e) => setAct({ ...act, promise_date: e.target.value })} /></Field>
            <Field label="Promised amount"><Input type="number" value={act.promise_amount} onChange={(e) => setAct({ ...act, promise_amount: e.target.value })} /></Field>
          </div> : <Field label="Outcome"><Select value={act.outcome || ''} onChange={(e) => setAct({ ...act, outcome: e.target.value })} placeholder="Select"
            options={['No answer', 'Switched off', 'Promised to visit', 'Salary delayed', 'Business loss', 'Asked for 1 week', 'Refused to pay', 'Customer not home', 'Met customer, partial cash promised', 'Couriered (TCS)', 'Sent through lawyer']} /></Field>}
          <Field label="Notes"><Textarea value={act.notes || ''} onChange={(e) => setAct({ ...act, notes: e.target.value })} /></Field>
          {['Final Notice', 'Legal Notice', 'Repossession'].includes(act.action_type) && <Note tone="amber">Recovery stage will move to “{act.action_type}”.</Note>}
        </div>}
      </Modal>
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Collect installment #${pay?.seq}`} size="sm"
        footer={<><Button onClick={() => setPay(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/installments/${pay.id}/pay`, { method: 'POST', body: pay }), (r) => `Receipt ${r.receipt_no} · open promises marked kept`).then((r) => { if (r) { setPay(null); reload(true); } })}>Post payment</Button></>}>
        {pay && <div className="space-y-3">
          <Field label="Amount"><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} options={['Cash', 'Bank Transfer', 'POS', 'Cheque']} /></Field>
          <Field label="Reference"><Input value={pay.reference_no || ''} onChange={(e) => setPay({ ...pay, reference_no: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!bl} onClose={() => setBl(null)} title={bl?.blacklisted ? 'Blacklist customer' : 'Remove from blacklist'} size="sm"
        footer={<><Button onClick={() => setBl(null)}>Cancel</Button><Button variant={bl?.blacklisted ? 'danger' : 'primary'} loading={busy} onClick={() => run(() => api(`/recovery/customers/${p.customer_id}/blacklist`, { method: 'POST', body: bl }), 'Updated').then((r) => { if (r) { setBl(null); reload(true); } })}>Confirm</Button></>}>
        {bl?.blacklisted ? <Field label="Reason"><Textarea value={bl.reason} onChange={(e) => setBl({ ...bl, reason: e.target.value })} placeholder="e.g. 3 broken promises, 95 days overdue" /></Field> : <p className="text-[13px]">The customer will be eligible for new bookings and financing again.</p>}
      </Modal>
    </Drawer>
  );
}

function LateCustomers({ branch, setOpen }) {
  const meta = useMeta();
  const [f, set] = useList({ order: 'desc' });
  const { data, loading } = useApi('/recovery/customers', { ...f, branch_id: branch }, { topics: ['installments'] });
  const cols = [
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-semibold flex items-center gap-1.5">{r.customer_name}{r.is_blacklisted && <Badge tone="dark">BL</Badge>}</div><div className="text-[11px] text-slate-400">{r.phone} · {r.booking_no}</div></div>, csv: (r) => r.customer_name },
    { key: 'late_category', label: 'How late', render: (r) => <LateChip c={r.late_category} days={r.days_overdue} />, csv: (r) => `${r.late_category} (${r.days_overdue}d)` },
    { key: 'overdue_amount', label: 'Overdue', align: 'right', render: (r) => <Money v={r.overdue_amount} kind="overdue" /> },
    { key: 'late_charges', label: <Term k="Late charges">Late charges</Term>, align: 'right', perm: 'recovery.late_charges', render: (r) => <Money v={r.late_charges} kind="out" />, csv: (r) => r.late_charges },
    { key: 'paid_late_count', label: 'Paid late before', align: 'right', render: (r) => <span className={cx('font-bold', r.paid_late_count > 2 ? 'text-rose-600' : r.paid_late_count ? 'text-amber-600' : 'text-emerald-700')}>{r.paid_late_count}×</span> },
    { key: 'risk_score', label: <Term k="Risk score">Risk</Term>, render: (r) => <RiskMeter score={r.risk_score} />, csv: (r) => r.risk_score },
    { key: 'recovery_stage', label: 'Stage', render: (r) => <Badge tone={STAGE_TONE[r.recovery_stage]}>{r.recovery_stage}</Badge> },
    { key: 'officer_name', label: 'Officer', render: (r) => r.officer_name || <Badge tone="amber">Unassigned</Badge> },
    { key: 'last_action_at', label: 'Last follow-up', render: (r) => r.last_action_at ? <div><When d={r.last_action_at} /><div className="text-[11px] text-slate-400">{r.last_action}</div></div> : <Badge tone="rose">Never</Badge>, csv: (r) => r.last_action_at },
    { key: 'open_promise_date', label: <Term k="PTP">PTP</Term>, render: (r) => r.open_promise_date ? <When d={r.open_promise_date} /> : r.broken_promises ? <Badge tone="rose">{r.broken_promises} broken</Badge> : '—', csv: (r) => r.open_promise_date },
  ];
  return (
    <>
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Customer, booking, phone" />
        <div className="flex flex-wrap gap-1">
          {['', 'Late', 'Very Late', 'Extra Late', 'Critical'].map((c) => (
            <button key={c} onClick={() => set('category', c)} className={cx('h-8 px-2.5 rounded-md text-[12px] font-semibold inline-flex items-center gap-1.5', f.category === c || (!f.category && !c) ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>
              {c && <span className={cx('h-2 w-2 rounded-full', LATE_DOT[c])} />}{c || 'All late'}</button>
          ))}
        </div>
        <Select className="w-36" value={f.stage || ''} onChange={(e) => set('stage', e.target.value)} placeholder="Any stage" options={STAGES} />
        <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.blacklisted === '1'} onChange={(e) => set('blacklisted', e.target.checked ? '1' : '')} />Blacklisted</label>
        <Select className="w-44" value={f.order} onChange={(e) => set('order', e.target.value)} options={[{ value: 'desc', label: 'Most overdue first' }, { value: 'asc', label: 'Least overdue first' }, { value: 'risk', label: 'Highest risk first' }]} />
        <div className="ml-auto flex items-center gap-3">
          {data && <span className="text-[12.5px] text-slate-500">Overdue <Money v={data.overdue} kind="overdue" compact /></span>}
          <ExportButton path="/recovery/customers" query={{ ...f, branch_id: branch }} columns={cols} name="late-customers" perm="recovery.export" />
        </div>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} columns={cols} onRowClick={(r) => setOpen(r.plan_id)} rowClass={(r) => (r.late_category === 'Critical' ? 'bg-rose-50/60' : r.late_category === 'Extra Late' ? 'bg-rose-50/30' : '')} empty="No late customers 🎉" />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
    </>
  );
}

function Aging({ branch, setOpen }) {
  const [bucket, setBucket] = useState('');
  const [order, setOrder] = useState('asc');
  const { data } = useApi('/installments/aging', { bucket, branch_id: branch }, { topics: ['installments'] });
  const B = Object.fromEntries((data?.buckets || []).map((b) => [b.bucket, b]));
  const rows = [...(data?.rows || [])].sort((a, b) => (order === 'asc' ? 1 : -1) * (new Date(a.due_date) - new Date(b.due_date)));
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2 p-3 border-b border-slate-100">
        {[['Due in 3 days', 'text-brand-700'], ['Due Today', 'text-amber-600'], ['1-30 Days', 'text-amber-600'], ['31-60 Days', 'text-orange-600'], ['60+ Days', 'text-rose-600'], ['Upcoming', 'text-slate-600']].map(([k, tone]) => (
          <button key={k} onClick={() => setBucket(bucket === k ? '' : k)} className={cx('rounded-lg border p-2.5 text-left', bucket === k ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}>
            <div className="text-[10.5px] font-bold uppercase text-slate-400">{k}</div>
            <div className={cx('text-[17px] font-extrabold', tone)}>{pkr(B[k]?.amount || 0, { compact: true })}</div>
            <div className="text-[11px] text-slate-500">{num(B[k]?.count || 0)} installments</div>
          </button>
        ))}
      </div>
      <Toolbar><SortToggle value={order} onChange={setOrder} labels={['Latest due first', 'Oldest due first']} /></Toolbar>
      <DataTable rows={rows} onRowClick={(r) => setOpen(r.plan_id)} rowClass={(r) => (r.days_overdue > 60 ? 'bg-rose-50/50' : r.days_overdue > 30 ? 'bg-orange-50/40' : '')} columns={[
        { key: 'booking_no', label: 'Booking' }, { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
        { key: 'branch_name', label: 'Branch' }, { key: 'seq_no', label: 'Inst.', align: 'right' }, { key: 'due_date', label: 'Due', render: (r) => <When d={r.due_date} /> },
        { key: 'balance', label: 'Balance', align: 'right', render: (r) => <Money v={r.balance} kind={r.days_overdue > 0 ? 'overdue' : 'due'} /> },
        { key: 'bucket', label: 'Bucket', render: (r) => r.days_overdue > 0 ? <LateChip c={r.days_overdue > 90 ? 'Critical' : r.days_overdue > 60 ? 'Extra Late' : r.days_overdue > 30 ? 'Very Late' : 'Late'} days={r.days_overdue} /> : <Badge tone="blue">{r.bucket}</Badge> },
        { key: 'financier', label: 'Financier', render: (r) => <span className="text-[12px] text-slate-500">{r.financier}</span> },
      ]} />
    </>
  );
}

function Promises({ branch, setOpen }) {
  const [status, setStatus] = useState('Open');
  const [order, setOrder] = useState('asc');
  const { data } = useApi('/recovery/promises', { status, branch_id: branch, order }, { topics: ['installments'] });
  return (
    <>
      <Toolbar>
        {['Open', 'Broken', 'Kept', ''].map((s) => <Button key={s} size="sm" variant={status === s ? 'dark' : 'outline'} onClick={() => setStatus(s)}>{s || 'All'}</Button>)}
        <SortToggle value={order} onChange={setOrder} labels={['Latest promise', 'Earliest promise']} />
        <span className="ml-auto text-[12px] text-slate-500">Open promises turn <b className="text-rose-600">Broken</b> automatically after the date; paying marks them <b className="text-emerald-700">Kept</b>.</span>
      </Toolbar>
      <DataTable rows={data?.rows} onRowClick={(r) => setOpen(r.plan_id)} empty="No promises" columns={[
        { key: 'promise_date', label: 'Promised for', render: (r) => <When d={r.promise_date} /> },
        { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
        { key: 'booking_no', label: 'Booking' }, { key: 'branch_name', label: 'Branch' },
        { key: 'promise_amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.promise_amount} kind={r.promise_status === 'Kept' ? 'in' : r.promise_status === 'Broken' ? 'overdue' : 'due'} /> },
        { key: 'officer_name', label: 'Officer' },
        { key: 'promise_status', label: 'Status', render: (r) => <StatusBadge status={r.promise_status === 'Kept' ? 'Paid' : r.promise_status === 'Broken' ? 'Rejected' : 'Pending'} /> },
        { key: 'd', label: '', render: (r) => r.promise_status === 'Open' && <span className={cx('text-[11.5px] font-semibold', r.days_to_promise <= 0 ? 'text-rose-600' : r.days_to_promise <= 2 ? 'text-amber-600' : 'text-slate-500')}>{r.days_to_promise === 0 ? 'Today' : r.days_to_promise > 0 ? `in ${r.days_to_promise}d` : `${-r.days_to_promise}d ago`}</span> },
      ]} />
    </>
  );
}

function Plans({ branch, setOpen }) {
  const [f, set] = useList();
  const { data, loading } = useApi('/installments/plans', { ...f, branch_id: branch }, { topics: ['installments'] });
  return (
    <>
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Booking or customer" />
        <Select className="w-32" value={f.status || ''} onChange={(e) => set('status', e.target.value)} placeholder="Status" options={['Active', 'Completed', 'Defaulted']} />
        <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.overdue === '1'} onChange={(e) => set('overdue', e.target.checked ? '1' : '')} />Has overdue</label>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} onRowClick={(r) => setOpen(r.id)} columns={[
        { key: 'booking_no', label: 'Booking' }, { key: 'customer_name', label: 'Customer' }, { key: 'branch_name', label: 'Branch' }, { key: 'financier', label: 'Financier' },
        { key: 'monthly_amount', label: 'Monthly', align: 'right', render: (r) => <Money v={r.monthly_amount} /> },
        { key: 'progress', label: 'Progress', render: (r) => <div className="w-28"><Progress value={(r.paid_count / r.tenure_months) * 100} tone="green" /><div className="text-[10.5px] text-slate-400 mt-0.5">{r.paid_count}/{r.tenure_months} paid</div></div> },
        { key: 'collected', label: 'Collected', align: 'right', render: (r) => <Money v={r.collected} kind="in" compact /> },
        { key: 'outstanding', label: 'Outstanding', align: 'right', render: (r) => <Money v={r.outstanding} kind="due" compact /> },
        { key: 'overdue_amount', label: 'Overdue', align: 'right', render: (r) => (r.overdue_amount > 0 ? <Money v={r.overdue_amount} kind="overdue" /> : <Badge tone="green">Clear</Badge>) },
        { key: 'next_due', label: 'Next due', render: (r) => <When d={r.next_due} /> }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]} />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
    </>
  );
}

export default function Recovery() {
  const meta = useMeta();
  const { user } = useAuth();
  const [tab, setTab] = useState('late');
  const [branch, setBranch] = useState('');
  const [open, setOpen] = useState(null);
  const [run, busy] = useAction();
  const { data } = useApi('/recovery/customers', { branch_id: branch, pageSize: 1 }, { topics: ['installments'] });
  const C = Object.fromEntries((data?.categories || []).map((c) => [c.category, c]));
  return (
    <div>
      <PageHeader title="Installments & Recovery" subtitle="Who is late, how late, what was promised and what happens next — every call, visit and promise is recorded"
        actions={<>
          {!user.branch_id && <Select className="w-48" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" options={showrooms(meta)} />}
          <Button variant="primary" icon={Send} perm="recovery.reminders" loading={busy} onClick={() => run(() => api('/installments/reminders', { method: 'POST' }), (r) => `${r.sent} branded WhatsApp/SMS reminder(s) sent`)}>Send due reminders</Button>
        </>} />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><div className="flex items-center gap-2 text-[11px] font-bold uppercase text-emerald-700"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Regular</div><div className="text-[24px] font-extrabold text-emerald-700 mt-1">{num(C.Regular?.count || 0)}</div><div className="text-[11.5px] text-emerald-700/80">paying on time</div></div>
        {['Late', 'Very Late', 'Extra Late', 'Critical'].map((c) => (
          <button key={c} onClick={() => setTab('late')} className={cx('text-left rounded-xl border p-4', c === 'Critical' ? 'bg-rose-700 border-rose-700 text-white' : c === 'Extra Late' ? 'bg-rose-50 border-rose-200' : c === 'Very Late' ? 'bg-orange-50 border-orange-200' : 'bg-amber-50 border-amber-200')}>
            <div className={cx('flex items-center gap-2 text-[11px] font-bold uppercase', c === 'Critical' ? 'text-rose-100' : 'text-slate-600')}><span className={cx('h-2.5 w-2.5 rounded-full', c === 'Critical' ? 'bg-white' : LATE_DOT[c])} />{c}</div>
            <div className={cx('text-[24px] font-extrabold mt-1', c === 'Critical' ? 'text-white' : c === 'Extra Late' ? 'text-rose-600' : c === 'Very Late' ? 'text-orange-600' : 'text-amber-600')}>{num(C[c]?.count || 0)}</div>
            <div className={cx('text-[11.5px]', c === 'Critical' ? 'text-rose-100' : 'text-slate-500')}>{CAT_DESC[c]} · {pkr(C[c]?.amount || 0, { compact: true })}</div>
          </button>
        ))}
      </div>
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'late', label: 'Late customers', perm: 'recovery.late.view' }, { value: 'aging', label: 'Due & aging', perm: 'recovery.aging.view' },
          { value: 'ptp', label: 'Promises to pay', perm: 'recovery.promises.view' }, { value: 'plans', label: 'All plans', perm: 'recovery.plans.view' }]} />
        {tab === 'late' && <LateCustomers branch={branch} setOpen={setOpen} />}
        {tab === 'aging' && <Aging branch={branch} setOpen={setOpen} />}
        {tab === 'ptp' && <Promises branch={branch} setOpen={setOpen} />}
        {tab === 'plans' && <Plans branch={branch} setOpen={setOpen} />}
      </Card>
      {open && <CustomerDrawer planId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
