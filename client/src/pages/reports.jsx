import { useState } from 'react';
import { Play, Database, Gauge, Zap, Table2, X, FlaskConical, Code2 } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, date, dt, daysAgo, today } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, StatusBadge, Badge, Select, Input, Loading, Stat, Note, useAction, cx, Tabs, Modal, Empty } from '../components/ui.jsx';
import { Bars, Donut, Lines, TrendArea, PALETTE } from '../components/charts.jsx';

function Filters({ f, setF, meta, user, showDates = true }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {showDates && <><Input type="date" className="w-40" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><span className="text-slate-400 text-sm">to</span><Input type="date" className="w-40" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <Select className="w-36" value="" onChange={(e) => e.target.value && setF({ ...f, from: daysAgo(+e.target.value), to: today() })} placeholder="Quick range" options={[{ value: 30, label: 'Last 30 days' }, { value: 90, label: 'Last quarter' }, { value: 180, label: 'Last 6 months' }, { value: 365, label: 'Last 12 months' }]} /></>}
      {!user.branch_id && <Select className="w-48" value={f.branch_id || ''} onChange={(e) => setF({ ...f, branch_id: e.target.value })} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
      {f.make && <Badge tone="blue" className="h-7 px-2">{f.make}<button onClick={() => setF({ ...f, make: '' })}><X className="h-3 w-3" /></button></Badge>}
    </div>
  );
}

function SalesReport({ f, setF }) {
  const { data } = useApi('/reports/sales', f, { topics: ['crm'] });
  if (!data) return <Loading />;
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Bookings" value={num(t.bookings)} tone="blue" /><Stat label="Delivered" value={num(t.delivered)} tone="green" />
        <Stat label="Booking value" value={pkr(t.value, { compact: true })} tone="violet" /><Stat label="Avg ticket" value={pkr(t.avg_ticket, { compact: true })} /><Stat label="Discounts given" value={pkr(t.discounts, { compact: true })} tone="amber" />
      </div>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="By branch" subtitle="Click a bar to drill into that branch"><Bars data={data.byBranch} x="branch" isMoney height={260} series={[{ key: 'value', label: 'Booking value' }]} onClick={(d) => setF({ ...f, branch_id: d.branch_id })} /></Card>
        <Card title="By make" subtitle="Click to filter by make"><Bars data={data.byMake} x="make" height={260} series={[{ key: 'bookings', label: 'Bookings', color: '#0d9488' }]} onClick={(d) => setF({ ...f, make: d.make })} /></Card>
        <Card title="Monthly trend"><Lines data={data.byMonth} x="month" height={250} series={[{ key: 'bookings', label: 'Bookings' }, { key: 'delivered', label: 'Delivered', color: '#059669' }]} /></Card>
        <Card title="Payment mode mix"><Donut data={data.byMode.map((m) => ({ ...m, bookings: Number(m.bookings) }))} nameKey="payment_mode" valueKey="bookings" height={220} /></Card>
      </div>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="By model / variant" pad={false}><div className="max-h-96 overflow-y-auto"><DataTable dense rows={data.byModel} columns={[{ key: 'm', label: 'Model', render: (r) => `${r.make} ${r.model} ${r.variant}` }, { key: 'bookings', label: 'Booked', align: 'right' }, { key: 'delivered', label: 'Delivered', align: 'right' }, { key: 'value', label: 'Value', align: 'right', render: (r) => pkr(r.value, { compact: true }) }]} /></div></Card>
        <Card title="Top consultants" pad={false}><DataTable dense rows={data.byConsultant} columns={[{ key: 'consultant', label: 'Consultant' }, { key: 'branch', label: 'Branch' }, { key: 'bookings', label: 'Booked', align: 'right' }, { key: 'delivered', label: 'Delivered', align: 'right' }, { key: 'value', label: 'Value', align: 'right', render: (r) => pkr(r.value, { compact: true }) }]} /></Card>
      </div>
    </div>
  );
}

