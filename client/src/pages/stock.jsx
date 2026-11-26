import { useMemo, useState } from 'react';
import { Plus, Repeat, PackagePlus, ArrowRightLeft, Truck, CheckCircle2, Radio, AlertTriangle, ClipboardList, Car, Lock } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, date, dt, ago, today } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, Textarea, KV, Section, Loading, Stat, Note, useAction, cx, Tabs, Timeline, Empty, Money, When, Term, ExportButton, Gate } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const showrooms = (meta) => meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }));
const allBranches = (meta) => meta.branches.map((b) => ({ value: b.id, label: b.name }));

// ======================== VEHICLES =======================================
function VehicleDrawer({ id, onClose }) {
  const { can } = useAuth();
  const meta = useMeta();
  const [run, busy] = useAction();
  const { data: v, reload } = useApi(`/vehicles/${id}`, null, { topics: ['stock'] });
  const [tr, setTr] = useState(null);
  const [price, setPrice] = useState(null);
  return (
    <Drawer open onClose={onClose} title={v ? `${v.make} ${v.model} ${v.variant}` : 'Loading…'} subtitle={v && <div className="flex gap-2 mt-1"><StatusBadge status={v.status} /><Badge tone={v.condition === 'Used' ? 'violet' : 'blue'}>{v.condition}</Badge><span className="font-mono text-[12px]">{v.vin}</span></div>}
      actions={v && ['Available', 'Reserved'].includes(v.status) && <>
        <Button perm="stock.vehicles.edit_price" size="sm" onClick={() => setPrice(v.list_price)}>Edit price</Button>
        <Button perm="stock.vehicles.transfer" size="sm" variant="primary" icon={Repeat} onClick={() => setTr({ to_branch_id: '', reason: '' })}>Transfer</Button>
      </>}>
      {!v ? <Loading /> : <>
        <Section title="Vehicle">
          <KV cols={3} items={[['VIN / chassis', <span className="font-mono">{v.vin}</span>], ['Engine no.', v.engine_no], ['Colour', v.color], ['Model year', v.model_year], ['Transmission', v.transmission], ['Body', v.body_type],
            ['Branch', v.branch_name], ['Received', date(v.received_at)], ['Days in stock', <span className={cx(v.days_in_stock > 45 && 'text-rose-600 font-bold')}>{v.days_in_stock}</span>],
            v.condition === 'Used' && ['Mileage', `${num(v.mileage_km)} km`], v.condition === 'Used' && ['Inspection score', `${v.inspection_score}/100`]]} />
        </Section>
        <Section title="Pricing">
          {'purchase_cost' in v ? (
            <KV cols={3} items={[['List price', pkr(v.list_price)], ['Purchase cost', pkr(v.purchase_cost)], ['Refurbishment', pkr(v.refurbishment_cost)], ['Dealer margin', pkr(v.dealer_margin)], ['Expected profit', pkr(v.expected_profit)], ['Margin', `${v.margin_pct}%`]]} />
          ) : (
            <div className="space-y-3"><KV items={[['List price', pkr(v.list_price)]]} /><Note><Lock className="inline h-3.5 w-3.5 mr-1" />Purchase cost and dealer margin are hidden from your role by the <code>vw_sales_stock</code> database view.</Note></div>
          )}
        </Section>
        <div className="grid md:grid-cols-2 gap-4">
          <Section title="Bookings">{v.bookings.length ? v.bookings.map((b) => <div key={b.id} className="text-[12.5px] py-1 flex gap-2"><b>{b.booking_no}</b>{b.customer_name}<StatusBadge status={b.status} className="ml-auto" /></div>) : <span className="text-[12px] text-slate-400">Never booked</span>}</Section>
          <Section title="Transfers">{v.transfers.length ? v.transfers.map((t) => <div key={t.id} className="text-[12.5px] py-1 flex gap-2"><b>{t.transfer_no}</b>{t.from_name} → {t.to_name}<StatusBadge status={t.status} className="ml-auto" /></div>) : <span className="text-[12px] text-slate-400">None</span>}</Section>
        </div>
        <Gate f="stock.vehicles.audit"><Section title="Status audit trail (trg_audit_vehicles)">
          {v.audit.length ? <Timeline items={v.audit.map((a) => ({ title: a.action === 'INSERT' ? 'Added to stock' : a.old_status !== a.new_status ? `${a.old_status} → ${a.new_status}` : `Updated: ${(a.changed_fields || []).join(', ')}`, sub: `${dt(a.created_at)} · ${a.full_name || 'system / trigger'}` }))} /> : <span className="text-[12px] text-slate-400">No changes since import</span>}
        </Section></Gate>
      </>}
      <Modal open={!!tr} onClose={() => setTr(null)} title="Request inter-branch transfer" subtitle="Requires Administrator approval before the vehicle is dispatched" size="sm"
        footer={<><Button onClick={() => setTr(null)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!tr?.to_branch_id} onClick={() => run(() => api('/transfers', { method: 'POST', body: { vehicle_id: id, ...tr } }), (t) => `${t.transfer_no} sent for approval`).then((r) => { if (r) { setTr(null); reload(true); } })}>Request</Button></>}>
        {tr && <div className="space-y-3">
          <Field label="Destination"><Select value={tr.to_branch_id} onChange={(e) => setTr({ ...tr, to_branch_id: e.target.value })} placeholder="Select" options={showrooms(meta).filter((b) => b.value !== v?.branch_id)} /></Field>
          <Field label="Reason"><Textarea value={tr.reason} onChange={(e) => setTr({ ...tr, reason: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={price !== null} onClose={() => setPrice(null)} title="Update list price" size="sm"
        footer={<><Button onClick={() => setPrice(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/vehicles/${id}`, { method: 'PATCH', body: { list_price: price } }), 'Price updated').then(() => { setPrice(null); reload(true); })}>Save</Button></>}>
        <Field label="List price (PKR)"><Input type="number" value={price || ''} onChange={(e) => setPrice(+e.target.value)} /></Field>
      </Modal>
    </Drawer>
  );
}

export function Vehicles() {
  const meta = useMeta();
  const { can } = useAuth();
  const [f, set] = useList({ status: 'Available,Reserved,In Transit,Sold,On Rent' });
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get('open'));
  const [add, setAdd] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/vehicles', f, { topics: ['stock'] });
  const sum = Object.fromEntries((data?.summary || []).map((s) => [s.status, s.count]));
  const cols = [
    { key: 'vin', label: 'VIN / Chassis', render: (r) => <div><div className="font-mono text-[12px] font-semibold">{r.vin}</div><div className="text-[11px] text-slate-400">{r.engine_no}</div></div> },
    { key: 'make', label: 'Vehicle', sortable: true, render: (r) => <div><div className="font-medium">{r.make} {r.model}</div><div className="text-[11px] text-slate-400">{r.variant} · {r.model_year}</div></div> },
    { key: 'color', label: 'Colour' },
    { key: 'condition', label: 'Type', render: (r) => <Badge tone={r.condition === 'Used' ? 'violet' : 'blue'}>{r.condition}</Badge> },
    { key: 'branch_name', label: 'Branch', sortable: true },
    { key: 'days_in_stock', label: 'Age', sortable: true, align: 'right', render: (r) => <span className={cx('font-semibold', r.days_in_stock > 90 ? 'text-rose-600' : r.days_in_stock > 45 ? 'text-amber-600' : r.days_in_stock < 15 ? 'text-emerald-700' : 'text-slate-600')}>{r.days_in_stock}d</span> },
    { key: 'list_price', label: 'List price', sortable: true, align: 'right', render: (r) => <Money v={r.list_price} kind="total" /> },
    ...(data?.canSeeCost ? [{ key: 'expected_profit', label: 'Exp. profit', perm: 'stock.vehicles.col.profit', sortable: true, align: 'right', render: (r) => <Money v={r.expected_profit} kind="in" compact /> }] : []),
    { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <div>
      <PageHeader title="Vehicle Stock" subtitle={data?.canSeeCost ? 'Full cost view (vw_finance_stock)' : 'Price-masked view (vw_sales_stock) — cost & margin hidden for your role'}
        actions={<Button perm="stock.vehicles.create" variant="primary" icon={Plus} onClick={() => setAdd({ color: 'Super White', condition: 'New', model_year: new Date().getFullYear(), branch_id: '' })}>Add vehicle</Button>} />
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-5">
        {['Available', 'Reserved', 'In Transit', 'On Rent', 'Sold', 'Delivered'].map((s) => <Stat key={s} label={s} value={num(sum[s] || 0)} tone={{ Available: 'green', Reserved: 'amber', 'In Transit': 'violet', 'On Rent': 'blue', Sold: 'blue', Delivered: 'slate' }[s]} onClick={() => set('status', s)} />)}
      </div>
      <Card pad={false}>
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="VIN, engine, model, colour" />
          <Select className="w-40" value={f.status || ''} onChange={(e) => set('status', e.target.value)} placeholder="All statuses" options={[{ value: 'Available,Reserved,In Transit,Sold,On Rent', label: 'In stock (all)' }, 'Available', 'Reserved', 'In Transit', 'On Rent', 'Sold', 'Delivered']} />
          <Select className="w-40" value={f.make || ''} onChange={(e) => set('make', e.target.value)} placeholder="All makes" options={[...new Set(meta.models.map((m) => m.make))]} />
          <Select className="w-56" value={f.model_id || ''} onChange={(e) => set('model_id', e.target.value)} placeholder="All models" options={meta.models.filter((m) => !f.make || m.make === f.make).map((m) => ({ value: m.id, label: `${m.model} ${m.variant}` }))} />
          <Select className="w-44" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All branches" options={showrooms(meta)} />
          <Select className="w-28" value={f.condition || ''} onChange={(e) => set('condition', e.target.value)} placeholder="New/Used" options={['New', 'Used']} />
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.aged === '1'} onChange={(e) => set('aged', e.target.checked ? '1' : '')} />Aged &gt; 45 days</label>
          <Select className="w-40" value={f.sort || ''} onChange={(e) => set('sort', e.target.value)} placeholder="Newest stock first" options={[{ value: 'received_at', label: 'Oldest stock first' }, { value: '-days_in_stock', label: 'Longest waiting' }, { value: '-list_price', label: 'Highest price' }]} />
          <div className="ml-auto"><ExportButton path="/vehicles" query={f} columns={cols} name="vehicles" perm="stock.vehicles.export" /></div>
        </Toolbar>
        <DataTable columns={cols} rows={data?.rows} loading={loading} onRowClick={(r) => setOpen(r.id)} sort={f.sort} onSort={(s) => set('sort', s)} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      {open && <VehicleDrawer id={open} onClose={() => setOpen(null)} />}
      <Modal open={!!add} onClose={() => setAdd(null)} title="Receive new vehicle into stock" size="lg"
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/vehicles', { method: 'POST', body: add }), (v) => `${v.vin} added`).then((r) => { if (r) { setAdd(null); reload(true); } })}>Add to stock</Button></>}>
        {add && <div className="grid md:grid-cols-2 gap-3">
          <Field label="Model / variant" required className="md:col-span-2"><Select value={add.model_id || ''} onChange={(e) => { const m = meta.models.find((x) => String(x.id) === e.target.value); setAdd({ ...add, model_id: e.target.value, list_price: m?.base_price, purchase_cost: m ? Math.round(m.base_price * 0.91) : '' }); }} placeholder="Select" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
          <Field label="VIN / chassis" required hint="11–17 chars, no I/O/Q"><Input value={add.vin || ''} onChange={(e) => setAdd({ ...add, vin: e.target.value.toUpperCase() })} /></Field>
          <Field label="Engine no." required><Input value={add.engine_no || ''} onChange={(e) => setAdd({ ...add, engine_no: e.target.value })} /></Field>
          <Field label="Colour"><Select value={add.color} onChange={(e) => setAdd({ ...add, color: e.target.value })} options={meta.enums.colors} /></Field>
          <Field label="Model year"><Input type="number" value={add.model_year} onChange={(e) => setAdd({ ...add, model_year: e.target.value })} /></Field>
          <Field label="Receiving branch" required><Select value={add.branch_id} onChange={(e) => setAdd({ ...add, branch_id: e.target.value })} placeholder="Select" options={showrooms(meta)} /></Field>
          <Field label="Received on"><Input type="date" value={add.received_at || today()} onChange={(e) => setAdd({ ...add, received_at: e.target.value })} /></Field>
          <Field label="Purchase cost (PKR)" required><Input type="number" value={add.purchase_cost || ''} onChange={(e) => setAdd({ ...add, purchase_cost: e.target.value })} /></Field>
          <Field label="List price (PKR)" required><Input type="number" value={add.list_price || ''} onChange={(e) => setAdd({ ...add, list_price: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== LIVE STOCK MATRIX ===============================
export function LiveStock() {
  const meta = useMeta();
  const { data, loading } = useApi('/stock/matrix', null, { topics: ['stock', 'crm'] });
  const [make, setMake] = useState('');
  const branches = meta.branches.filter((b) => b.has_showroom);
  const models = useMemo(() => {
    const map = new Map();
    for (const r of data?.rows || []) {
      const k = r.model_id;
      if (!map.has(k)) map.set(k, { ...r, cells: {} });
      map.get(k).cells[r.branch_id] = r;
    }
    return [...map.values()].filter((m) => !make || m.make === make);
  }, [data, make]);
  const total = (bid) => (data?.rows || []).filter((r) => r.branch_id === bid).reduce((s, r) => s + Number(r.available), 0);
  return (
    <div>
      <PageHeader title="Live Branch Stock" subtitle="Real-time availability matrix — refreshes instantly when any branch books, transfers or receives a car"
        actions={<><Badge tone="green" dot>Live</Badge><Select className="w-40" value={make} onChange={(e) => setMake(e.target.value)} placeholder="All makes" options={[...new Set(meta.models.map((m) => m.make))]} /></>} />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {branches.map((b) => (
          <div key={b.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-card">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wide"><Radio className="h-3 w-3 text-emerald-500 animate-pulse" />{b.city}</div>
            <div className="text-[12.5px] font-semibold text-slate-700 truncate">{b.name}</div>
            <div className="text-[26px] font-extrabold mt-1">{total(b.id)}</div>
            <div className="text-[11px] text-slate-400">new units ready</div>
          </div>
        ))}
      </div>
      <Card pad={false}>
        {loading && !data ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead><tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2.5">Model</th>{branches.map((b) => <th key={b.id} className="px-3 py-2.5 text-center">{b.name.split('–')[1]?.trim() || b.name}<div className="normal-case font-normal text-[10.5px]">{b.city}</div></th>)}<th className="px-3 py-2.5 text-center">Total</th>
              </tr></thead>
              <tbody>
                {models.map((m) => {
                  const tot = branches.reduce((s, b) => s + Number(m.cells[b.id]?.available || 0), 0);
                  return (
                    <tr key={m.model_id} className="border-b border-slate-100">
                      <td className="px-3 py-2"><div className="font-semibold">{m.make} {m.model}</div><div className="text-[11px] text-slate-400">{m.variant}{m.is_popular && <Badge tone="amber" className="ml-1.5">Popular · min {m.min_stock}</Badge>}</div></td>
                      {branches.map((b) => {
                        const c = m.cells[b.id];
                        const a = Number(c?.available || 0);
                        const low = m.is_popular && a < m.min_stock;
                        return (
                          <td key={b.id} className="px-3 py-2 text-center">
                            <div className={cx('inline-flex flex-col items-center justify-center min-w-[54px] rounded-lg py-1', a === 0 ? 'bg-rose-50 text-rose-600' : low ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>
                              <span className="text-[15px] font-extrabold">{a}</span>
                              <span className="text-[10px] text-slate-500">{c ? `${c.reserved} res · ${c.in_transit} trn` : '—'}</span>
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-center font-bold">{tot}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[12px] text-slate-500 mt-3">Green = healthy · Amber = popular model below minimum threshold (trigger <code>trg_vehicle_low_stock</code> raises an alert) · Red = out of stock.</p>
    </div>
  );
}

// ======================== TRANSFERS =======================================
export function Transfers() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const [run] = useAction();
  const { data, loading, reload } = useApi('/transfers', { status }, { topics: ['stock', 'approvals'] });
  const rows = data?.rows || [];
  return (
    <div>
      <PageHeader title="Inter-Branch Transfers" subtitle="Reserve for booking → transfer (admin approval) → in transit → received → delivery" />
      <Card pad={false}>
        <Tabs value={status} onChange={setStatus} tabs={[{ value: '', label: 'All' }, 'Pending Approval', 'In Transit', 'Received', 'Rejected'].map((t) => typeof t === 'string' ? { value: t, label: t } : t)} />
        <DataTable loading={loading} rows={rows} columns={[
          { key: 'transfer_no', label: 'Transfer', render: (r) => <div><div className="font-semibold">{r.transfer_no}</div><When d={r.created_at} /></div> },
          { key: 'v', label: 'Vehicle', render: (r) => <div><div>{r.make} {r.model} {r.variant}</div><div className="text-[11px] font-mono text-slate-400">{r.vin}</div></div> },
          { key: 'route', label: 'Route', render: (r) => <span className="flex items-center gap-1.5">{r.from_name}<ArrowRightLeft className="h-3.5 w-3.5 text-slate-400" />{r.to_name}</span> },
          { key: 'booking_no', label: 'For booking', render: (r) => r.booking_no || '—' },
          { key: 'reason', label: 'Reason', render: (r) => <span className="text-[12px] text-slate-500">{r.reason}</span> },
          { key: 'requested_by_name', label: 'Requested by' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => r.status === 'In Transit' && <Button perm="stock.transfers.receive" size="xs" variant="success" icon={CheckCircle2} onClick={() => run(() => api(`/transfers/${r.id}/receive`, { method: 'POST' }), 'Received — vehicle moved to destination branch').then(() => reload(true))}>Receive</Button> },
        ]} />
      </Card>
    </div>
  );
}

// ======================== PARTS & ACCESSORIES =============================
export function Parts({ type }) {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [f, setF] = useState({ branch_id: user.role_code === 'workshop' ? user.branch_id : '' });
  const [mv, setMv] = useState(null);
  const [xfer, setXfer] = useState(null);
  const [add, setAdd] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/parts', { ...f, item_type: type }, { topics: ['stock', 'workshop'] });
  const rows = data?.rows || [];
  const low = rows.filter((r) => r.is_low).length;
  const value = rows.reduce((s, r) => s + Number(r.stock_value || 0), 0);
  const { data: catalog } = useApi('/parts/catalog');
  const parts = (catalog?.rows || []).filter((p) => p.item_type === type);
  return (
    <div>
      <PageHeader title={type === 'Accessory' ? 'Accessories' : 'Spare Parts'}
        subtitle={type === 'Accessory' ? 'Floor mats, alloy rims, dash cams, coatings and more — branch-wise stock' : 'OEM parts by SKU and bin — every issue must reference a job card (trg_parts_stock_guard)'}
        actions={<>
          <Button perm="stock.parts.transfer" icon={ArrowRightLeft} onClick={() => setXfer({ quantity: 1 })}>Branch transfer</Button>
          <Button perm="stock.parts.movement" icon={PackagePlus} onClick={() => setMv({ movement_type: 'Receive', quantity: 1 })}>Receive / adjust</Button>
          <Button perm="stock.parts.create" variant="primary" icon={Plus} onClick={() => setAdd({ item_type: type, is_oem: type !== 'Accessory', min_threshold: 5 })}>New SKU</Button>
        </>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="SKUs × branches" value={num(rows.length)} icon={ClipboardList} />
        <Stat label="Below threshold" value={num(low)} tone={low ? 'rose' : 'green'} icon={AlertTriangle} onClick={() => setF({ ...f, low: f.low ? '' : '1' })} />
        <Stat label="Units on hand" value={num(rows.reduce((s, r) => s + r.quantity, 0))} tone="blue" />
        {data?.showCost && <Stat label="Stock value (cost)" value={<Money v={value} kind="total" compact />} tone="violet" />}
      </div>
      <Card pad={false}>
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="SKU, name, brand" />
          <Select className="w-52" value={f.branch_id || ''} onChange={(e) => setF({ ...f, branch_id: e.target.value })} placeholder="All branches & warehouse" options={allBranches(meta)} />
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={f.low === '1'} onChange={(e) => setF({ ...f, low: e.target.checked ? '1' : '' })} />Low stock only</label>
        </Toolbar>
        <DataTable loading={loading} rows={rows} rowClass={(r) => r.is_low ? 'bg-rose-50/40' : ''} columns={[
          { key: 'sku', label: 'SKU', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.sku}</span> },
          { key: 'name', label: 'Item', render: (r) => <div><div className="font-medium">{r.name}</div><div className="text-[11px] text-slate-400">{r.category} · {r.brand}{r.is_oem && <Badge tone="green" className="ml-1">OEM</Badge>}</div></div> },
          { key: 'branch_name', label: 'Location' }, { key: 'bin_location', label: 'Bin', render: (r) => <span className="font-mono text-[12px]">{r.bin_location}</span> },
          { key: 'quantity', label: 'On hand', align: 'right', render: (r) => <span className={cx('font-bold', r.is_low && 'text-rose-600')}>{r.quantity}</span> },
          { key: 'min_threshold', label: 'Min', align: 'right' },
          ...(data?.showCost ? [{ key: 'unit_cost', label: 'Cost', align: 'right', render: (r) => pkr(r.unit_cost) }] : []),
          { key: 'sale_price', label: 'Price', align: 'right', render: (r) => pkr(r.sale_price) },
          { key: 'st', label: '', render: (r) => r.is_low ? <Badge tone="rose">Reorder</Badge> : <Badge tone="green">OK</Badge> },
        ]} />
      </Card>
      <Modal open={!!mv} onClose={() => setMv(null)} title="Stock movement" subtitle="Receipts add stock; adjustments can be negative (cycle-count) — the trigger blocks negative balances" size="sm"
        footer={<><Button onClick={() => setMv(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/parts/movements', { method: 'POST', body: mv }), (r) => `Posted · balance now ${r.balance_after}`).then((r) => { if (r) { setMv(null); reload(true); } })}>Post movement</Button></>}>
        {mv && <div className="space-y-3">
          <Field label="Type"><Select value={mv.movement_type} onChange={(e) => setMv({ ...mv, movement_type: e.target.value })} options={['Receive', 'Adjustment', 'Sale']} /></Field>
          <Field label="Item"><Select value={mv.part_id || ''} onChange={(e) => setMv({ ...mv, part_id: e.target.value })} placeholder="Select SKU" options={parts.map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} /></Field>
          <Field label="Branch / warehouse"><Select value={mv.branch_id || ''} onChange={(e) => setMv({ ...mv, branch_id: e.target.value })} placeholder="Select" options={allBranches(meta)} /></Field>
          <Field label="Quantity" hint={mv.movement_type === 'Adjustment' ? 'Use negative numbers for shrinkage' : ''}><Input type="number" value={mv.quantity} onChange={(e) => setMv({ ...mv, quantity: e.target.value })} /></Field>
          <Field label="Reference / reason"><Input value={mv.reference || ''} onChange={(e) => setMv({ ...mv, reference: e.target.value })} placeholder="GRN / PO no. / count variance" /></Field>
        </div>}
      </Modal>
      <Modal open={!!xfer} onClose={() => setXfer(null)} title="Inter-branch parts transfer" subtitle="Transfer Out + Transfer In are posted in one atomic transaction" size="sm"
        footer={<><Button onClick={() => setXfer(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/parts/transfer', { method: 'POST', body: xfer }), (r) => `Transferred · ${r.reference}`).then((r) => { if (r) { setXfer(null); reload(true); } })}>Transfer</Button></>}>
        {xfer && <div className="space-y-3">
          <Field label="Item"><Select value={xfer.part_id || ''} onChange={(e) => setXfer({ ...xfer, part_id: e.target.value })} placeholder="Select SKU" options={parts.map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} /></Field>
          <Field label="From"><Select value={xfer.from_branch_id || ''} onChange={(e) => setXfer({ ...xfer, from_branch_id: e.target.value })} placeholder="Select" options={allBranches(meta)} /></Field>
          <Field label="To"><Select value={xfer.to_branch_id || ''} onChange={(e) => setXfer({ ...xfer, to_branch_id: e.target.value })} placeholder="Select" options={allBranches(meta)} /></Field>
          <Field label="Quantity"><Input type="number" min={1} value={xfer.quantity} onChange={(e) => setXfer({ ...xfer, quantity: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!add} onClose={() => setAdd(null)} title={`New ${type === 'Accessory' ? 'accessory' : 'spare part'} SKU`}
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/parts', { method: 'POST', body: add }), 'SKU created in all branches').then((r) => { if (r) { setAdd(null); reload(true); } })}>Create</Button></>}>
        {add && <div className="grid grid-cols-2 gap-3">
          <Field label="SKU" required><Input value={add.sku || ''} onChange={(e) => setAdd({ ...add, sku: e.target.value })} /></Field>
          <Field label="Category" required><Input value={add.category || ''} onChange={(e) => setAdd({ ...add, category: e.target.value })} placeholder={type === 'Accessory' ? 'Interior / Electronics' : 'Filters / Brakes'} /></Field>
          <Field label="Name" required className="col-span-2"><Input value={add.name || ''} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
          <Field label="Brand"><Input value={add.brand || ''} onChange={(e) => setAdd({ ...add, brand: e.target.value })} /></Field>
          <Field label="Compatible with"><Input value={add.compatible_with || ''} onChange={(e) => setAdd({ ...add, compatible_with: e.target.value })} /></Field>
          <Field label="Unit cost" required><Input type="number" value={add.unit_cost || ''} onChange={(e) => setAdd({ ...add, unit_cost: e.target.value })} /></Field>
          <Field label="Sale price" required><Input type="number" value={add.sale_price || ''} onChange={(e) => setAdd({ ...add, sale_price: e.target.value })} /></Field>
          <Field label="Min threshold"><Input type="number" value={add.min_threshold} onChange={(e) => setAdd({ ...add, min_threshold: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-[13px] mt-6"><input type="checkbox" checked={add.is_oem} onChange={(e) => setAdd({ ...add, is_oem: e.target.checked })} />Genuine OEM</label>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== TRADE-INS =======================================
export function TradeIns() {
  const meta = useMeta();
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const [run, busy] = useAction();
  const [stock, setStock] = useState(null);
  const [ev, setEv] = useState(null);
  const { data, loading, reload } = useApi('/trade-ins', { status }, { topics: ['stock', 'approvals'] });
  const { data: inqs } = useApi(ev ? '/inquiries' : null, { type: 'Trade-In', active: '1', pageSize: 100 }, { skip: !ev });
  return (
    <div>
      <PageHeader title="Trade-In Valuations" subtitle="Every valuation is signed off by Finance (maker-checker) before it can be credited to a booking"
        actions={<Button perm="stock.tradeins.create" variant="primary" icon={Car} onClick={() => setEv({ model_year: 2018, inspection_score: 75 })}>New evaluation</Button>} />
      <Card pad={false}>
        <Tabs value={status} onChange={setStatus} tabs={['', 'Pending Approval', 'Approved', 'Applied', 'Added to Stock', 'Rejected'].map((s) => ({ value: s, label: s || 'All' }))} />
        <DataTable loading={loading} rows={data?.rows} columns={[
          { key: 'trade_no', label: 'No.', render: (r) => <div><div className="font-semibold">{r.trade_no}</div><div className="text-[11px] text-slate-400">{date(r.created_at)}</div></div> },
          { key: 'customer_name', label: 'Customer', render: (r) => <div><div>{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.inquiry_no || '—'}</div></div> },
          { key: 'car', label: 'Vehicle', render: (r) => <div><div className="font-medium">{r.make} {r.model} {r.model_year}</div><div className="text-[11px] text-slate-400">{r.reg_no} · {num(r.mileage_km)} km</div></div> },
          { key: 'inspection_score', label: 'Inspection', render: (r) => <Badge tone={r.inspection_score >= 80 ? 'green' : r.inspection_score >= 65 ? 'amber' : 'rose'}>{r.inspection_score}/100</Badge> },
          { key: 'asking_price', label: 'Asking', align: 'right', render: (r) => pkr(r.asking_price) },
          { key: 'offered_value', label: 'Offered', align: 'right', render: (r) => <Money v={r.offered_value} kind="due" /> },
          { key: 'approved_value', label: 'Approved', align: 'right', render: (r) => r.approved_value ? <Money v={r.approved_value} kind="in" bold /> : '—' },
          { key: 'branch_name', label: 'Branch' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => ['Approved', 'Applied'].includes(r.status) && !r.vehicle_id && <Button perm="stock.tradeins.add_stock" size="xs" onClick={() => setStock({ id: r.id, color: 'Silver Metallic', list_price: Math.round(r.approved_value * 1.15) })}>Add to used stock</Button> },
        ]} />
      </Card>
      <Modal open={!!ev} onClose={() => setEv(null)} title="Trade-in evaluation" subtitle="Creates a Trade-In Valuation approval request" size="lg"
        footer={<><Button onClick={() => setEv(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/trade-ins', { method: 'POST', body: ev }), (t) => `${t.trade_no} sent for valuation approval`).then((r) => { if (r) { setEv(null); reload(true); } })}>Submit for approval</Button></>}>
        {ev && <div className="grid md:grid-cols-2 gap-3">
          <Field label="Trade-in inquiry" className="md:col-span-2"><Select value={ev.inquiry_id || ''} onChange={(e) => setEv({ ...ev, inquiry_id: e.target.value })} placeholder="Select inquiry" options={(inqs?.rows || []).map((i) => ({ value: i.id, label: `${i.inquiry_no} · ${i.customer_name} · ${i.branch_name}` }))} /></Field>
          <Field label="Make" required><Input value={ev.make || ''} onChange={(e) => setEv({ ...ev, make: e.target.value })} placeholder="Suzuki" /></Field>
          <Field label="Model" required><Input value={ev.model || ''} onChange={(e) => setEv({ ...ev, model: e.target.value })} placeholder="Cultus" /></Field>
          <Field label="Year" required><Input type="number" value={ev.model_year} onChange={(e) => setEv({ ...ev, model_year: e.target.value })} /></Field>
          <Field label="Registration"><Input value={ev.reg_no || ''} onChange={(e) => setEv({ ...ev, reg_no: e.target.value })} placeholder="LEA-19-1234" /></Field>
          <Field label="Mileage (km)"><Input type="number" value={ev.mileage_km || ''} onChange={(e) => setEv({ ...ev, mileage_km: e.target.value })} /></Field>
          <Field label="Inspection score (0–100)"><Input type="number" value={ev.inspection_score} onChange={(e) => setEv({ ...ev, inspection_score: e.target.value })} /></Field>
          <Field label="Customer asking (PKR)"><Input type="number" value={ev.asking_price || ''} onChange={(e) => setEv({ ...ev, asking_price: e.target.value })} /></Field>
          <Field label="Our offer (PKR)" required><Input type="number" value={ev.offered_value || ''} onChange={(e) => setEv({ ...ev, offered_value: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!stock} onClose={() => setStock(null)} title="Add trade-in to used-car stock"
        footer={<><Button onClick={() => setStock(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/trade-ins/${stock.id}/add-to-stock`, { method: 'POST', body: stock }), (v) => `${v.vin} added as used stock`).then((r) => { if (r) { setStock(null); reload(true); } })}>Add</Button></>}>
        {stock && <div className="grid grid-cols-2 gap-3">
          <Field label="Closest catalogue model" className="col-span-2"><Select value={stock.model_id || ''} onChange={(e) => setStock({ ...stock, model_id: e.target.value })} placeholder="Select" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
          <Field label="VIN / chassis"><Input value={stock.vin || ''} onChange={(e) => setStock({ ...stock, vin: e.target.value.toUpperCase() })} /></Field>
          <Field label="Engine no."><Input value={stock.engine_no || ''} onChange={(e) => setStock({ ...stock, engine_no: e.target.value })} /></Field>
          <Field label="Colour"><Select value={stock.color} onChange={(e) => setStock({ ...stock, color: e.target.value })} options={meta.enums.colors} /></Field>
          <Field label="Refurbishment cost"><Input type="number" value={stock.refurbishment_cost || ''} onChange={(e) => setStock({ ...stock, refurbishment_cost: e.target.value })} /></Field>
          <Field label="Resale list price" className="col-span-2"><Input type="number" value={stock.list_price} onChange={(e) => setStock({ ...stock, list_price: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== PURCHASE ORDERS =================================
export function PurchaseOrders() {
  const meta = useMeta();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const [po, setPo] = useState(null);
  const { data, loading, reload } = useApi('/purchase-orders', null, { topics: ['stock', 'approvals'] });
  const { data: catalog } = useApi('/parts/catalog');
  const total = po ? po.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_cost) || 0), 0) : 0;
  return (
    <div>
      <PageHeader title="Purchase Orders" subtitle={`Parts procurement — orders above ${pkr(data?.approvalLimit || 500000)} require Finance approval`}
        actions={<Button perm="stock.po.create" variant="primary" icon={Plus} onClick={() => setPo({ supplier: '', branch_id: 6, items: [{ part_id: '', quantity: 10, unit_cost: '' }] })}>New PO</Button>} />
      <Card pad={false}>
        <DataTable loading={loading} rows={data?.rows} columns={[
          { key: 'po_no', label: 'PO', render: (r) => <div><div className="font-semibold">{r.po_no}</div><div className="text-[11px] text-slate-400">{date(r.created_at)}</div></div> },
          { key: 'supplier', label: 'Supplier' }, { key: 'branch_name', label: 'Deliver to' },
          { key: 'items', label: 'Items', render: (r) => <div className="text-[12px] text-slate-600">{(r.items || []).slice(0, 3).map((i) => `${i.quantity}× ${i.sku}`).join(', ')}{r.items?.length > 3 ? ` +${r.items.length - 3}` : ''}</div> },
          { key: 'total_amount', label: 'Total', align: 'right', render: (r) => <Money v={r.total_amount} kind="out" /> },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'a', label: '', render: (r) => r.status === 'Approved' && <Button perm="stock.po.receive" size="xs" variant="success" icon={Truck} onClick={() => run(() => api(`/purchase-orders/${r.id}/receive`, { method: 'POST' }), 'Goods received · stock & ledger updated').then(() => reload(true))}>Receive goods</Button> },
        ]} />
      </Card>
      <Modal open={!!po} onClose={() => setPo(null)} title="New purchase order" size="lg"
        footer={<><span className="mr-auto text-[13px] font-semibold">Total {pkr(total)} {total > (data?.approvalLimit || 500000) && <Badge tone="amber">needs approval</Badge>}</span><Button onClick={() => setPo(null)}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => run(() => api('/purchase-orders', { method: 'POST', body: po }), (r) => `${r.po_no} · ${r.status}`).then((r) => { if (r) { setPo(null); reload(true); } })}>Create PO</Button></>}>
        {po && <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Supplier"><Input value={po.supplier} onChange={(e) => setPo({ ...po, supplier: e.target.value })} placeholder="Toyota Indus Motor – Parts Division" /></Field>
            <Field label="Deliver to"><Select value={po.branch_id} onChange={(e) => setPo({ ...po, branch_id: e.target.value })} options={allBranches(meta)} /></Field>
          </div>
          {po.items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_90px_120px_32px] gap-2 items-end">
              <Field label={i === 0 ? 'Item' : undefined}><Select value={it.part_id} onChange={(e) => { const p = catalog?.rows.find((x) => String(x.id) === e.target.value); const items = [...po.items]; items[i] = { ...it, part_id: e.target.value, unit_cost: p?.unit_cost || '' }; setPo({ ...po, items }); }} placeholder="Select" options={(catalog?.rows || []).map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} /></Field>
              <Field label={i === 0 ? 'Qty' : undefined}><Input type="number" value={it.quantity} onChange={(e) => { const items = [...po.items]; items[i] = { ...it, quantity: e.target.value }; setPo({ ...po, items }); }} /></Field>
              <Field label={i === 0 ? 'Unit cost' : undefined}><Input type="number" value={it.unit_cost} onChange={(e) => { const items = [...po.items]; items[i] = { ...it, unit_cost: e.target.value }; setPo({ ...po, items }); }} /></Field>
              <button className="h-9 text-slate-400 hover:text-rose-600" onClick={() => setPo({ ...po, items: po.items.filter((_, k) => k !== i) })}>✕</button>
            </div>
          ))}
          <Button size="sm" icon={Plus} onClick={() => setPo({ ...po, items: [...po.items, { part_id: '', quantity: 10, unit_cost: '' }] })}>Add line</Button>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== MOVEMENTS =======================================
export function Movements() {
  const meta = useMeta();
  const [f, set] = useList({ pageSize: 50 });
  const { data, loading } = useApi('/parts/movements', f, { topics: ['stock', 'workshop'] });
  const { data: cons } = useApi('/parts/consumption');
  const [tab, setTab] = useState('ledger');
  return (
    <div>
      <PageHeader title="Stock Movements" subtitle="Append-only movement ledger — balance computed by trigger; issued vs consumed parts reconciliation" />
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'ledger', label: 'Movement ledger' }, { value: 'consumption', label: 'Issued vs consumed', perm: 'stock.movements.consumption' }]} />
        {tab === 'ledger' ? <>
          <Toolbar>
            <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="SKU or name" />
            <Select className="w-40" value={f.type || ''} onChange={(e) => set('type', e.target.value)} placeholder="All types" options={['Receive', 'Issue', 'Return', 'Transfer In', 'Transfer Out', 'Sale', 'Adjustment']} />
            <Select className="w-52" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All locations" options={allBranches(meta)} />
          </Toolbar>
          <DataTable dense loading={loading} rows={data?.rows} columns={[
            { key: 'created_at', label: 'When', render: (r) => <When d={r.created_at} /> },
            { key: 'movement_type', label: 'Type', render: (r) => <Badge tone={['Receive', 'Return', 'Transfer In'].includes(r.movement_type) ? 'green' : r.movement_type === 'Adjustment' ? 'amber' : 'rose'}>{r.movement_type}</Badge> },
            { key: 'sku', label: 'SKU', render: (r) => <span className="font-mono text-[12px]">{r.sku}</span> }, { key: 'name', label: 'Item' }, { key: 'branch_name', label: 'Location' },
            { key: 'quantity', label: 'Qty', align: 'right', render: (r) => <b className={['Issue', 'Transfer Out', 'Sale'].includes(r.movement_type) || r.quantity < 0 ? 'text-rose-600' : 'text-emerald-700'}>{['Issue', 'Transfer Out', 'Sale'].includes(r.movement_type) ? '−' : r.quantity > 0 ? '+' : ''}{Math.abs(r.quantity)}</b> },
            { key: 'balance_after', label: 'Balance', align: 'right' },
            { key: 'ref', label: 'Reference', render: (r) => r.job_no || r.reference || '—' }, { key: 'user_name', label: 'By' },
          ]} />
          <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
        </> : (
          <DataTable rows={cons?.rows} columns={[{ key: 'branch_name', label: 'Workshop' }, { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Part' },
            { key: 'issued_open', label: 'Issued (open jobs)', align: 'right', render: (r) => r.issued_open || 0 }, { key: 'consumed', label: 'Consumed', align: 'right', render: (r) => r.consumed || 0 }, { key: 'returned', label: 'Returned', align: 'right', render: (r) => r.returned || 0 }]} />
        )}
      </Card>
    </div>
  );
}
