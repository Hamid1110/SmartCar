import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, CarFront, Phone, MessageCircle, CalendarPlus, Download, Eye, Zap, Ban, FileText, Truck, Wallet, CheckCircle2, Swords, Shuffle, Repeat, Landmark } from 'lucide-react';
import { api, useApi, download } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, dt, date, ago, mins, waLink, today } from '../lib/format.js';
import {
  PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, Textarea,
  KV, Section, Timeline, Note, ErrorBox, useAction, Loading, Stat, Tabs, cx, Empty, Progress, Money, When, Term, SortToggle, ExportButton, Gate,
} from '../components/ui.jsx';

export function useList(initial = {}) {
  const [f, setF] = useState({ page: 1, pageSize: 25, ...initial });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v, page: k === 'page' ? v : 1 }));
  return [f, set, setF];
}
function useOpenParam() {
  const [sp, setSp] = useSearchParams();
  const open = sp.get('open');
  const close = () => { sp.delete('open'); setSp(sp, { replace: true }); };
  const setOpen = (id) => { sp.set('open', id); setSp(sp, { replace: true }); };
  return [open, setOpen, close, sp, setSp];
}
const modelLabel = (m) => `${m.make} ${m.model} ${m.variant}`;

// =========================================================================
// New inquiry (lead capture)
// =========================================================================
export function NewInquiryModal({ open, onClose, onCreated }) {
  const meta = useMeta();
  const { user } = useAuth();
  const [run, busy] = useAction();
  const blank = { branch_id: user.branch_id || '', inquiry_type: 'Purchase', model_id: '', source: 'Walk-in', priority: '', budget_max: '', notes: '', assign_to_me: user.role_code === 'sales',
    customer: { full_name: '', phone: '', cnic: '', email: '' } };
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank); /* eslint-disable-next-line */ }, [open]);
  const c = (k, v) => setF((x) => ({ ...x, customer: { ...x.customer, [k]: v } }));
  const s = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    const r = await run(() => api('/inquiries', { method: 'POST', body: { ...f, priority: f.priority || undefined, budget_max: f.budget_max || undefined } }),
      (x) => `${x.inquiry_no} created${x.consultant ? ` · assigned to ${x.consultant.full_name}` : ''}`);
    if (r) { onCreated?.(r); onClose(); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New customer inquiry" subtitle="Website, mobile app, call centre or walk-in — auto-assigned to the best available consultant" size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={UserPlus} loading={busy} onClick={submit}>Create inquiry</Button></>}>
      <div className="grid md:grid-cols-2 gap-x-4 gap-y-3">
        <div className="md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Customer</div>
        <Field label="Full name" required><Input value={f.customer.full_name} onChange={(e) => c('full_name', e.target.value)} placeholder="e.g. Ahmed Khan" /></Field>
        <Field label="Mobile (+92)" required><Input value={f.customer.phone} onChange={(e) => c('phone', e.target.value)} placeholder="0300-1234567" /></Field>
        <Field label="CNIC" hint="Encrypted at rest · used for 1-vehicle-per-CNIC rule"><Input value={f.customer.cnic} onChange={(e) => c('cnic', e.target.value)} placeholder="35202-1234567-1" /></Field>
        <Field label="Email"><Input value={f.customer.email} onChange={(e) => c('email', e.target.value)} placeholder="optional" /></Field>
        <div className="md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-2">Inquiry</div>
        <Field label="Preferred showroom" required><Select value={f.branch_id} disabled={!!user.branch_id} onChange={(e) => s('branch_id', e.target.value)} placeholder="Select branch" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
        <Field label="Inquiry type" required><Select value={f.inquiry_type} onChange={(e) => s('inquiry_type', e.target.value)} options={meta.enums.inquiryTypes} /></Field>
        <Field label="Car model & variant" required={f.inquiry_type !== 'Service'} className="md:col-span-2"><Select value={f.model_id} onChange={(e) => s('model_id', e.target.value)} placeholder="Select model / variant" options={meta.models.map((m) => ({ value: m.id, label: `${modelLabel(m)} — ${pkr(m.base_price)}` }))} /></Field>
        <Field label="Source"><Select value={f.source} onChange={(e) => s('source', e.target.value)} options={meta.enums.sources} /></Field>
        <Field label="Priority" hint="Leave blank to auto-score"><Select value={f.priority} onChange={(e) => s('priority', e.target.value)} placeholder="Auto" options={meta.enums.priorities} /></Field>
        <Field label="Budget (PKR)"><Input type="number" value={f.budget_max} onChange={(e) => s('budget_max', e.target.value)} /></Field>
        <Field label="Consultant"><Select value={f.consultant_id || ''} onChange={(e) => s('consultant_id', e.target.value)} placeholder={f.assign_to_me ? 'Assign to me' : 'Auto-assign (branch + specialization + load)'}
          options={meta.consultants.filter((x) => String(x.branch_id) === String(f.branch_id) && x.status !== 'Off Duty').map((x) => ({ value: x.id, label: `${x.full_name} · ${x.specialization}` }))} disabled={user.role_code === 'sales'} /></Field>
        <Field label="Notes" className="md:col-span-2"><Textarea value={f.notes} onChange={(e) => s('notes', e.target.value)} placeholder="Colour preference, trade-in car, financing needs…" /></Field>
      </div>
    </Modal>
  );
}