function InventoryReport({ f }) {
  const { data } = useApi('/reports/inventory', { branch_id: f.branch_id }, { topics: ['stock'] });
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="grid xl:grid-cols-3 gap-4">
        <Card title="Stock ageing" subtitle="Units unsold by age bucket"><Bars data={data.ageing} x="age_bucket" height={240} series={[{ key: 'units', label: 'Units', color: '#f59e0b' }]} /></Card>
        <Card title="Parts & accessories" subtitle="Value on hand · low items">
          <div className="space-y-3">{data.parts.map((p) => <div key={p.item_type} className="flex items-center justify-between text-[13px] border-b border-slate-100 pb-2"><b>{p.item_type}</b><span>{num(p.units)} units · {pkr(p.value, { compact: true })}</span><Badge tone={p.low_items ? 'rose' : 'green'}>{p.low_items} low</Badge></div>)}</div>
        </Card>
        <Card title="Issued vs consumed parts" pad={false}><div className="max-h-64 overflow-y-auto"><DataTable dense rows={data.issueVsConsume} columns={[{ key: 'branch_name', label: 'Workshop' }, { key: 'sku', label: 'SKU' }, { key: 'issued_open', label: 'Open', align: 'right', render: (r) => r.issued_open || 0 }, { key: 'consumed', label: 'Consumed', align: 'right' }]} /></div></Card>
      </div>
      <Card title="Inventory utilisation by model" subtitle="Turnover = deliveries (90d) ÷ units available" pad={false}>
        <DataTable dense rows={data.utilization} columns={[{ key: 'm', label: 'Model', render: (r) => <>{r.make} {r.model} {r.variant}{r.is_popular && <Badge tone="amber" className="ml-1">Popular</Badge>}</> },
          { key: 'available', label: 'Available', align: 'right' }, { key: 'allocated', label: 'Allocated', align: 'right' }, { key: 'delivered_90d', label: 'Delivered 90d', align: 'right' },
          { key: 'turnover', label: 'Turnover', align: 'right', render: (r) => <b className={r.turnover >= 3 ? 'text-emerald-700' : r.turnover < 1 ? 'text-rose-600' : ''}>{r.turnover}×</b> }, { key: 'avg_days_to_sell', label: 'Avg days to sell', align: 'right' }]} />
      </Card>
      <Card title={`Aged stock > 45 days (${data.aged.length})`} pad={false}>
        <DataTable dense rows={data.aged} columns={[{ key: 'vin', label: 'VIN', render: (r) => <span className="font-mono text-[12px]">{r.vin}</span> }, { key: 'm', label: 'Vehicle', render: (r) => `${r.make} ${r.model} ${r.variant}` }, { key: 'color', label: 'Colour' },
          { key: 'branch_name', label: 'Branch' }, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { key: 'days_in_stock', label: 'Days', align: 'right', render: (r) => <b className="text-rose-600">{r.days_in_stock}</b> }, { key: 'list_price', label: 'List', align: 'right', render: (r) => pkr(r.list_price, { compact: true }) }]} />
      </Card>
    </div>
  );
}

