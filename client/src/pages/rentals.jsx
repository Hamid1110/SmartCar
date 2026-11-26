import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Undo2, MapPinned, Radio, AlertTriangle, CalendarClock, Wallet, Cpu } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, dt } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Field, Input, Textarea, Stat, Note,
  useAction, Tabs, Money, When, Term, ExportButton, Toggle, cx } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const plusDays = (n) => { const d = new Date(Date.now() + n * 864e5); d.setMinutes(0, 0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

function RentOutModal({ open, onClose, onDone }) {
  const meta = useMeta();
  const { user } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState(null);
  const [cust, setCust] = useState({ full_name: '', phone: '', cnic: '' });
  useEffect(() => {
    if (open) { setF({ branch_id: user.branch_id || 1, purpose: 'Self-drive', due_back: plusDays(3), daily_rate: 7000, security_deposit: 50000, fuel_out: 'Full' }); setCust({ full_name: '', phone: '', cnic: '' }); }
  }, [open, user.branch_id]);
  const { data: cars } = useApi(open && f ? '/rentals/vehicles' : null, { branch_id: f?.branch_id }, { skip: !open || !f, topics: ['stock', 'rentals'] });
  const { data: trk } = useApi(open && f ? '/trackers/available' : null, { branch_id: f?.branch_id }, { skip: !open || !f, topics: ['trackers'] });
  if (!open || !f) return null;
  const car = cars?.rows.find((c) => String(c.id) === String(f.vehicle_id));
  const days = Math.max(1, Math.ceil((new Date(f.due_back) - Date.now()) / 864e5));
  const s = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = () => run(() => api('/rentals', { method: 'POST', body: { ...f, due_back: new Date(f.due_back).toISOString(), km_out: f.km_out ?? car?.mileage_km, customer: cust } }),
    (r) => `${r.rental.rental_no} · car handed over with tracker ${r.tracker.device_code} — now visible on the live map`).then((r) => { if (r) { onDone?.(r); onClose(); } });
  return (
    <Modal open onClose={onClose} size="lg" title="Rent out a car" subtitle="Car, customer and tracker are locked and saved together — the car shows on the Live Fleet Map as soon as you confirm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={KeyRound} loading={busy} disabled={!f.vehicle_id || !f.tracker_device_id} onClick={submit}>Hand over car</Button></>}>
      <div className="grid md:grid-cols-2 gap-x-4 gap-y-3">
        <div className="md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Car</div>
        <Field label="Branch"><Select value={f.branch_id} disabled={!!user.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value, vehicle_id: '', tracker_device_id: '' })} options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
        <Field label="Car (available stock)" required hint={cars ? `${cars.rows.length} car(s) free at this branch — used cars listed first` : ''}>
          <Select value={f.vehicle_id || ''} onChange={(e) => { const c = cars.rows.find((x) => String(x.id) === e.target.value); setF({ ...f, vehicle_id: e.target.value, km_out: c?.mileage_km, daily_rate: c ? Math.max(4000, Math.round(c.base_price * 0.0011 / 500) * 500) : f.daily_rate }); }}
            placeholder="Select a car" options={(cars?.rows || []).map((c) => ({ value: c.id, label: `${c.make} ${c.model} ${c.variant} · ${c.color} · ${c.condition} · ${c.vin}` }))} />
        </Field>
        <div className="md:col-span-2 rounded-xl border-2 border-brand-200 bg-brand-50/50 p-3">
          <div className="flex items-center gap-2 text-[13px] font-bold text-brand-700"><Radio className="h-4 w-4" />Which <Term k="Tracker">tracker</Term> is fitted to this car? <span className="text-rose-500">*</span></div>
          {!trk ? <div className="text-[12px] text-slate-400 mt-2">Loading trackers…</div> : !trk.rows.length ? (
            <Note tone="amber">No tracker is available. Add one in <b>Settings → Tracker devices</b> or receive a returned car first.</Note>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2 max-h-48 overflow-y-auto">
              {trk.rows.map((t) => (
                <button key={t.id} type="button" onClick={() => s('tracker_device_id', t.id)}
                  className={cx('text-left rounded-lg border p-2.5 bg-white', String(f.tracker_device_id) === String(t.id) ? 'border-brand-600 ring-2 ring-brand-500/30' : 'border-slate-200 hover:border-slate-300')}>
                  <div className="flex items-center gap-1.5"><Cpu className="h-3.5 w-3.5 text-slate-400" /><b className="font-mono text-[12.5px]">{t.device_code}</b>
                    {String(t.branch_id) === String(f.branch_id) ? <Badge tone="green" className="ml-auto">this branch</Badge> : <Badge className="ml-auto">{t.branch_name || 'HQ'}</Badge>}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{t.provider} · {t.sim_network || 'SIM'}</div>
                  <div className="text-[10.5px] text-slate-400 font-mono">IMEI {t.imei}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-1">Customer & driver</div>
        <Field label="Customer name" required><Input value={cust.full_name} onChange={(e) => setCust({ ...cust, full_name: e.target.value })} /></Field>
        <Field label="Mobile" required><Input value={cust.phone} onChange={(e) => setCust({ ...cust, phone: e.target.value })} placeholder="0300-1234567" /></Field>
        <Field label="CNIC" hint="Existing customers are matched by CNIC; blacklisted customers are refused"><Input value={cust.cnic} onChange={(e) => setCust({ ...cust, cnic: e.target.value })} placeholder="35202-1234567-1" /></Field>
        <Field label="Driving licence no."><Input value={f.driver_licence || ''} onChange={(e) => s('driver_licence', e.target.value)} /></Field>
        <Field label="Purpose"><Select value={f.purpose} onChange={(e) => s('purpose', e.target.value)} options={['Self-drive', 'With driver', 'Corporate', 'Wedding / event', 'Replacement car']} /></Field>
        <Field label="Driver name" hint="Leave blank if the customer drives"><Input value={f.driver_name || ''} onChange={(e) => s('driver_name', e.target.value)} /></Field>
        <div className="md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-1">Terms</div>
        <Field label="Return by" required><Input type="datetime-local" value={f.due_back} onChange={(e) => s('due_back', e.target.value)} /></Field>
        <Field label="Daily rent (PKR)" required><Input type="number" value={f.daily_rate} onChange={(e) => s('daily_rate', e.target.value)} /></Field>
        <Field label="Security deposit (PKR)"><Input type="number" value={f.security_deposit} onChange={(e) => s('security_deposit', e.target.value)} /></Field>
        <Field label="Odometer out (km)"><Input type="number" value={f.km_out ?? ''} onChange={(e) => s('km_out', e.target.value)} /></Field>
        <Field label="Fuel at handover"><Select value={f.fuel_out} onChange={(e) => s('fuel_out', e.target.value)} options={['Full', '3/4', 'Half', '1/4']} /></Field>
        <Field label="Notes"><Input value={f.notes || ''} onChange={(e) => s('notes', e.target.value)} placeholder="Scratches, accessories…" /></Field>
      </div>
      {car && <div className="mt-4 rounded-xl bg-tint-blue p-3 grid grid-cols-3 gap-3 text-[12.5px]">
        <div><div className="text-slate-500 font-semibold">Rental period</div><div className="font-bold text-[15px]">{days} day(s)</div></div>
        <div><div className="text-slate-500 font-semibold">Expected rent</div><Money v={days * Number(f.daily_rate || 0)} kind="total" bold /></div>
        <div><div className="text-slate-500 font-semibold">Deposit held</div><Money v={f.security_deposit} kind="due" /></div>
      </div>}
    </Modal>
  );
}

function ReturnModal({ rental, onClose, onDone }) {
  const [run, busy] = useAction();
  const [f, setF] = useState({ km_in: '', damage_charge: 0, tracker_faulty: false });
  if (!rental) return null;
  const days = Math.max(1, Math.ceil((Date.now() - new Date(rental.start_at)) / 864e5));
  const lateDays = Math.max(0, Math.ceil((Date.now() - new Date(rental.due_back)) / 864e5));
  const late = f.late_fee !== undefined && f.late_fee !== '' ? Number(f.late_fee) : Math.round(lateDays * rental.daily_rate * 0.5);
  const total = days * rental.daily_rate + late + Number(f.damage_charge || 0);
  return (
    <Modal open onClose={onClose} title={`Receive car · ${rental.rental_no}`} subtitle={`${rental.make} ${rental.model} · ${rental.customer_name} · tracker ${rental.device_code}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Undo2} loading={busy} onClick={() => run(() => api(`/rentals/${rental.id}/return`, { method: 'POST', body: f }), (r) => `Returned · ${pkr(r.total_charge)} posted to ledger · tracker ${rental.device_code} freed`).then((r) => { if (r) { onDone(); onClose(); } })}>Confirm return</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Odometer in (out was ${num(rental.km_out)} km)`}><Input type="number" value={f.km_in} onChange={(e) => setF({ ...f, km_in: e.target.value })} /></Field>
        <Field label="Damage charge (PKR)"><Input type="number" value={f.damage_charge} onChange={(e) => setF({ ...f, damage_charge: e.target.value })} /></Field>
        <Field label="Late fee (PKR)" hint={lateDays ? `${lateDays} day(s) late · default 50% of daily rent per day` : 'Returned on time'}><Input type="number" placeholder={String(late)} value={f.late_fee ?? ''} onChange={(e) => setF({ ...f, late_fee: e.target.value })} /></Field>
        <label className="flex items-center gap-3 text-[13px] mt-6"><Toggle checked={f.tracker_faulty} onChange={(v) => setF({ ...f, tracker_faulty: v })} />Tracker is faulty (send to repair)</label>
        <Field label="Notes" className="col-span-2"><Textarea value={f.notes || ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mt-4 rounded-xl bg-tint-green p-3 space-y-1 text-[13px]">
        <div className="flex justify-between"><span>{days} day(s) × {pkr(rental.daily_rate)}</span><Money v={days * rental.daily_rate} /></div>
        {late > 0 && <div className="flex justify-between"><span>Late fee</span><Money v={late} kind="out" /></div>}
        {Number(f.damage_charge) > 0 && <div className="flex justify-between"><span>Damage</span><Money v={f.damage_charge} kind="out" /></div>}
        <div className="flex justify-between border-t border-slate-300 pt-1 font-bold"><span>Total rent to collect</span><Money v={total} kind="in" bold /></div>
        <div className="text-[11.5px] text-slate-500">Security deposit held: {pkr(rental.security_deposit)} — refund or adjust against the total.</div>
      </div>
    </Modal>
  );
}

export default function Rentals() {
  const meta = useMeta();
  const nav = useNavigate();
  const { user } = useAuth();
  const [f, set] = useList({ status: 'Active', order: 'due' });
  const [rent, setRent] = useState(false);
  const [ret, setRet] = useState(null);
  const { data, loading, reload } = useApi('/rentals', f, { topics: ['rentals'] });
  const st = data?.stats || {};
  const cols = [
    { key: 'rental_no', label: 'Rental', render: (r) => <div><div className="font-semibold font-mono text-[12.5px]">{r.rental_no}</div><When d={r.start_at} /></div> },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone} · {r.purpose}</div></div> },
    { key: 'car', label: 'Car', render: (r) => <div><div>{r.make} {r.model}</div><div className="text-[11px] text-slate-400 font-mono">{r.vin}</div></div>, csv: (r) => `${r.make} ${r.model} ${r.vin}` },
    { key: 'device_code', label: <Term k="Tracker">Tracker</Term>, render: (r) => <div><div className="font-mono font-semibold flex items-center gap-1"><Cpu className="h-3.5 w-3.5 text-slate-400" />{r.device_code}</div><div className="text-[11px] text-slate-400">{r.provider}</div></div>, csv: (r) => `${r.device_code} ${r.imei}` },
    { key: 'branch_name', label: 'Branch' },
    { key: 'due_back', label: 'Due back', render: (r) => r.status === 'Active' ? <div><When d={r.due_back} />{r.is_overdue && <Badge tone="rose" className="ml-1">Overdue</Badge>}</div> : <span className="text-[12px] text-slate-500">returned {dt(r.returned_at)}</span>, csv: (r) => r.due_back },
    { key: 'daily_rate', label: 'Per day', align: 'right', render: (r) => <Money v={r.daily_rate} /> },
    { key: 'charge', label: 'Rent', align: 'right', render: (r) => r.status === 'Returned' ? <Money v={r.total_charge} kind="in" bold /> : <span title="Running total so far"><Money v={r.days_so_far * r.daily_rate} kind="due" /><div className="text-[10.5px] text-slate-400">{r.days_so_far} day(s) so far</div></span>, csv: (r) => r.total_charge ?? r.days_so_far * r.daily_rate },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.is_overdue ? 'Overdue' : r.status} /> },
    { key: 'a', label: '', csv: false, render: (r) => r.status === 'Active' && <div className="flex gap-1 justify-end">
      <Button size="xs" icon={MapPinned} perm="tracking.view" onClick={() => nav(`/fleet?unit=${r.unit_id}`)}>Locate</Button>
      <Button size="xs" variant="primary" icon={Undo2} perm="rentals.return" onClick={() => setRet(r)}>Receive</Button></div> },
  ];
  return (
    <div>
      <PageHeader title="Car Rentals" subtitle="Rent out cars with a GPS tracker fitted — every rented car is live on the map until it comes back"
        actions={<Button perm="rentals.create" variant="primary" icon={KeyRound} onClick={() => setRent(true)}>Rent out a car</Button>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="Cars on rent now" value={num(st.active)} icon={KeyRound} tone="blue" onClick={() => set('status', 'Active')} />
        <Stat label="Overdue (not returned)" value={num(st.overdue)} icon={AlertTriangle} tone={st.overdue ? 'rose' : 'green'} valueClass={st.overdue ? 'text-rose-600' : undefined} onClick={() => set('status', 'Overdue')} />
        <Stat label="Due back today" value={num(st.due_today)} icon={CalendarClock} tone="amber" />
        <Stat label="Rental income this month" value={<Money v={st.income_month} kind="in" compact />} icon={Wallet} tone="green" />
      </div>
      <Card pad={false}>
        <Tabs value={f.status} onChange={(v) => set('status', v)} tabs={[{ value: 'Active', label: 'On rent' }, { value: 'Overdue', label: 'Overdue' }, { value: 'Returned', label: 'Returned' }, { value: '', label: 'All' }]} />
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Rental no, customer, phone, VIN, tracker" />
          {!user.branch_id && <Select className="w-48" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <Select className="w-44" value={f.order} onChange={(e) => set('order', e.target.value)} options={[{ value: 'due', label: 'Due back soonest' }, { value: 'desc', label: 'Latest first' }, { value: 'asc', label: 'Oldest first' }]} />
          <div className="ml-auto"><ExportButton path="/rentals" query={f} columns={cols} name="rentals" perm="rentals.export" /></div>
        </Toolbar>
        <DataTable loading={loading} rows={data?.rows} columns={cols} rowClass={(r) => (r.is_overdue ? 'bg-rose-50/50' : '')} empty="No rentals here" />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      <RentOutModal open={rent} onClose={() => setRent(false)} onDone={() => reload(true)} />
      <ReturnModal rental={ret} onClose={() => setRet(null)} onDone={() => reload(true)} />
    </div>
  );
}