// =========================================================================
// Book vehicle (PBO) — ACID: lock VIN + booking + advance payment + receipt
// =========================================================================
export function BookModal({ open, onClose, inquiry, onBooked }) {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState({});
  const [cust, setCust] = useState({ full_name: '', phone: '', cnic: '' });
  const modelId = f.model_id ?? inquiry?.model_id ?? '';
  const branchId = f.branch_id ?? inquiry?.branch_id ?? user.branch_id ?? '';
  const { data: stock } = useApi(open ? '/vehicles' : null, { status: 'Available', model_id: modelId, pageSize: 100, sort: 'branch_name' }, { topics: ['stock'], skip: !open || !modelId });
  const { data: tis } = useApi(open && inquiry ? '/trade-ins' : null, { customer_id: inquiry?.customer_id, status: 'Approved' }, { skip: !open || !inquiry });
  useEffect(() => { if (open) { setF({ payment_mode: 'Full Cash', method: 'Bank Transfer', advance_amount: '', discount: '' }); setCust({ full_name: '', phone: '', cnic: '' }); } }, [open]);
  const veh = stock?.rows?.find((v) => String(v.id) === String(f.vehicle_id));
  const ti = tis?.rows?.find((t) => String(t.id) === String(f.trade_in_id));
  const net = veh ? veh.list_price - (Number(f.discount) || 0) - (ti ? Number(ti.approved_value) : 0) : 0;
  const limit = meta.consultants.find((c) => c.id === (inquiry?.consultant_id || user.consultant_id))?.discount_limit;
  const s = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    const body = { ...f, inquiry_id: inquiry?.id, branch_id: branchId, customer: inquiry ? undefined : cust };
    const r = await run(() => api('/bookings', { method: 'POST', body }), (x) => `PBO ${x.booking.booking_no} issued · receipt ${x.payment.receipt_no}${x.discountPending ? ' · discount sent for approval' : ''}`);
    if (r) { onBooked?.(r); onClose(); }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={inquiry ? `Book vehicle · ${inquiry.inquiry_no}` : 'Book vehicle (walk-in PBO)'}
      subtitle="The chassis is row-locked (SELECT … FOR UPDATE) and the booking only commits together with a verified advance payment"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={CarFront} loading={busy} onClick={submit} disabled={!veh || !(Number(f.advance_amount) > 0)}>Confirm booking & receipt</Button></>}>
      <div className="grid md:grid-cols-2 gap-x-4 gap-y-3">
        {!inquiry && <>
          <Field label="Customer name" required><Input value={cust.full_name} onChange={(e) => setCust({ ...cust, full_name: e.target.value })} /></Field>
          <Field label="Mobile" required><Input value={cust.phone} onChange={(e) => setCust({ ...cust, phone: e.target.value })} placeholder="0300-1234567" /></Field>
          <Field label="CNIC" required hint="One active booking per CNIC"><Input value={cust.cnic} onChange={(e) => setCust({ ...cust, cnic: e.target.value })} placeholder="35202-1234567-1" /></Field>
          <Field label="Booking branch" required><Select value={branchId} disabled={!!user.branch_id} onChange={(e) => s('branch_id', e.target.value)} placeholder="Select" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
        </>}
        <Field label="Model / variant" className="md:col-span-2"><Select value={modelId} onChange={(e) => setF((x) => ({ ...x, model_id: e.target.value, vehicle_id: '' }))} placeholder="Select model" options={meta.models.map((m) => ({ value: m.id, label: modelLabel(m) }))} /></Field>
        <Field label="Chassis / VIN (available stock)" className="md:col-span-2" hint={stock ? `${stock.total} available unit(s) across branches — other-branch units require an inter-branch transfer before delivery` : ''}>
          <Select value={f.vehicle_id || ''} onChange={(e) => s('vehicle_id', e.target.value)} placeholder={modelId ? 'Select chassis' : 'Pick a model first'}
            options={(stock?.rows || []).map((v) => ({ value: v.id, label: `${v.vin} · ${v.color} · ${v.condition} · ${v.branch_name}${String(v.branch_id) === String(branchId) ? '' : ' (transfer)'} · ${pkr(v.list_price)}` }))} />
        </Field>
        <Field label="Payment mode"><Select value={f.payment_mode} onChange={(e) => s('payment_mode', e.target.value)} options={meta.enums.paymentModes} /></Field>
        {f.payment_mode === 'Bank Leasing' ? <Field label="Financing bank"><Select value={f.financier || ''} onChange={(e) => s('financier', e.target.value)} placeholder="Select bank" options={meta.banks} /></Field> : <div />}
        {can('crm.bookings.discount') && <Field label="Discount requested (PKR)" hint={limit ? `Your limit ${pkr(limit)} — above this goes to Finance for approval` : ''}><Input type="number" value={f.discount} onChange={(e) => s('discount', e.target.value)} /></Field>}
        <Field label="Apply approved trade-in"><Select value={f.trade_in_id || ''} onChange={(e) => s('trade_in_id', e.target.value)} placeholder={tis?.rows?.length ? 'None' : 'No approved trade-in'} options={(tis?.rows || []).map((t) => ({ value: t.id, label: `${t.trade_no} · ${t.make} ${t.model} ${t.model_year} · ${pkr(t.approved_value)}` }))} /></Field>
        <Field label="Advance received (PKR)" required><Input type="number" value={f.advance_amount} onChange={(e) => s('advance_amount', e.target.value)} /></Field>
        <Field label="Payment method"><Select value={f.method} onChange={(e) => s('method', e.target.value)} options={['Bank Transfer', 'POS', 'Cheque', 'Cash']} /></Field>
        <Field label="Bank / POS reference"><Input value={f.reference_no || ''} onChange={(e) => s('reference_no', e.target.value)} placeholder="IBFT / slip no." /></Field>
        <Field label="Promised delivery"><Input type="date" value={f.promised_delivery || ''} onChange={(e) => s('promised_delivery', e.target.value)} /></Field>
      </div>
      {veh && (
        <div className="mt-4 rounded-xl bg-tint-blue p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-[12.5px]">
          <div><div className="text-slate-500 font-semibold">List price</div><div className="font-bold text-[15px]">{pkr(veh.list_price)}</div></div>
          <div><div className="text-slate-500 font-semibold">Discount</div><div className="font-bold text-[15px]">−{pkr(f.discount || 0)}{limit && Number(f.discount) > limit && <Badge tone="amber" className="ml-1">approval</Badge>}</div></div>
          <div><div className="text-slate-500 font-semibold">Trade-in credit</div><div className="font-bold text-[15px]">−{pkr(ti?.approved_value || 0)}</div></div>
          <div><div className="text-slate-500 font-semibold">Net payable</div><div className="font-extrabold text-[17px] text-brand-700">{pkr(net)}</div></div>
        </div>
      )}
    </Modal>
  );
}

