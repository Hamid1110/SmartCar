import { useEffect, useState } from 'react';
import { Check, FileBadge, Calculator, Scale, ShieldAlert, Save, MessageCircle } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta, useBrand } from '../lib/auth.jsx';
import { pkr, num, dt, waLink } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Drawer, Field, Input, Textarea, KV, Section, Loading, Stat, Note,
  useAction, cx, Tabs, Toggle, Money, When, Term, SortToggle, ExportButton, Empty } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const STEPS = ['Docs Pending', 'Submitted to Excise', 'Biometric Done', 'Number Issued', 'Plates Received', 'Handed Over'];
const STEP_HINT = {
  'Docs Pending': 'Collect CNIC copy, sales certificate, invoice, gate pass, tax challans',
  'Submitted to Excise': 'File submitted at Excise counter; taxes deposited',
  'Biometric Done': 'Owner biometric verification done (NADRA)',
  'Number Issued': 'Registration number allotted by Excise',
  'Plates Received': 'Computerised number plates received',
  'Handed Over': 'Registration book / smart card & plates delivered to customer',
};

function RegDrawer({ row, onClose, onSaved }) {
  const { can } = useAuth();
  const brand = useBrand();
  const [run, busy] = useAction();
  const [f, setF] = useState(row);
  useEffect(() => { setF(row); }, [row]);
  const idx = STEPS.indexOf(f.status);
  const save = (extra = {}) => run(() => api(`/registrations/${row.id}`, { method: 'PATCH', body: { ...pick(f), ...extra } }), 'Saved').then((r) => { if (r) { setF({ ...f, ...r }); onSaved(); } });
  const pick = (x) => ({ reg_no: x.reg_no, taxes_paid: x.taxes_paid, insurance_company: x.insurance_company, insurance_policy: x.insurance_policy, insurance_expiry: x.insurance_expiry?.slice?.(0, 10) || x.insurance_expiry,
    tracker_company: x.tracker_company, tracker_installed: x.tracker_installed, file_delivered: x.file_delivered, remarks: x.remarks });
  const edit = can('registration.update');
  const total = Number(f.withholding_tax) + Number(f.registration_fee) + Number(f.token_tax);
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={`${row.booking_no} · ${row.customer_name}`}
      subtitle={<div className="flex gap-2 mt-1 items-center"><StatusBadge status={f.status === 'Handed Over' ? 'Completed' : 'In Progress'} /><Badge>{row.province}</Badge><span>{row.make} {row.model} {row.variant} · {row.engine_cc}cc</span></div>}>
      <Section title="Excise registration progress">
        <ol className="space-y-0">
          {STEPS.map((s, i) => {
            const done = i <= idx;
            return (
              <li key={s} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={cx('h-7 w-7 rounded-full flex items-center justify-center text-[12px] font-bold border-2', done ? 'bg-emerald-500 border-emerald-500 text-white' : i === idx + 1 ? 'border-brand-600 text-brand-700 bg-white' : 'border-slate-200 text-slate-400 bg-white')}>{done ? <Check className="h-4 w-4" /> : i + 1}</span>
                  {i < STEPS.length - 1 && <span className={cx('w-0.5 flex-1 min-h-[22px]', i < idx ? 'bg-emerald-400' : 'bg-slate-200')} />}
                </div>
                <div className="pb-3 flex-1">
                  <div className="flex items-center gap-2"><b className={cx('text-[13px]', done ? 'text-slate-900' : 'text-slate-500')}>{s}</b>{f.step_dates?.[s] && <When d={f.step_dates[s]} />}</div>
                  <div className="text-[11.5px] text-slate-500">{STEP_HINT[s]}</div>
                  {edit && i === idx + 1 && (
                    <div className="mt-2 flex flex-wrap gap-2 items-end">
                      {s === 'Number Issued' && <Input className="w-40" placeholder="e.g. LEB-24-1234" value={f.reg_no || ''} onChange={(e) => setF({ ...f, reg_no: e.target.value })} />}
                      <Button size="sm" variant="primary" loading={busy} onClick={() => save({ status: s })}>Mark “{s}”</Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {f.reg_no && <a target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[12.5px] text-emerald-700 font-semibold mt-1" href={waLink(row.phone || '', `Mubarak ${row.customer_name}! Your vehicle is registered with Excise. Registration no. ${f.reg_no}. ${brand.message_signature || ''}`)}><MessageCircle className="h-4 w-4" />Send registration number on WhatsApp</a>}
      </Section>
      <Section title="Taxes & fees (customer pays at registration)">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label={<Term k="231B">Advance tax 231B</Term>} value={<Money v={f.withholding_tax} kind="due" />} sub={<Term k="Filer">{f.tax_status}</Term>} />
          <Stat label="Registration fee" value={<Money v={f.registration_fee} kind="due" />} />
          <Stat label={<Term k="Token tax">Token tax</Term>} value={<Money v={f.token_tax} kind="due" />} sub="annual" />
          <Stat label="Total" value={<Money v={total} kind={f.taxes_paid ? 'in' : 'overdue'} />} sub={f.taxes_paid ? 'Paid ✓' : 'Not yet paid'} />
        </div>
        <label className="flex items-center gap-3 mt-3 text-[13px]"><Toggle checked={!!f.taxes_paid} disabled={!edit} onChange={(v) => setF({ ...f, taxes_paid: v })} />Taxes & fees deposited (challan received)</label>
      </Section>
      <Section title="Insurance, tracker & file" actions={edit && <Button size="sm" variant="primary" icon={Save} loading={busy} onClick={() => save()}>Save</Button>}>
        <div className="grid md:grid-cols-3 gap-3">
          <Field label="Insurance company"><Select value={f.insurance_company || ''} disabled={!edit} onChange={(e) => setF({ ...f, insurance_company: e.target.value })} placeholder="None" options={['Adamjee Insurance', 'EFU General', 'TPL Insurance', 'Jubilee General', 'IGI General', 'Askari General']} /></Field>
          <Field label="Policy no."><Input value={f.insurance_policy || ''} disabled={!edit} onChange={(e) => setF({ ...f, insurance_policy: e.target.value })} /></Field>
          <Field label="Policy expiry"><Input type="date" value={(f.insurance_expiry || '').slice(0, 10)} disabled={!edit} onChange={(e) => setF({ ...f, insurance_expiry: e.target.value })} /></Field>
          <Field label={<Term k="Tracker">Tracker company</Term>} hint={row.payment_mode !== 'Full Cash' ? 'Mandatory for bank-leased cars' : ''}><Select value={f.tracker_company || ''} disabled={!edit} onChange={(e) => setF({ ...f, tracker_company: e.target.value })} placeholder="None" options={['TPL Trakker', 'Trakking Pakistan', 'Ezi Tracker', 'Mutual Tracker']} /></Field>
          <label className="flex items-center gap-3 text-[13px] mt-6"><Toggle checked={!!f.tracker_installed} disabled={!edit} onChange={(v) => setF({ ...f, tracker_installed: v })} />Tracker installed</label>
          <label className="flex items-center gap-3 text-[13px] mt-6"><Toggle checked={!!f.file_delivered} disabled={!edit} onChange={(v) => setF({ ...f, file_delivered: v })} />Original file delivered</label>
          <Field label="Remarks" className="md:col-span-3"><Textarea value={f.remarks || ''} disabled={!edit} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        </div>
        <KV cols={3} items={[['Excise office', f.excise_office], ['VIN', <span className="font-mono">{row.vin}</span>], ['Engine no.', row.engine_no]]} />
      </Section>
    </Drawer>
  );
}

function Files() {
  const meta = useMeta();
  const { user } = useAuth();
  const [f, set] = useList({ pending: '1', order: 'asc' });
  const [open, setOpen] = useState(null);
  const { data, loading, reload } = useApi('/registrations', f, { topics: ['registration', 'crm'] });
  const counts = Object.fromEntries((data?.counts || []).map((c) => [c.status, c.count]));
  const cols = [
    { key: 'booking_no', label: 'Booking', render: (r) => <div><div className="font-semibold">{r.booking_no}</div><div className="text-[11px] text-slate-400">{r.branch_name}</div></div> },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div>{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.cnic_masked} · <Term k="Filer">{r.tax_status}</Term></div></div>, csv: (r) => r.customer_name },
    { key: 'vehicle', label: 'Vehicle', render: (r) => <div><div>{r.make} {r.model}</div><div className="text-[11px] font-mono text-slate-400">{r.vin}</div></div>, csv: (r) => `${r.make} ${r.model} ${r.vin}` },
    { key: 'province', label: 'Province', render: (r) => <Badge>{r.province}</Badge> },
    { key: 'reg_no', label: 'Reg. no.', render: (r) => r.reg_no ? <span className="font-mono font-bold">{r.reg_no}</span> : <span className="text-slate-300">pending</span> },
    { key: 'withholding_tax', label: '231B tax', align: 'right', render: (r) => <Money v={r.withholding_tax} kind={r.taxes_paid ? 'in' : 'due'} /> },
    { key: 'docs', label: 'Docs', render: (r) => <div className="flex gap-1">{r.insurance_company ? <Badge tone="green">Ins</Badge> : <Badge tone="rose">Ins</Badge>}{r.tracker_company && <Badge tone={r.tracker_installed ? 'green' : 'amber'}>Trk</Badge>}{r.file_delivered && <Badge tone="green">File</Badge>}</div>, csv: false },
    { key: 'updated_at', label: 'Last update', render: (r) => <When d={r.updated_at} /> },
    { key: 'status', label: 'Stage', render: (r) => <div className="flex gap-1 items-center"><span className={cx('text-[11.5px] font-bold px-1.5 py-0.5 rounded-md', r.status === 'Handed Over' ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700')}>{STEPS.indexOf(r.status) + 1}/6 {r.status}</span>{r.is_stuck && <Badge tone="rose">Stuck 7d+</Badge>}</div>, csv: (r) => r.status },
  ];
  return (
    <>
      <div className="grid grid-cols-3 md:grid-cols-6 gap-2 p-3 border-b border-slate-100">
        {STEPS.map((s, i) => (
          <button key={s} onClick={() => set('status', f.status === s ? '' : s)} className={cx('rounded-lg border p-2.5 text-left', f.status === s ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white')}>
            <div className="text-[10.5px] font-bold uppercase text-slate-400">Step {i + 1}</div>
            <div className="text-[12px] font-semibold text-slate-700 truncate">{s}</div>
            <div className="text-[18px] font-extrabold">{num(counts[s] || 0)}</div>
          </button>
        ))}
      </div>
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Booking, customer, VIN, reg no." />
        <Select className="w-36" value={f.province || ''} onChange={(e) => set('province', e.target.value)} placeholder="Province" options={['Punjab', 'Sindh', 'ICT', 'KPK', 'Balochistan']} />
        <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.pending === '1'} onChange={(e) => set('pending', e.target.checked ? '1' : '')} />Open files only</label>
        <SortToggle value={f.order} onChange={(v) => set('order', v)} labels={['Recently updated', 'Waiting longest']} />
        <div className="ml-auto"><ExportButton path="/registrations" query={f} columns={cols} name="registrations" perm="registration.export" /></div>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} columns={cols} onRowClick={setOpen} rowClass={(r) => (r.is_stuck ? 'bg-rose-50/40' : '')} />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      {open && <RegDrawer row={open} onClose={() => setOpen(null)} onSaved={() => reload(true)} />}
    </>
  );
}

function TaxTab() {
  const meta = useMeta();
  const { can } = useAuth();
  const [run] = useAction();
  const { data, reload } = useApi('/tax/slabs');
  const [c, setC] = useState({ model_id: '', cc: 1300, price: 4729000, tax_status: 'Filer' });
  const [res, setRes] = useState(null);
  const [edit, setEdit] = useState({});
  useEffect(() => { api('/tax/calc', { query: c }).then(setRes).catch(() => {}); }, [c]);
  return (
    <div className="p-4 grid xl:grid-cols-[380px_1fr] gap-4">
      <Card title="Tax calculator" subtitle="What the customer pays Excise at registration">
        <div className="space-y-3">
          <Field label="Model"><Select value={c.model_id} onChange={(e) => { const m = meta.models.find((x) => String(x.id) === e.target.value); setC({ ...c, model_id: e.target.value, cc: m?.engine_cc || c.cc, price: m?.base_price || c.price }); }} placeholder="Pick a model" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Engine (cc)"><Input type="number" value={c.cc} onChange={(e) => setC({ ...c, cc: e.target.value })} /></Field>
            <Field label="Price (PKR)"><Input type="number" value={c.price} onChange={(e) => setC({ ...c, price: e.target.value })} /></Field>
          </div>
          <Field label={<Term k="Filer">Buyer tax status</Term>}><Select value={c.tax_status} onChange={(e) => setC({ ...c, tax_status: e.target.value })} options={['Filer', 'Non-Filer']} /></Field>
          {res && (
            <div className="rounded-xl bg-tint-blue p-4 space-y-1.5 text-[13px]">
              <div className="flex justify-between"><Term k="231B">Advance tax 231B</Term><Money v={res.wht} kind="due" /></div>
              <div className="flex justify-between"><span>Registration fee</span><Money v={res.reg} kind="due" /></div>
              <div className="flex justify-between"><Term k="Token tax">Token tax (annual)</Term><Money v={res.token} kind="due" /></div>
              <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold"><span>Total at registration</span><Money v={res.wht + res.reg + res.token} kind="total" bold /></div>
              {c.tax_status === 'Non-Filer' && <div className="text-[11.5px] text-rose-600">Non-filer pays <b>{pkr(res.slab.wht_nonfiler - res.slab.wht_filer)}</b> extra — becoming a filer saves this.</div>}
            </div>
          )}
        </div>
      </Card>
      <Card title="Tax slabs by engine size" subtitle="Indicative values — update when the Finance Act changes" pad={false}>
        <DataTable dense rows={data?.rows} columns={[
          { key: 'cc', label: 'Engine', render: (r) => `${r.min_cc}–${r.max_cc === 9999 ? '∞' : r.max_cc} cc` },
          ...['wht_filer', 'wht_nonfiler', 'token_tax', 'reg_fee_pct'].map((k) => ({ key: k, label: { wht_filer: '231B filer', wht_nonfiler: '231B non-filer', token_tax: 'Token tax', reg_fee_pct: 'Reg. fee %' }[k], align: 'right',
            render: (r) => can('registration.tax_edit') ? <Input className="w-28 h-7 text-right" value={edit[r.id]?.[k] ?? r[k]} onChange={(e) => setEdit({ ...edit, [r.id]: { ...r, ...edit[r.id], [k]: e.target.value } })} /> : k === 'reg_fee_pct' ? `${r[k]}%` : <Money v={r[k]} kind={k === 'wht_nonfiler' ? 'out' : 'neutral'} /> })),
          { key: 's', label: '', render: (r) => edit[r.id] && <Button size="xs" variant="primary" onClick={() => run(() => api(`/tax/slabs/${r.id}`, { method: 'PUT', body: edit[r.id] }), 'Slab updated').then(() => { setEdit({ ...edit, [r.id]: undefined }); reload(true); })}>Save</Button> },
        ]} />
      </Card>
    </div>
  );
}

function CompensationTab() {
  const { data } = useApi('/compliance/compensation', null, { topics: ['crm'] });
  if (!data) return <Loading />;
  return (
    <div>
      <div className="p-4"><Note tone="amber"><Term k="Compensation">Late-delivery compensation</Term> = amount paid × (<Term k="KIBOR">KIBOR</Term> {data.settings.kibor_rate}% + {data.settings.late_delivery_spread}%) ÷ 365 × days late. Rates are set in Company Branding.
        Total owed now: <b><Money v={data.total} kind="out" /></b> on {data.rows.length} booking(s).</Note></div>
      {!data.rows.length ? <Empty text="No overdue deliveries — nothing owed" /> : (
        <DataTable rows={data.rows} columns={[
          { key: 'booking_no', label: 'Booking', render: (r) => <b>{r.booking_no}</b> }, { key: 'customer_name', label: 'Customer', render: (r) => <div><div>{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
          { key: 'v', label: 'Vehicle', render: (r) => `${r.make} ${r.model}` }, { key: 'branch_name', label: 'Branch' }, { key: 'promised_delivery', label: 'Promised', render: (r) => <When d={r.promised_delivery} /> },
          { key: 'days_late', label: 'Days late', align: 'right', render: (r) => <b className={r.days_late > 30 ? 'text-rose-600' : 'text-amber-600'}>{r.days_late}</b> },
          { key: 'amount_paid', label: 'Paid by customer', align: 'right', render: (r) => <Money v={r.amount_paid} kind="in" /> },
          { key: 'compensation', label: 'Compensation owed', align: 'right', render: (r) => <Money v={r.compensation} kind="out" bold /> },
        ]} />
      )}
    </div>
  );
}

function HoardingTab() {
  const { data } = useApi('/compliance/hoarding', null, { topics: ['crm'] });
  if (!data) return <Loading />;
  return (
    <div>
      <div className="p-4"><Note tone="amber"><Term k="Own money">“Own money”</Term> watch: each row is <b>one mobile number</b> behind several CNICs that currently hold bookings — a typical sign of investors booking cars on borrowed CNICs to resell at a premium. Verify before delivery.</Note></div>
      {!data.rows.length ? <Empty text="No suspicious patterns found" icon={ShieldAlert} /> : (
        <DataTable rows={data.rows} columns={[
          { key: 'phone', label: 'Shared phone', render: (r) => <b className="font-mono text-rose-600">{r.phone}</b> }, { key: 'customers', label: 'CNICs', align: 'right', render: (r) => <Badge tone="rose">{r.customers}</Badge> },
          { key: 'names', label: 'Names on bookings' }, { key: 'bookings', label: 'Bookings', render: (r) => <span className="text-[12px] font-mono">{r.bookings}</span> },
          { key: 'branches', label: 'Branches' }, { key: 'advance_held', label: 'Advance held', align: 'right', render: (r) => <Money v={r.advance_held} kind="due" /> },
          { key: 'first_booking', label: 'First booking', render: (r) => <When d={r.first_booking} /> },
        ]} />
      )}
    </div>
  );
}

export default function Registration() {
  const [tab, setTab] = useState('files');
  return (
    <div>
      <PageHeader title="Registration & Documents" subtitle="Excise registration after sale, taxes (231B, token), insurance & tracker — plus Pakistan compliance checks" />
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'files', label: 'Registration files' }, { value: 'tax', label: 'Tax calculator & slabs', perm: 'registration.tax_calc' },
          { value: 'comp', label: 'Late-delivery compensation', perm: 'registration.compensation' }, { value: 'hoard', label: 'Own-money / hoarding watch', perm: 'registration.hoarding' }]} />
        {tab === 'files' && <Files />}
        {tab === 'tax' && <TaxTab />}
        {tab === 'comp' && <CompensationTab />}
        {tab === 'hoard' && <HoardingTab />}
      </Card>
    </div>
  );
}