function LeadsReport({ f }) {
  const { data } = useApi('/reports/leads', f, { topics: ['crm'] });
  if (!data) return <Loading />;
  const fn = data.funnel;
  const steps = [['Inquiries', fn.total], ['Contacted', fn.contacted], ['Test drive', fn.test_drive], ['Negotiation', fn.negotiation], ['Booked', fn.booked], ['Delivered', fn.delivered]];
  return (
    <div className="space-y-4">
      <Card title="Sales funnel" subtitle="Share of inquiries reaching each stage">
        <div className="space-y-2">
          {steps.map(([l, v], i) => (
            <div key={l} className="flex items-center gap-3">
              <div className="w-28 text-[12.5px] font-semibold text-slate-600">{l}</div>
              <div className="flex-1 h-7 bg-slate-100 rounded-md overflow-hidden"><div className="h-full rounded-md flex items-center px-2 text-white text-[11.5px] font-bold" style={{ width: `${Math.max(4, (v / fn.total) * 100)}%`, background: PALETTE[i] }}>{num(v)}</div></div>
              <div className="w-14 text-right text-[12.5px] font-bold">{((v / fn.total) * 100).toFixed(1)}%</div>
            </div>
          ))}
        </div>
      </Card>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Lead response time distribution"><Bars data={data.responseDist} x="bucket" height={240} series={[{ key: 'leads', label: 'Leads', color: '#0891b2' }]} /></Card>
        <Card title="Lost reasons"><Donut data={data.lost.map((l) => ({ ...l, count: Number(l.count) }))} nameKey="reason" valueKey="count" height={210} /></Card>
      </div>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Response time by branch" pad={false}><DataTable dense rows={data.byBranch} columns={[{ key: 'branch', label: 'Branch' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'avg_response_min', label: 'Avg (min)', align: 'right' }, { key: 'median_response_min', label: 'Median', align: 'right' }, { key: 'within_15m', label: '≤15 min', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' }]} /></Card>
        <Card title="Conversion by source" pad={false}><DataTable dense rows={data.bySource} columns={[{ key: 'source', label: 'Source' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' }, { key: 'conversion', label: 'Rate', align: 'right', render: (r) => `${r.conversion}%` }]} /></Card>
        <Card title="Delivery turnaround by branch" subtitle="Booking → delivery, days" pad={false}><DataTable dense rows={data.delivery} columns={[{ key: 'branch', label: 'Branch' }, { key: 'delivered', label: 'Delivered', align: 'right' }, { key: 'avg_days', label: 'Avg days', align: 'right' }, { key: 'late', label: 'Late vs promise', align: 'right', render: (r) => <span className={r.late > 0 ? 'text-rose-600 font-semibold' : ''}>{r.late}</span> }]} /></Card>
        <Card title="Slowest models to deliver"><Bars data={data.deliveryByModel} x="model" horizontal height={300} series={[{ key: 'avg_days', label: 'Avg days', color: '#e11d48' }]} /></Card>
      </div>
    </div>
  );
}

function FinancialReport({ f }) {
  const { data } = useApi('/reports/financial', f, { topics: ['accounts'] });
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Monthly inflow vs outflow"><Bars data={data.monthly} x="month" isMoney height={260} series={[{ key: 'inflow', label: 'Inflow', color: '#059669' }, { key: 'outflow', label: 'Outflow', color: '#e11d48' }]} /></Card>
        <Card title="Branch P&L (cash basis)" pad={false}><DataTable rows={data.pnl} columns={[{ key: 'branch', label: 'Branch' }, { key: 'inflow', label: 'Inflow', align: 'right', render: (r) => pkr(r.inflow, { compact: true }) }, { key: 'outflow', label: 'Outflow', align: 'right', render: (r) => pkr(r.outflow, { compact: true }) }, { key: 'net', label: 'Net', align: 'right', render: (r) => <b className={r.net >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{pkr(r.net, { compact: true })}</b> }]} /></Card>
      </div>
      <Card title="Transaction categorisation (sale · expense · procurement · refund …)" pad={false}><DataTable rows={data.byCategory} columns={[{ key: 'category', label: 'Category', render: (r) => <Badge>{r.category}</Badge> }, { key: 'direction', label: 'Direction', render: (r) => <StatusBadge status={r.direction} /> }, { key: 'total', label: 'Total', align: 'right', render: (r) => pkr(r.total) }]} /></Card>
    </div>
  );
}

function ApprovalsReport({ f }) {
  const { data } = useApi('/reports/approvals', { branch_id: f.branch_id }, { topics: ['approvals'] });
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Requests by type"><Bars data={data.byType} x="request_type" stacked height={260} series={[{ key: 'approved', label: 'Approved', color: '#059669' }, { key: 'rejected', label: 'Rejected', color: '#e11d48' }, { key: 'pending', label: 'Pending', color: '#f59e0b' }]} /></Card>
        <Card title="Decision makers" pad={false}><DataTable rows={data.byDecider} columns={[{ key: 'decider', label: 'Checker' }, { key: 'decisions', label: 'Decisions', align: 'right' }, { key: 'approved', label: 'Approved', align: 'right' }, { key: 'avg_hours', label: 'Avg hours', align: 'right' }]} /></Card>
      </div>
      <Card title="Turnaround & value by type" pad={false}><DataTable rows={data.byType} columns={[{ key: 'request_type', label: 'Type' }, { key: 'total', label: 'Total', align: 'right' }, { key: 'avg_hours', label: 'Avg hours to decide', align: 'right' }, { key: 'amount', label: 'Value', align: 'right', render: (r) => pkr(r.amount, { compact: true }) }]} /></Card>
      <Card title="Recent decisions (approval history)" pad={false}><DataTable dense rows={data.recent} columns={[{ key: 'request_no', label: 'Request' }, { key: 'request_type', label: 'Type' }, { key: 'requested_by_name', label: 'Maker' }, { key: 'decided_by_name', label: 'Checker' }, { key: 'decided_at', label: 'Decided', render: (r) => dt(r.decided_at) }, { key: 'status', label: 'Decision', render: (r) => <StatusBadge status={r.status} /> }, { key: 'decision_note', label: 'Note' }]} /></Card>
    </div>
  );
}

// ======================== SPEED TEST =====================================
const TESTS = [
  { key: 'composite', label: 'Composite index', desc: 'model + branch + status lookup', icon: Zap },
  { key: 'point', label: 'Point lookup', desc: 'VIN search, unique B-tree', icon: Gauge },
  { key: 'timestamp', label: 'Timestamp range', desc: 'received_at last 7 days', icon: Gauge },
  { key: 'single', label: 'Low-selectivity column', desc: 'status (10% of rows) + LIMIT', icon: Gauge },
  { key: 'view', label: 'View vs raw joins', desc: 'vw_inquiry_pipeline', icon: Table2 },
  { key: 'matview', label: 'Materialized view', desc: 'pre-aggregated sales cube', icon: Table2 },
  { key: 'write', label: 'Write overhead', desc: '5,000 inserts with/without indexes', icon: FlaskConical },
];
const INSIGHT = {
  composite: 'The composite B-tree jumps straight to matching (model, branch, status) entries instead of scanning every row — the classic read win.',
  point: 'Unique index on VIN turns a full scan into a single index probe: O(log n) instead of O(n).',
  timestamp: 'Range scans on transaction timestamps are what dashboards and reports do all day — an index keeps them flat as data grows.',
  single: 'Indexes help little when the predicate matches many rows and the query stops early (LIMIT): the planner may scan anyway. Not every column deserves an index.',
  view: 'A plain view is a stored query — PostgreSQL inlines it, so performance ≈ the raw join. Its value is abstraction & security (role-specific columns), not speed.',
  matview: 'A materialized view stores the pre-computed result: reads become a tiny scan. Trade-off: data is as fresh as the last REFRESH.',
  write: 'Every extra index must be updated on INSERT/UPDATE — writes slow down. This is the read-vs-write trade-off for a high-volume booking system.',
};

function SpeedTest() {
  const [run, busy] = useAction();
  const { data: st, reload } = useApi('/benchmark/status');
  const [rows, setRows] = useState(100000);
  const [results, setResults] = useState({});
  const [running, setRunning] = useState(null);
  const [plan, setPlan] = useState(null);
  const exec = async (key) => {
    setRunning(key);
    const r = await run(() => api('/benchmark/run', { method: 'POST', body: { test: key } }));
    if (r) setResults((x) => ({ ...x, [key]: r }));
    setRunning(null); reload(true);
  };
  const all = async () => { for (const t of TESTS) await exec(t.key); };
  const chartData = Object.values(results).filter((r) => r.test !== 'write').map((r) => ({ test: TESTS.find((t) => t.key === r.test)?.label, before: r.variants[0].exec_ms, after: r.variants[1].exec_ms }));
  return (
    <div className="space-y-4">
      <Note>Live <code>EXPLAIN ANALYZE</code> on the running database. Index tests use a synthetic <code>bench_vehicles</code> table (with 4 indexes) and an identical copy <code>bench_vehicles_noidx</code> (no indexes). View tests run on real CRM data.</Note>
      <Card title="1 · Prepare benchmark dataset" actions={st?.prepared && <Badge tone="green">{num(st.rows)} rows ready</Badge>}>
        <div className="flex flex-wrap items-end gap-3">
          <div><div className="text-[12px] font-semibold text-slate-600 mb-1">Rows</div><Select className="w-40" value={rows} onChange={(e) => setRows(+e.target.value)} options={[50000, 100000, 200000, 400000].map((n) => ({ value: n, label: n.toLocaleString() }))} /></div>
          <Button perm="reports.speedtest.prepare" variant="primary" icon={Database} loading={busy && !running} onClick={() => run(() => api('/benchmark/prepare', { method: 'POST', body: { rows } }), (r) => `${num(r.rows)} rows generated in ${r.ms} ms`).then(() => { setResults({}); reload(true); })}>Generate dataset</Button>
          {st?.prepared && <Button icon={Play} loading={!!running} onClick={all}>Run all tests</Button>}
        </div>
      </Card>
      {st?.prepared && (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {TESTS.map((t) => {
            const r = results[t.key];
            return (
              <Card key={t.key} title={t.label} subtitle={t.desc} actions={<Button size="sm" icon={Play} loading={running === t.key} disabled={!!running && running !== t.key} onClick={() => exec(t.key)}>Run</Button>}>
                {!r ? <div className="text-[12.5px] text-slate-400 py-6 text-center">Not run yet</div> : (
                  <div className="space-y-3">
                    {r.variants.map((v, i) => {
                      const max = Math.max(...r.variants.map((x) => x.exec_ms));
                      return (
                        <div key={i}>
                          <div className="flex justify-between text-[12px]"><span className="font-semibold text-slate-700">{v.label}</span><span className="font-mono font-bold">{v.exec_ms.toFixed(3)} ms</span></div>
                          <div className="h-2.5 bg-slate-100 rounded-full mt-1 overflow-hidden"><div className={cx('h-full rounded-full', i === 0 ? 'bg-rose-400' : 'bg-emerald-500')} style={{ width: `${(v.exec_ms / max) * 100}%` }} /></div>
                          <div className="flex justify-between text-[11px] text-slate-400 mt-0.5"><span>{v.node}</span>{v.avg_ms !== undefined && v.text && <span>client latency avg {v.avg_ms} ms · p95 {v.p95_ms}</span>}{v.per_row_us && <span>{v.per_row_us} µs/row</span>}</div>
                          {v.text && <button className="text-[11px] text-brand-600 font-semibold" onClick={() => setPlan(v)}>View plan</button>}
                        </div>
                      );
                    })}
                    <div className={cx('rounded-lg px-3 py-2 text-[12.5px] font-semibold', r.test === 'write' ? 'bg-amber-50 text-amber-800' : r.speedup >= 2 ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-700')}>
                      {r.test === 'write' ? `Indexed inserts are ${r.speedup}× slower` : `${r.speedup}× ${r.speedup >= 1 ? 'faster' : 'slower'} with ${r.test === 'view' ? 'view' : r.test === 'matview' ? 'materialized view' : 'index'}`}
                    </div>
                    <p className="text-[12px] text-slate-500 leading-relaxed">{INSIGHT[r.test]}</p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {chartData.length > 0 && <Card title="Execution time comparison (ms, lower is better)"><Bars data={chartData} x="test" height={280} series={[{ key: 'before', label: 'Baseline (no index / raw)', color: '#fb7185' }, { key: 'after', label: 'Optimised', color: '#10b981' }]} /></Card>}
      {st?.history?.length > 0 && (
        <Card title="Benchmark history" pad={false}>
          <DataTable dense rows={st.history} columns={[{ key: 'created_at', label: 'When', render: (r) => dt(r.created_at) }, { key: 'test_name', label: 'Test' }, { key: 'variant', label: 'Variant' }, { key: 'dataset', label: 'Rows', align: 'right', render: (r) => num(r.dataset) },
            { key: 'exec_ms', label: 'Exec ms', align: 'right', render: (r) => Number(r.exec_ms).toFixed(3) }, { key: 'latency_ms', label: 'Latency ms', align: 'right', render: (r) => Number(r.latency_ms).toFixed(3) }, { key: 'plan_node', label: 'Plan node' }]} />
        </Card>
      )}
      <Modal open={!!plan} onClose={() => setPlan(null)} title={`Query plan · ${plan?.label}`} size="lg">
        {plan && <><pre className="bg-slate-900 text-slate-100 text-[11.5px] rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">{plan.sql}</pre><pre className="mt-3 bg-slate-50 border text-[11.5px] rounded-lg p-3 overflow-x-auto">{plan.text}</pre></>}
      </Modal>
    </div>
  );
}

function DbObjects() {
  const { data } = useApi('/system/objects');
  const [tab, setTab] = useState('triggers');
  const [src, setSrc] = useState(null);
  const show = async (kind, name) => { const r = await api('/system/object-source', { query: { kind, name } }); setSrc({ name, source: r.source }); };
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Engine" value={data.mode === 'postgres' ? 'PostgreSQL' : 'PostgreSQL (embedded)'} icon={Database} />
        <Stat label="Tables" value={data.tables.length} tone="blue" /><Stat label="Triggers" value={data.triggers.length} tone="violet" /><Stat label="Views" value={data.views.length} tone="green" /><Stat label="Indexes" value={data.indexes.length} tone="amber" />
      </div>
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'triggers', label: 'Triggers' }, { value: 'views', label: 'Views' }, { value: 'indexes', label: 'Indexes' }, { value: 'functions', label: 'Functions' }, { value: 'tables', label: 'Tables' }]} />
        {tab === 'triggers' && <DataTable dense rows={data.triggers} onRowClick={(r) => show('function', r.function_name)} columns={[{ key: 'name', label: 'Trigger', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.name}</span> }, { key: 'table_name', label: 'Table' }, { key: 'timing', label: 'Timing', render: (r) => <Badge tone={r.timing === 'BEFORE' ? 'amber' : 'blue'}>{r.timing}</Badge> }, { key: 'events', label: 'Events' }, { key: 'function_name', label: 'Function', render: (r) => <span className="font-mono text-[12px] text-brand-700">{r.function_name}()</span> }]} />}
        {tab === 'views' && <DataTable dense rows={data.views} onRowClick={(r) => show('view', r.name)} columns={[{ key: 'name', label: 'View', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.name}</span> }, { key: 'kind', label: 'Kind', render: (r) => <Badge tone={r.kind === 'VIEW' ? 'green' : 'violet'}>{r.kind}</Badge> }, { key: 'v', label: '', render: () => <Code2 className="h-4 w-4 text-slate-400" /> }]} />}
        {tab === 'indexes' && <DataTable dense rows={data.indexes} columns={[{ key: 'name', label: 'Index', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.name}</span> }, { key: 'table_name', label: 'Table' }, { key: 'indexdef', label: 'Definition', render: (r) => <span className="font-mono text-[11px] text-slate-500">{r.indexdef.replace(/^CREATE (UNIQUE )?INDEX \S+ ON public\./, '')}</span> }]} />}
        {tab === 'functions' && <DataTable dense rows={data.functions} onRowClick={(r) => show('function', r.name)} columns={[{ key: 'name', label: 'Function', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.name}()</span> }, { key: 'returns', label: 'Returns' }]} />}
        {tab === 'tables' && <DataTable dense rows={data.tables} columns={[{ key: 'name', label: 'Table', render: (r) => <span className="font-mono text-[12px] font-semibold">{r.name}</span> }, { key: 'columns', label: 'Columns', align: 'right' }, { key: 'est_rows', label: 'Rows (est.)', align: 'right', render: (r) => num(Math.max(0, r.est_rows)) }, { key: 'bytes', label: 'Size', align: 'right', render: (r) => `${(r.bytes / 1024).toFixed(0)} KB` }]} />}
      </Card>
      <Modal open={!!src} onClose={() => setSrc(null)} title={src?.name} size="xl">
        <pre className="bg-slate-900 text-slate-100 text-[11.5px] rounded-lg p-4 overflow-x-auto max-h-[60vh]">{src?.source || '—'}</pre>
      </Modal>
    </div>
  );
}

export default function Reports() {
  const meta = useMeta();
  const { user } = useAuth();
  const [tab, setTab] = useState('sales');
  const [f, setF] = useState({ from: daysAgo(365), to: today(), branch_id: '', make: '' });
  const tabs = [{ value: 'sales', label: 'Sales', perm: 'reports.sales' }, { value: 'inventory', label: 'Inventory & Ageing', perm: 'reports.inventory' }, { value: 'leads', label: 'Leads & Delivery', perm: 'reports.leads' }, { value: 'financial', label: 'Financial', perm: 'reports.financial' },
    { value: 'approvals', label: 'Approvals', perm: 'reports.approvals' }, { value: 'speed', label: '⚡ Speed Test', perm: 'reports.speedtest' }, { value: 'db', label: 'Database Objects', perm: 'reports.dbobjects' }];
  return (
    <div>
      <PageHeader title="MIS Reports & Speed Test" subtitle="Interactive analytics with drill-down, plus live database performance diagnostics"
        actions={!['speed', 'db'].includes(tab) && <Filters f={f} setF={setF} meta={meta} user={user} showDates={!['inventory', 'approvals'].includes(tab)} />} />
      <div className="bg-white border border-slate-200/80 rounded-xl shadow-card mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} className="border-0" /></div>
      {tab === 'sales' && <SalesReport f={f} setF={setF} />}
      {tab === 'inventory' && <InventoryReport f={f} />}
      {tab === 'leads' && <LeadsReport f={f} />}
      {tab === 'financial' && <FinancialReport f={f} />}
      {tab === 'approvals' && <ApprovalsReport f={f} />}
      {tab === 'speed' && <SpeedTest />}
      {tab === 'db' && <DbObjects />}
    </div>
  );
}