// =========================================================================
// Inquiry detail drawer
// =========================================================================
function InquiryDrawer({ id, onClose }) {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [run, busy] = useAction();
  const { data: d, reload } = useApi(id ? `/inquiries/${id}` : null, null, { topics: ['crm'], skip: !id });
  const [lost, setLost] = useState(false);
  const [reason, setReason] = useState('');
  const [td, setTd] = useState(false);
  const [tdAt, setTdAt] = useState('');
  const [book, setBook] = useState(false);
  const [assign, setAssign] = useState('');
  const nav = useNavigate();
  if (!id) return null;
  const editable = d?.editable && can('crm', 'update');
  const move = (status, extra = {}) => run(() => api(`/inquiries/${id}`, { method: 'PATCH', body: { status, ...extra } }), `Moved to ${status}`).then(() => reload(true));
  const flow = ['New', 'Contacted', 'Test Drive', 'Negotiation'];
  return (
    <Drawer open onClose={onClose} title={d ? `${d.inquiry_no} · ${d.customer_name}` : 'Loading…'}
      subtitle={d && <div className="flex items-center gap-2 mt-1"><StatusBadge status={d.status} /><StatusBadge status={d.priority} /><Badge>{d.inquiry_type}</Badge><Badge tone="sky">{d.source}</Badge></div>}
      actions={d && editable && !['Booked', 'Delivered', 'Lost'].includes(d.status) && d.inquiry_type !== 'Service' && <Button perm="crm.inquiries.book" variant="primary" size="sm" icon={CarFront} onClick={() => setBook(true)}>Book vehicle</Button>}>
      {!d ? <Loading /> : <>
        {editable && !['Booked', 'Delivered', 'Lost'].includes(d.status) && (
          <Section title="Move through pipeline">
            <div className="flex flex-wrap gap-2">
              {flow.map((s) => <Button perm="crm.inquiries.status" key={s} size="sm" variant={d.status === s ? 'dark' : 'outline'} disabled={d.status === s || busy} onClick={() => move(s)}>{s}</Button>)}
              <Button perm="crm.inquiries.test_drive" size="sm" icon={CalendarPlus} onClick={() => setTd(true)}>Schedule test drive</Button>
              <Button perm="crm.inquiries.mark_lost" size="sm" variant="ghost" className="text-rose-600" icon={Ban} onClick={() => setLost(true)}>Mark lost</Button>
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              {['Hot', 'Warm', 'Cold'].map((p) => <Button perm="crm.inquiries.priority" key={p} size="xs" variant={d.priority === p ? 'dark' : 'outline'} onClick={() => run(() => api(`/inquiries/${id}`, { method: 'PATCH', body: { priority: p } })).then(() => reload(true))}>{p}</Button>)}
            </div>
          </Section>
        )}
        {d.status === 'Lost' && editable && <Note tone="amber">Lost: {d.lost_reason || '—'} <button className="underline ml-2 font-semibold" onClick={() => move('Contacted')}>Re-open lead</button></Note>}
        <Section title="Customer & interest">
          <KV items={[['Customer', d.customer.full_name], ['Mobile', <span className="flex items-center gap-2">{d.customer.phone}{editable && can('crm.inquiries.contact') && <><a href={`tel:${d.customer.phone}`} className="text-brand-600"><Phone className="h-3.5 w-3.5" /></a><a target="_blank" rel="noreferrer" href={waLink(d.customer.phone, `Assalam-o-Alaikum ${d.customer.full_name}, this is ${user.full_name} from Smart Car ${d.branch_name}.`)} className="text-emerald-600"><MessageCircle className="h-3.5 w-3.5" /></a></>}</span>],
            ['CNIC', d.customer.cnic_masked || '—'], ['City', d.customer.city], ['Model', d.make ? `${d.make} ${d.model} ${d.variant}` : '—'], ['Budget', pkr(d.budget_max)],
            ['Branch', d.branch_name], ['Consultant', d.consultant_name || 'Unassigned'], ['Received', dt(d.created_at)], ['First response', d.response_minutes != null ? mins(d.response_minutes) : 'Pending']]} />
          {d.customer.is_blacklisted && <Note tone="amber">Customer is <b>blacklisted</b> in Recovery — do not book or finance without Finance approval.</Note>}
          {d.notes && <p className="text-[12.5px] text-slate-600 mt-3 bg-slate-50 rounded-lg p-2.5">{d.notes}</p>}
        </Section>
        {can('crm.inquiries.assign') && !['Delivered', 'Lost'].includes(d.status) && (
          <Section title="Consultant assignment">
            <div className="flex gap-2">
              <Select value={assign} onChange={(e) => setAssign(e.target.value)} placeholder="Auto-assign (least loaded, matching specialization)"
                options={meta.consultants.filter((c) => c.branch_id === d.branch_id && c.status !== 'Off Duty').map((c) => ({ value: c.id, label: `${c.full_name} · ${c.specialization} · ${c.status}` }))} />
              <Button icon={Shuffle} loading={busy} onClick={() => run(() => api(`/inquiries/${id}/assign`, { method: 'POST', body: { consultant_id: assign || undefined } }), (c) => `Assigned to ${c.full_name}`).then(() => reload(true))}>Assign</Button>
            </div>
          </Section>
        )}
        <div className="grid md:grid-cols-2 gap-4">
          <Section title="Status history (trigger-logged)">
            <Timeline items={d.history.map((h) => ({ title: `${h.from_status ? `${h.from_status} → ` : ''}${h.to_status}`, sub: `${dt(h.changed_at)}${h.changed_by_name ? ` · ${h.changed_by_name}` : ''}${h.note ? ` · ${h.note}` : ''}`,
              color: h.to_status === 'Lost' ? 'bg-slate-400' : h.to_status === 'Delivered' ? 'bg-emerald-500' : 'bg-brand-600' }))} />
          </Section>
          <div className="space-y-4">
            <Section title="Test drives">
              {!d.drives.length ? <div className="text-[12.5px] text-slate-400">None scheduled</div> : d.drives.map((t) => (
                <div key={t.id} className="flex items-center gap-2 text-[12.5px] py-1">
                  <StatusBadge status={t.status} /><span>{dt(t.scheduled_at)}</span>
                  {t.status === 'Scheduled' && editable && <><Button size="xs" className="ml-auto" onClick={() => run(() => api(`/test-drives/${t.id}`, { method: 'PATCH', body: { status: 'Completed' } }), 'Test drive completed').then(() => reload(true))}>Done</Button>
                    <Button size="xs" variant="ghost" onClick={() => run(() => api(`/test-drives/${t.id}`, { method: 'PATCH', body: { status: 'No Show' } })).then(() => reload(true))}>No show</Button></>}
                </div>
              ))}
            </Section>
            <Section title="Bookings">
              {!d.bookings.length ? <div className="text-[12.5px] text-slate-400">No booking yet</div> : d.bookings.map((b) => (
                <button key={b.id} onClick={() => nav(`/crm/bookings?open=${b.id}`)} className="w-full flex items-center gap-2 text-[12.5px] py-1 hover:text-brand-600"><b>{b.booking_no}</b><span className="text-slate-500">{b.vin}</span><StatusBadge status={b.status} className="ml-auto" /></button>
              ))}
            </Section>
            <Section title="Messages">
              {!d.messages.length ? <div className="text-[12.5px] text-slate-400">No messages</div> : d.messages.slice(0, 5).map((m) => (
                <div key={m.id} className="text-[12px] py-1.5 border-b border-slate-100 last:border-0"><div className="flex items-center gap-2"><Badge tone={m.channel === 'WhatsApp' ? 'green' : 'blue'}>{m.channel}</Badge><span className="text-slate-400">{ago(m.created_at)}</span></div><div className="text-slate-600 mt-1 line-clamp-2">{m.body}</div></div>
              ))}
            </Section>
          </div>
        </div>
      </>}
      <Modal open={lost} onClose={() => setLost(false)} title="Mark lead as lost" size="sm" footer={<><Button onClick={() => setLost(false)}>Cancel</Button><Button variant="danger" disabled={!reason} onClick={() => move('Lost', { lost_reason: reason }).then(() => setLost(false))}>Mark lost</Button></>}>
        <Field label="Reason"><Select value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Select reason" options={['Price too high', 'Bought from competitor', 'Delivery time too long', 'Bank financing rejected', 'Not reachable after 5 attempts', 'Postponed purchase', 'Preferred used car market', 'Trade-in value too low']} /></Field>
      </Modal>
      <Modal open={td} onClose={() => setTd(false)} title="Schedule test drive" size="sm" footer={<><Button onClick={() => setTd(false)}>Cancel</Button><Button variant="primary" disabled={!tdAt} loading={busy} onClick={() => run(() => api(`/inquiries/${id}/test-drives`, { method: 'POST', body: { scheduled_at: new Date(tdAt).toISOString() } }), 'Test drive scheduled · WhatsApp reminder sent').then(() => { setTd(false); reload(true); })}>Schedule</Button></>}>
        <Field label="Date & time"><Input type="datetime-local" value={tdAt} onChange={(e) => setTdAt(e.target.value)} /></Field>
      </Modal>
      {d && <BookModal open={book} onClose={() => setBook(false)} inquiry={d} onBooked={() => reload(true)} />}
    </Drawer>
  );
}

// =========================================================================
// Inquiries list
// =========================================================================
export function Inquiries() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [f, set] = useList({ active: user.role_code === 'sales' ? '1' : '' });
  const [open, setOpen, close] = useOpenParam();
  const [newOpen, setNewOpen] = useState(false);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/inquiries', f, { topics: ['crm'] });
  const cols = [
    { key: 'inquiry_no', label: 'Inquiry', sortable: true, render: (r) => <div><div className="font-semibold text-slate-800">{r.inquiry_no}</div><When d={r.created_at} /></div>, csv: (r) => r.inquiry_no },
    { key: 'customer_name', label: 'Customer', sortable: true, render: (r) => <div><div className="font-medium">{r.customer_name}</div>{can('crm.inquiries.col.phone') && <div className="text-[11px] text-slate-400">{r.customer_phone}</div>}</div> },
    { key: 'model', label: 'Interest', render: (r) => <div><div>{r.make ? `${r.make} ${r.model}` : '—'}</div><div className="text-[11px] text-slate-400">{r.inquiry_type} · {r.source}</div></div> },
    { key: 'branch_name', label: 'Branch', sortable: true },
    { key: 'consultant_name', label: 'Consultant', render: (r) => r.consultant_name || <Badge tone="amber">Unassigned</Badge> },
    { key: 'response_minutes', label: <Term k="KPI">Response</Term>, perm: 'crm.inquiries.col.response', sortable: true, render: (r) => <span className={cx(r.response_minutes > 240 && 'text-rose-600 font-semibold')}>{mins(r.response_minutes)}</span> },
    { key: 'priority', label: 'Priority', sortable: true, render: (r) => <StatusBadge status={r.priority} /> },
    { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <div>
      <PageHeader title="Inquiries" subtitle="Every lead from website, app, call centre and walk-ins — with real-time status tracking"
        actions={<>
          {<Button perm="crm.inquiries.auto_assign" icon={Zap} loading={busy} onClick={() => run(() => api('/inquiries/auto-assign', { method: 'POST', body: {} }), (r) => `${r.assigned} unassigned lead(s) auto-assigned`).then(() => reload(true))}>Auto-assign</Button>}
          <Button perm="crm.inquiries.create" variant="primary" icon={UserPlus} onClick={() => setNewOpen(true)}>New inquiry</Button>
        </>} />
      <Card pad={false}>
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Search name, phone, INQ-no, model" />
          <Select className="w-36" value={f.status || ''} onChange={(e) => set('status', e.target.value)} placeholder="All statuses" options={meta.enums.inquiryStatus} />
          <Select className="w-28" value={f.priority || ''} onChange={(e) => set('priority', e.target.value)} placeholder="Priority" options={meta.enums.priorities} />
          <Select className="w-32" value={f.type || ''} onChange={(e) => set('type', e.target.value)} placeholder="Type" options={meta.enums.inquiryTypes} />
          <Select className="w-32" value={f.source || ''} onChange={(e) => set('source', e.target.value)} placeholder="Source" options={meta.enums.sources} />
          {!user.branch_id && can('crm.inquiries.filter.branch') && <Select className="w-44" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600 ml-1"><input type="checkbox" checked={f.active === '1'} onChange={(e) => set('active', e.target.checked ? '1' : '')} />Open leads only</label>
          <SortToggle value={f.order || 'desc'} onChange={(v) => set('order', v)} />
          <div className="ml-auto"><ExportButton path="/inquiries" query={f} columns={cols} name="inquiries" perm="crm.inquiries.export" /></div>
        </Toolbar>
        <DataTable columns={cols} rows={data?.rows} loading={loading} onRowClick={(r) => setOpen(r.id)} sort={f.sort} onSort={(s) => set('sort', s)}
          rowClass={(r) => r.priority === 'Hot' && ['New', 'Contacted'].includes(r.status) ? 'bg-rose-50/30' : ''} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      {open && <InquiryDrawer id={open} onClose={close} />}
      <NewInquiryModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={(r) => setOpen(r.id)} />
    </div>
  );
}

// =========================================================================
// Pipeline (kanban)
// =========================================================================
export function Pipeline() {
  const { user } = useAuth();
  const meta = useMeta();
  const [prio, setPrio] = useState('');
  const [branch, setBranch] = useState('');
  const [open, setOpen] = useState(null);
  const { data } = useApi('/inquiries/board', { priority: prio, branch_id: branch }, { topics: ['crm'] });
  const cols = ['New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked', 'Delivered', 'Lost'];
  const colTone = { New: 'border-t-blue-500', Contacted: 'border-t-sky-500', 'Test Drive': 'border-t-violet-500', Negotiation: 'border-t-amber-500', Booked: 'border-t-indigo-500', Delivered: 'border-t-emerald-500', Lost: 'border-t-slate-400' };
  return (
    <div>
      <PageHeader title="Pipeline Board" subtitle="New → Contacted → Test Drive → Negotiation → Booked → Delivered / Lost (closed columns show last 7 days)"
        actions={<>
          {!user.branch_id && <Select className="w-48" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <Select className="w-32" value={prio} onChange={(e) => setPrio(e.target.value)} placeholder="All priority" options={['Hot', 'Warm', 'Cold']} />
        </>} />
      {!data ? <Loading /> : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {cols.map((c) => {
            const items = data.rows.filter((r) => r.status === c);
            const count = data.counts.find((x) => x.status === c)?.count || 0;
            return (
              <div key={c} className={cx('w-[272px] shrink-0 bg-slate-100/70 rounded-xl border-t-4', colTone[c])}>
                <div className="px-3 py-2.5 flex items-center justify-between"><span className="text-[13px] font-bold text-slate-700">{c}</span><Badge>{num(count)}</Badge></div>
                <div className="px-2 pb-2 space-y-2 max-h-[calc(100vh-260px)] overflow-y-auto">
                  {items.map((r) => (
                    <button key={r.id} onClick={() => setOpen(r.id)} className="w-full text-left bg-white rounded-lg border border-slate-200 p-2.5 hover:border-brand-500 hover:shadow-sm">
                      <div className="flex items-center justify-between"><span className="text-[11px] font-semibold text-slate-400">{r.inquiry_no}</span><StatusBadge status={r.priority} /></div>
                      <div className="text-[13px] font-semibold text-slate-800 mt-1 truncate">{r.customer_name}</div>
                      <div className="text-[12px] text-slate-500 truncate">{r.make ? `${r.make} ${r.model} ${r.variant}` : r.inquiry_type}</div>
                      <div className="flex items-center justify-between mt-1.5 text-[11px] text-slate-400"><span className="truncate">{r.consultant_name || 'Unassigned'}</span><span>{ago(r.created_at)}</span></div>
                    </button>
                  ))}
                  {count > items.length && <div className="text-center text-[11px] text-slate-400 py-1">+{count - items.length} more in list view</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {open && <InquiryDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// =========================================================================
// Bookings
// =========================================================================
function BookingDrawer({ id, onClose }) {
  const meta = useMeta();
  const { can, user } = useAuth();
  const [run, busy] = useAction();
  const nav = useNavigate();
  const { data: d, reload } = useApi(id ? `/bookings/${id}` : null, null, { topics: ['crm', 'approvals', 'stock'], skip: !id });
  const [pay, setPay] = useState(null);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState(false);
  const [pf, setPf] = useState({ tenure_months: 24, markup_rate: 14 });
  const [sale, setSale] = useState(false);
  const [fp, setFp] = useState({ method: 'Bank Transfer' });
  if (!id) return null;
  const edit = can('crm', 'update');
  const atBranch = d && d.vehicle_branch_id === d.branch_id;
  const paidPct = d ? (d.amount_paid / d.net_price) * 100 : 0;
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={d ? `${d.booking_no} · ${d.customer_name}` : 'Loading…'}
      subtitle={d && <div className="flex gap-2 mt-1 items-center"><StatusBadge status={d.status} /><Badge>{d.payment_mode}</Badge>{d.discount_status === 'Pending' && <Badge tone="amber">Discount pending approval</Badge>}<span className="text-slate-400">{d.inquiry_no}</span></div>}>
      {!d ? <Loading /> : <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label={<Term k="Net price">Net price</Term>} value={<Money v={d.net_price} kind="total" compact />} sub={pkr(d.net_price)} />
          <Stat label="Paid" value={<Money v={d.amount_paid} kind="in" compact />} sub={`${paidPct.toFixed(0)}%`} tone="green" />
          <Stat label={<Term k="Balance">Balance</Term>} value={<Money v={d.balance} kind={d.balance > 0 ? 'due' : 'in'} compact />} tone={d.balance > 0 ? 'amber' : 'green'} />
          <Stat label="Delivery" value={date(d.promised_delivery)} sub={d.status === 'Delivered' ? `Delivered ${date(d.delivered_at)}` : new Date(d.promised_delivery) < new Date() ? 'Overdue' : 'Promised'} tone={new Date(d.promised_delivery) < new Date() && d.status !== 'Delivered' ? 'rose' : 'slate'} />
        </div>
        <Progress value={paidPct} tone="green" />
        {d.compensation && can('crm.bookings.compensation') && <Note tone="amber"><Term k="Compensation">Late-delivery compensation</Term> owed to customer: <b><Money v={d.compensation.compensation} kind="out" /></b> — {d.compensation.days_late} days late at <Term k="KIBOR">KIBOR</Term> + 3% ({d.compensation.rate_pct}% p.a.)</Note>}
        {d.registration && <Note>Excise registration: <b>{d.registration.status}</b>{d.registration.reg_no ? ` · ${d.registration.reg_no}` : ''} · {d.registration.province} — track it in Registration & Docs.</Note>}
        {edit && ['Booked', 'Sold'].includes(d.status) && (
          <Section title="Actions">
            <div className="flex flex-wrap gap-2">
              {d.status === 'Booked' && d.balance > 0 && <Button perm="crm.bookings.payment" icon={Wallet} onClick={() => setPay({ method: 'Bank Transfer', amount: '' })}>Record payment</Button>}
              {d.status === 'Booked' && d.payment_mode === 'Installments' && !d.plan && <Button perm="crm.bookings.installment_plan" icon={Landmark} onClick={() => setPlan(true)}>Create installment plan</Button>}
              {d.status === 'Booked' && <Button perm="crm.bookings.complete_sale" variant="primary" icon={FileText} onClick={() => { setFp({ method: d.payment_mode === 'Bank Leasing' ? 'Bank Lease' : 'Bank Transfer', amount: d.payment_mode === 'Installments' ? '' : d.balance }); setSale(true); }}>Complete sale & invoice</Button>}
              {d.status === 'Sold' && <Button perm="crm.bookings.deliver" variant="success" icon={Truck} disabled={!atBranch} loading={busy} onClick={() => run(() => api(`/bookings/${d.id}/deliver`, { method: 'POST' }), 'Vehicle delivered · commission posted').then(() => reload(true))}>Deliver vehicle</Button>}
              {!atBranch && ['Booked', 'Sold'].includes(d.status) && !d.transfers.some((t) => ['Pending Approval', 'In Transit'].includes(t.status)) &&
                <Button perm="crm.bookings.transfer" icon={Repeat} onClick={() => run(() => api('/transfers', { method: 'POST', body: { vehicle_id: d.vehicle_id, to_branch_id: d.branch_id, reason: `Customer delivery for ${d.booking_no}` } }), 'Transfer requested — awaiting admin approval').then(() => reload(true))}>Request transfer to {d.branch_name}</Button>}
              {d.status === 'Booked' && <Button perm="crm.bookings.cancel" variant="ghost" className="text-rose-600" icon={Ban} onClick={() => setCancel(true)}>Cancel & refund</Button>}
            </div>
            {!atBranch && <Note tone="amber">Chassis is at <b>{d.vehicle_branch_name}</b>. Delivery is blocked until the inter-branch transfer to {d.branch_name} is received.</Note>}
          </Section>
        )}
        <Section title="Vehicle & pricing">
          <KV cols={3} items={[['Vehicle', `${d.make} ${d.model} ${d.variant}`], ['VIN / chassis', d.vin], ['Engine no.', d.engine_no], ['Colour', d.color], ['Vehicle status', <StatusBadge status={d.vehicle_status} />], ['Located at', d.vehicle_branch_name],
            ['List price', pkr(d.price)], ['Discount', `${pkr(d.discount)}${d.requested_discount > d.discount ? ` (requested ${pkr(d.requested_discount)} · ${d.discount_status})` : ''}`], ['Trade-in credit', pkr(d.trade_in_credit)],
            ['Consultant', d.consultant_name], ['Financier', d.financier || '—'], ['Booked', dt(d.booked_at)]]} />
        </Section>
        <Section title="Payments & receipts (immutable)" actions={d.invoice && <Button perm="crm.bookings.invoice" size="xs" icon={FileText} onClick={() => window.open(`/invoice/${d.invoice.id}`, '_blank')}>Invoice {d.invoice.invoice_no}</Button>}>
          <DataTable dense columns={[{ key: 'receipt_no', label: 'Receipt' }, { key: 'purpose', label: 'Purpose' }, { key: 'method', label: 'Method' }, { key: 'reference_no', label: 'Ref' },
            { key: 'received_at', label: 'Date', render: (r) => <When d={r.received_at} /> }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind="in" sign /> }]} rows={d.payments} />
        </Section>
        {d.plan && (
          <Section title={`Installment plan · ${d.plan.tenure_months} months @ ${d.plan.markup_rate}%`}>
            <div className="text-[12.5px] text-slate-600 mb-2">Down payment {pkr(d.plan.down_payment)} · financed {pkr(d.plan.financed_amount)} · monthly {pkr(d.plan.monthly_amount)}</div>
            <div className="max-h-56 overflow-y-auto"><DataTable dense columns={[{ key: 'seq_no', label: '#' }, { key: 'due_date', label: 'Due', render: (r) => date(r.due_date) }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => pkr(r.amount) },
              { key: 'paid_amount', label: 'Paid', align: 'right', render: (r) => pkr(r.paid_amount) }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status === 'Pending' && new Date(r.due_date) < new Date() ? 'Rejected' : r.status} /> }]} rows={d.plan.schedule} /></div>
          </Section>
        )}
        {(d.approvals.length > 0 || d.transfers.length > 0) && (
          <div className="grid md:grid-cols-2 gap-4">
            <Section title="Approvals">{d.approvals.length ? d.approvals.map((a) => <div key={a.id} className="flex items-center gap-2 text-[12.5px] py-1"><b>{a.request_no}</b>{a.request_type}<StatusBadge status={a.status} className="ml-auto" /></div>) : <span className="text-[12px] text-slate-400">None</span>}</Section>
            <Section title="Transfers">{d.transfers.length ? d.transfers.map((t) => <div key={t.id} className="flex items-center gap-2 text-[12.5px] py-1"><b>{t.transfer_no}</b>{t.from_name} → {t.to_name}<StatusBadge status={t.status} className="ml-auto" /></div>) : <span className="text-[12px] text-slate-400">None</span>}</Section>
          </div>
        )}
      </>}
      <Modal open={!!pay} onClose={() => setPay(null)} title="Record payment" size="sm" footer={<><Button onClick={() => setPay(null)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!(Number(pay?.amount) > 0)}
        onClick={() => run(() => api(`/bookings/${id}/payments`, { method: 'POST', body: pay }), (r) => `Receipt ${r.receipt_no} issued`).then((r) => { if (r) { setPay(null); reload(true); } })}>Save & send receipt</Button></>}>
        {pay && <div className="space-y-3">
          <Field label={`Amount (balance ${pkr(d?.balance)})`}><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} options={meta.enums.paymentMethods} /></Field>
          <Field label="Reference"><Input value={pay.reference_no || ''} onChange={(e) => setPay({ ...pay, reference_no: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={sale} onClose={() => setSale(false)} title="Complete sale" subtitle="Final payment + status Sold + FBR invoice in ONE transaction — any failure rolls everything back" size="sm"
        footer={<><Button onClick={() => setSale(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/bookings/${id}/complete-sale`, { method: 'POST', body: { final_payment: Number(fp.amount) > 0 ? fp : undefined } }), (r) => `Sold · invoice ${r.invoice.invoice_no}`).then((r) => { if (r) { setSale(false); reload(true); } })}>Commit sale</Button></>}>
        <div className="space-y-3">
          <Note>{d?.payment_mode === 'Installments' ? 'Installment bookings complete once the down payment is received and a plan exists.' : `Outstanding balance: ${pkr(d?.balance)}. The database trigger rejects the sale if anything remains unpaid or a discount is still pending.`}</Note>
          <Field label="Final payment amount"><Input type="number" value={fp.amount ?? ''} onChange={(e) => setFp({ ...fp, amount: e.target.value })} /></Field>
          <Field label="Method"><Select value={fp.method} onChange={(e) => setFp({ ...fp, method: e.target.value })} options={meta.enums.paymentMethods} /></Field>
          <Field label="Reference / bank DO no."><Input value={fp.reference_no || ''} onChange={(e) => setFp({ ...fp, reference_no: e.target.value })} /></Field>
        </div>
      </Modal>
      <Modal open={cancel} onClose={() => setCancel(false)} title="Cancel booking & refund" subtitle="Creates a Booking Refund request — money is only returned after Finance approves" size="sm"
        footer={<><Button onClick={() => setCancel(false)}>Back</Button><Button variant="danger" disabled={!reason} loading={busy} onClick={() => run(() => api(`/bookings/${id}/cancel`, { method: 'POST', body: { reason } }), (a) => `Refund request ${a.request_no} sent for approval`).then((r) => { if (r) { setCancel(false); reload(true); } })}>Request refund</Button></>}>
        <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
      <Modal open={plan} onClose={() => setPlan(false)} title="Create installment plan" size="sm"
        footer={<><Button onClick={() => setPlan(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/bookings/${id}/installment-plan`, { method: 'POST', body: pf }), 'Plan created · schedule generated by trigger').then((r) => { if (r) { setPlan(false); reload(true); } })}>Generate schedule</Button></>}>
        <div className="space-y-3">
          <Note>Down payment = amount paid so far ({pkr(d?.amount_paid)}). Financed: {pkr((d?.net_price || 0) - (d?.amount_paid || 0))}.</Note>
          <Field label="Tenure (months)"><Select value={pf.tenure_months} onChange={(e) => setPf({ ...pf, tenure_months: +e.target.value })} options={[6, 12, 18, 24, 36, 48, 60]} /></Field>
          <Field label="Markup %"><Input type="number" value={pf.markup_rate} onChange={(e) => setPf({ ...pf, markup_rate: +e.target.value })} /></Field>
          <Field label="Financier"><Select value={pf.financier || ''} onChange={(e) => setPf({ ...pf, financier: e.target.value })} placeholder="In-house Installments" options={meta.banks} /></Field>
        </div>
      </Modal>
    </Drawer>
  );
}

function RaceTest({ open, onClose }) {
  const [run, busy] = useAction();
  const [vid, setVid] = useState('');
  const [res, setRes] = useState(null);
  const { data } = useApi(open ? '/vehicles' : null, { status: 'Available', pageSize: 40, condition: 'New' }, { skip: !open });
  return (
    <Modal open={open} onClose={onClose} title="Concurrency test · two customers, one chassis" size="md"
      subtitle="Fires two booking transactions at the same instant for the same VIN. Transaction A holds the row lock for 800 ms."
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" icon={Swords} loading={busy} disabled={!vid} onClick={() => run(() => api('/bookings/race-test', { method: 'POST', body: { vehicle_id: vid } })).then((r) => r && setRes(r))}>Run race</Button></>}>
      <Field label="Available chassis"><Select value={vid} onChange={(e) => { setVid(e.target.value); setRes(null); }} placeholder="Pick a vehicle" options={(data?.rows || []).map((v) => ({ value: v.id, label: `${v.vin} · ${v.make} ${v.model} · ${v.branch_name}` }))} /></Field>
      <Note tone="amber">This creates a real booking (PKR 100,000 advance) for the winning test customer. You can cancel it afterwards through the refund workflow.</Note>
      {res && (
        <div className="mt-4 space-y-2">
          {res.results.map((r) => (
            <div key={r.tag} className={cx('rounded-xl border p-3 flex items-start gap-3', r.ok ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50')}>
              {r.ok ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Ban className="h-5 w-5 text-rose-600" />}
              <div className="text-[13px]"><b>Customer {r.tag}</b> · finished at {r.ms} ms<div className="text-slate-600">{r.ok ? `Booked ${r.booking_no} — lock acquired first, VIN reserved` : r.error}</div></div>
            </div>
          ))}
          <p className="text-[12px] text-slate-500">B waited on <code>SELECT … FOR UPDATE</code> until A committed, re-read the row, saw <b>Reserved</b> and rolled back. The partial unique index <code>uq_active_booking_vehicle</code> is a second safety net.</p>
        </div>
      )}
    </Modal>
  );
}

export function Bookings() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [f, set] = useList();
  const [open, setOpen, close, sp, setSp] = useOpenParam();
  const [book, setBook] = useState(sp.get('new') === '1');
  const [race, setRace] = useState(false);
  const { data, loading } = useApi('/bookings', f, { topics: ['crm', 'approvals'] });
  const counts = Object.fromEntries((data?.counts || []).map((c) => [c.status, c.count]));
  const cols = [
    { key: 'booking_no', label: 'PBO', sortable: true, render: (r) => <div><div className="font-semibold">{r.booking_no}</div><When d={r.booked_at} /></div>, csv: (r) => r.booking_no },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div>{can('crm.bookings.col.cnic') && <div className="text-[11px] text-slate-400">{r.cnic_masked}</div>}</div> },
    { key: 'vehicle', label: 'Vehicle', render: (r) => <div><div>{r.make} {r.model} {r.variant}</div><div className="text-[11px] text-slate-400">{r.vin} · {r.color}</div></div> },
    { key: 'branch_name', label: 'Branch' },
    { key: 'payment_mode', label: 'Mode', render: (r) => <Badge>{r.payment_mode}</Badge> },
    { key: 'net_price', label: <Term k="Net price">Net</Term>, align: 'right', sortable: true, render: (r) => <Money v={r.net_price} kind="total" /> },
    { key: 'balance', label: 'Paid', render: (r) => <div className="w-24"><Progress value={(r.amount_paid / r.net_price) * 100} tone={r.balance <= 0 ? 'green' : 'blue'} /><div className="text-[10.5px] text-slate-400 mt-0.5">{Math.round((r.amount_paid / r.net_price) * 100)}%</div></div> },
    { key: 'promised_delivery', label: 'Promised', sortable: true, render: (r) => <span className={cx(['Booked', 'Sold'].includes(r.status) && new Date(r.promised_delivery) < new Date() && 'text-rose-600 font-semibold')}>{date(r.promised_delivery)}</span> },
    { key: 'status', label: 'Status', render: (r) => <div className="flex gap-1"><StatusBadge status={r.status} />{r.discount_status === 'Pending' && <Badge tone="amber">disc.</Badge>}</div> },
  ];
  return (
    <div>
      <PageHeader title="Bookings (PBO)" subtitle="Provisional booking orders bound to a specific chassis — no booking without a verified payment"
        actions={<><Button perm="crm.bookings.race_test" icon={Swords} onClick={() => setRace(true)}>Concurrency test</Button><Button perm="crm.bookings.walkin" variant="primary" icon={CarFront} onClick={() => setBook(true)}>Walk-in booking</Button></>} />
      <Card pad={false}>
        <Tabs value={f.status || ''} onChange={(v) => set('status', v)} tabs={[{ value: '', label: 'All' }, ...['Booked', 'Sold', 'Delivered', 'Cancelled'].map((s) => ({ value: s, label: s, count: counts[s] || 0 }))]} />
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="PBO no, customer, VIN, model" />
          <Select className="w-36" value={f.payment_mode || ''} onChange={(e) => set('payment_mode', e.target.value)} placeholder="Payment mode" options={meta.enums.paymentModes} />
          {!user.branch_id && <Select className="w-44" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.overdue === '1'} onChange={(e) => set('overdue', e.target.checked ? '1' : '')} />Overdue delivery</label>
          <SortToggle value={f.order || 'desc'} onChange={(v) => set('order', v)} />
          <div className="ml-auto"><ExportButton path="/bookings" query={f} columns={cols} name="bookings" perm="crm.bookings.export" /></div>
        </Toolbar>
        <DataTable columns={cols} rows={data?.rows} loading={loading} onRowClick={(r) => setOpen(r.id)} sort={f.sort} onSort={(s) => set('sort', s)} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      {open && <BookingDrawer id={open} onClose={close} />}
      <BookModal open={book} onClose={() => { setBook(false); sp.delete('new'); setSp(sp, { replace: true }); }} onBooked={(r) => setOpen(r.booking.id)} />
      <RaceTest open={race} onClose={() => setRace(false)} />
    </div>
  );
}

// =========================================================================
// Test drives
// =========================================================================
export function TestDrives() {
  const { can } = useAuth();
  const [upcoming, setUpcoming] = useState('1');
  const [run] = useAction();
  const { data, loading, reload } = useApi('/test-drives', { upcoming }, { topics: ['crm'] });
  return (
    <div>
      <PageHeader title="Test Drives" subtitle="Scheduled and completed test drives — reminders go out automatically on WhatsApp" />
      <Card pad={false}>
        <Tabs value={upcoming} onChange={setUpcoming} tabs={[{ value: '1', label: 'Upcoming' }, { value: '', label: 'All recent' }]} />
        <DataTable loading={loading} rows={data?.rows} columns={[
          { key: 'scheduled_at', label: 'When', render: (r) => <div><div className="font-semibold">{dt(r.scheduled_at)}</div><div className="text-[11px] text-slate-400">{ago(r.scheduled_at)}</div></div> },
          { key: 'customer_name', label: 'Customer', render: (r) => <div><div>{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.inquiry_no}</div></div> },
          { key: 'model', label: 'Model', render: (r) => `${r.make || ''} ${r.model || ''} ${r.variant || ''}` },
          { key: 'branch_name', label: 'Branch' }, { key: 'consultant_name', label: 'Consultant' },
          { key: 'feedback', label: 'Feedback', render: (r) => <span className="text-slate-500 text-[12px]">{r.feedback || '—'}</span> },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => r.status === 'Scheduled' && can('crm.test_drives.update') && <div className="flex gap-1">
            <Button size="xs" onClick={() => run(() => api(`/test-drives/${r.id}`, { method: 'PATCH', body: { status: 'Completed' } }), 'Completed → lead moved to Negotiation').then(() => reload(true))}>Completed</Button>
            <Button size="xs" variant="ghost" onClick={() => run(() => api(`/test-drives/${r.id}`, { method: 'PATCH', body: { status: 'No Show' } })).then(() => reload(true))}>No show</Button></div> },
        ]} />
      </Card>
    </div>
  );
}

// =========================================================================
// Customers
// =========================================================================
function CustomerDrawer({ id, onClose }) {
  const { data: c } = useApi(`/customers/${id}`);
  const [cnic, setCnic] = useState(null);
  const [run] = useAction();
  const nav = useNavigate();
  return (
    <Drawer open onClose={onClose} title={c?.full_name || 'Loading…'} subtitle={c && `${c.city || ''} · customer since ${date(c.created_at)}`}>
      {!c ? <Loading /> : <>
        <Section title="Profile">
          <KV items={[['Mobile', c.phone], ['Email', c.email], ['CNIC', <span className="flex items-center gap-2">{cnic || c.cnic_masked || '—'}{c.canReveal && !cnic && c.cnic_masked && <button className="text-brand-600 text-[11px] font-semibold flex items-center gap-1" onClick={() => run(() => api(`/customers/${id}/reveal`, { method: 'POST' })).then((r) => r && setCnic(r.cnic))}><Eye className="h-3 w-3" />Reveal (logged)</button>}</span>], ['City', c.city]]} />
        </Section>
        <Section title={`Bookings (${c.bookings.length})`}>
          {c.bookings.length ? <DataTable dense rows={c.bookings} onRowClick={(r) => nav(`/crm/bookings?open=${r.id}`)} columns={[{ key: 'booking_no', label: 'PBO' }, { key: 'v', label: 'Vehicle', render: (r) => `${r.make} ${r.model}` }, { key: 'net_price', label: 'Net', align: 'right', render: (r) => pkr(r.net_price) }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} /> : <span className="text-[12px] text-slate-400">None</span>}
        </Section>
        <Section title={`Inquiries (${c.inquiries.length})`}>
          <DataTable dense rows={c.inquiries} onRowClick={(r) => nav(`/crm/inquiries?open=${r.id}`)} columns={[{ key: 'inquiry_no', label: 'No' }, { key: 'inquiry_type', label: 'Type' }, { key: 'm', label: 'Model', render: (r) => r.make ? `${r.make} ${r.model}` : '—' }, { key: 'branch_name', label: 'Branch' }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} />
        </Section>
        <Section title={`Service history (${c.jobs.length})`}>
          {c.jobs.length ? <DataTable dense rows={c.jobs} columns={[{ key: 'job_no', label: 'Job' }, { key: 'service_type', label: 'Service' }, { key: 'reg_no', label: 'Reg' }, { key: 'total', label: 'Bill', align: 'right', render: (r) => pkr(r.total) }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} /> : <span className="text-[12px] text-slate-400">None</span>}
        </Section>
        <Section title="Payments">
          {c.payments.length ? <DataTable dense rows={c.payments} columns={[{ key: 'receipt_no', label: 'Receipt' }, { key: 'purpose', label: 'Purpose' }, { key: 'received_at', label: 'Date', render: (r) => date(r.received_at) }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => pkr(r.amount) }]} /> : <span className="text-[12px] text-slate-400">None</span>}
        </Section>
      </>}
    </Drawer>
  );
}

export function Customers() {
  const { can } = useAuth();
  const [f, set] = useList();
  const [open, setOpen] = useState(null);
  const { data, loading } = useApi('/customers', f, { topics: ['crm'] });
  return (
    <div>
      <PageHeader title="Customers" subtitle="CNICs are AES-256 encrypted; search by exact CNIC works through a SHA-256 hash"
        actions={<Button perm="crm.customers.export_vcf" icon={Download} onClick={() => download('/customers-export.vcf')}>Export buyers to Google Contacts (.vcf)</Button>} />
      <Card pad={false}>
        <Toolbar><SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Name, phone, email or full CNIC" /></Toolbar>
        <DataTable loading={loading} rows={data?.rows} onRowClick={can('crm.customers.detail') ? (r) => setOpen(r.id) : undefined} columns={[
          { key: 'full_name', label: 'Customer', render: (r) => <div><div className="font-semibold">{r.full_name}</div><div className="text-[11px] text-slate-400">{r.email || '—'}</div></div> },
          { key: 'phone', label: 'Mobile' }, { key: 'cnic_masked', label: 'CNIC' }, { key: 'city', label: 'City' },
          { key: 'inquiries', label: 'Inquiries', align: 'right' }, { key: 'bookings', label: 'Bookings', align: 'right' },
          { key: 'total_paid', label: 'Total paid', perm: 'crm.customers.col.paid', align: 'right', render: (r) => <Money v={r.total_paid} kind="in" /> },
          { key: 'last_activity', label: 'Last activity', render: (r) => <When d={r.last_activity} /> },
        ]} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      {open && <CustomerDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
