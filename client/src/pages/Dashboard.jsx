import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserPlus, Receipt, CarFront, Users, Wallet, Gauge, Wrench, AlertTriangle, Maximize2, ChevronLeft, ChevronRight, Radio, ShieldCheck, Calendar, Trophy } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { pkr, num, ago, dt } from '../lib/format.js';
import { PageHeader, Button, KpiHero, Card, Tabs, StatusBadge, Badge, Loading, Select, cx, Empty, Progress, When, Money, Term } from '../components/ui.jsx';
import { TrendArea, Bars, Donut } from '../components/charts.jsx';
import { NewInquiryModal } from './crm.jsx';
import { NewExpenseModal } from './finance.jsx';

const STATUS_COLORS = { New: '#2563eb', Contacted: '#0891b2', 'Test Drive': '#7c3aed', Negotiation: '#f59e0b', Booked: '#4f46e5', Delivered: '#059669', Lost: '#94a3b8' };

export default function Dashboard() {
  const { user, can } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const [branch, setBranch] = useState('');
  const [tab, setTab] = useState('trend');
  const [full, setFull] = useState(false);
  const [newInq, setNewInq] = useState(false);
  const [newExp, setNewExp] = useState(false);
  const { data, loading } = useApi('/dashboard', { branch_id: branch }, { topics: ['dashboard', 'crm', 'stock', 'workshop', 'accounts', 'approvals'] });
  if (!data) return <Loading />;
  const k = data.kpi, m = data.money;
  const pipeline = ['New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked', 'Delivered', 'Lost'].map((s) => ({ status: s, count: Number(data.pipeline.find((p) => p.status === s)?.count || 0) }));
  const tabs = [
    { value: 'trend', label: 'Inquiries & Bookings', perm: 'dashboard.chart.trend' }, { value: 'cash', label: 'Cash Flow', perm: 'dashboard.chart.cash' }, { value: 'pipeline', label: 'Pipeline', perm: 'dashboard.chart.pipeline' },
    { value: 'stock', label: 'Live Stock', perm: 'dashboard.chart.stock' }, { value: 'models', label: 'Top Models', perm: 'dashboard.chart.models' }, { value: 'sources', label: 'Lead Sources', perm: 'dashboard.chart.sources' },
  ].filter((t) => can(t.perm));
  const activeTab = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;
  const idx = tabs.findIndex((t) => t.value === activeTab);
  const isSales = user.role_code === 'sales';

  const panels = [
    { perm: 'dashboard.kpi.inquiries', label: isSales ? 'My Leads Today' : 'Inquiries Today', icon: Users, tint: 'green', value: num(k.inquiries_today),
      sub: `${k.inquiries_yesterday} yesterday · ${k.new_leads} awaiting first contact`,
      rows: [{ dot: '#e11d48', label: 'Hot leads open', value: num(k.hot_leads) }, { dot: '#2563eb', label: 'Active bookings', value: num(k.active_bookings) }, { dot: '#f59e0b', label: 'Overdue deliveries', value: num(k.overdue_deliveries), tone: k.overdue_deliveries ? 'red' : undefined }] },
    { perm: 'dashboard.kpi.money', label: 'Money Today', icon: Wallet, tint: 'sand', value: pkr(m.net >= 0 ? m.net : m.net, { compact: true }), sub: 'collected (advances + sales + installments + service)',
      rows: [{ dot: '#059669', label: 'Advances', value: pkr(m.advances, { compact: true }) }, { dot: '#2563eb', label: 'Sales & lease', value: pkr(m.sales, { compact: true }) },
        { dot: '#7c3aed', label: 'Installments + service', value: pkr(Number(m.installments) + Number(m.service), { compact: true }) }, { dot: '#e11d48', label: 'Kharcha out', value: pkr(m.outflow, { compact: true }) },
        { label: 'Net today', value: `${m.net >= 0 ? '+' : ''}${pkr(m.net, { compact: true })}`, total: true, tone: m.net >= 0 ? 'green' : 'red' }] },
    { perm: 'dashboard.kpi.stock', label: 'Showroom Stock', icon: CarFront, tint: 'blue', value: num(k.available_vehicles), sub: 'vehicles ready to sell',
      rows: [{ dot: '#f59e0b', label: 'Reserved (PBO)', value: num(k.reserved_vehicles) }, { dot: '#7c3aed', label: 'In transit', value: num(k.in_transit) }, { dot: '#e11d48', label: 'Low-stock parts', value: num(k.low_stock_parts), tone: k.low_stock_parts ? 'red' : undefined }] },
    { perm: 'dashboard.kpi.workshop', label: 'Workshop Now', icon: Wrench, tint: 'rose', value: `${k.occupied_bays}/${k.total_bays}`, sub: 'service bays occupied',
      rows: [{ dot: '#059669', label: 'Free bays', value: num(k.free_bays) }, { dot: '#f59e0b', label: 'Queued jobs', value: num(k.queued_jobs) }, { dot: '#e11d48', label: 'Overdue jobs', value: num(k.overdue_jobs), tone: k.overdue_jobs ? 'red' : undefined }],
      progress: k.total_bays ? (k.occupied_bays / k.total_bays) * 100 : 0 },
  ];

  const chart = (
    <div className={cx(full ? 'h-[70vh]' : '')}>
      {activeTab === 'trend' && <TrendArea data={data.trend} x="day" height={full ? 560 : 300} series={[{ key: 'inquiries', label: 'Inquiries', color: '#2563eb' }, { key: 'bookings', label: 'Bookings', color: '#f59e0b' }, { key: 'deliveries', label: 'Deliveries', color: '#059669' }]} />}
      {activeTab === 'cash' && <Bars data={data.cashflow} x="month" isMoney height={full ? 560 : 300} series={[{ key: 'inflow', label: 'Inflow', color: '#059669' }, { key: 'outflow', label: 'Outflow', color: '#e11d48' }]} />}
      {activeTab === 'pipeline' && <div className="p-2"><Bars data={pipeline} x="status" height={full ? 560 : 300} series={[{ key: 'count', label: 'Inquiries (90 days)', color: '#2563eb' }]} onClick={() => nav('/crm/pipeline')} /></div>}
      {activeTab === 'stock' && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3 p-1">
          {data.branchStock.map((b) => (
            <div key={b.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-500"><Radio className="h-3.5 w-3.5 text-emerald-500 animate-pulse" />{b.city}</div>
              <div className="text-[13.5px] font-bold text-slate-800 mt-0.5">{b.name}</div>
              <div className="text-[30px] font-extrabold text-slate-900 mt-2">{b.new_available}<span className="text-[13px] font-semibold text-slate-400 ml-1">new ready</span></div>
              <div className="mt-2 space-y-1 text-[12px] text-slate-600">
                <div className="flex justify-between"><span>Used / trade-in</span><b>{b.used_available}</b></div>
                <div className="flex justify-between"><span>Reserved (PBO)</span><b>{b.reserved}</b></div>
                <div className="flex justify-between"><span>Ready for delivery</span><b>{b.ready_for_delivery}</b></div>
              </div>
            </div>
          ))}
        </div>
      )}
      {activeTab === 'models' && (data.topModels.length ? <Bars data={data.topModels} x="model" horizontal height={full ? 560 : 300} series={[{ key: 'bookings', label: 'Bookings (30 days)', color: '#2563eb' }]} /> : <Empty />)}
      {activeTab === 'sources' && <div className="max-w-2xl p-2"><Donut data={data.sources.map((s) => ({ ...s, count: Number(s.count) }))} nameKey="source" valueKey="count" height={full ? 360 : 250} /></div>}
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" subtitle={isSales ? `Your sales desk · ${user.branch_name}` : 'Overview of daily operations and financials'}
        actions={<>
          {!user.branch_id && can('dashboard.branch_filter') && <Select value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" className="w-52" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />}
          <Button perm="dashboard.btn.new_inquiry" icon={UserPlus} onClick={() => setNewInq(true)}>New Inquiry</Button>
          <Button perm="dashboard.btn.add_expense" icon={Receipt} onClick={() => setNewExp(true)}>Add Expense</Button>
          <Button perm="dashboard.btn.new_job" icon={Wrench} variant={can('dashboard.btn.book_vehicle') ? 'outline' : 'primary'} onClick={() => nav('/workshop/jobs?new=1')}>New Job Card</Button>
          <Button perm="dashboard.btn.book_vehicle" variant="primary" icon={CarFront} onClick={() => nav('/crm/bookings?new=1')}>Book Vehicle</Button>
        </>} />

      <div className={cx(loading && 'opacity-70 transition-opacity')}><KpiHero panels={panels} /></div>

      <div className={cx('bg-white border border-slate-200/80 rounded-xl shadow-card', full && 'fixed inset-4 z-50 overflow-auto')}>
        <Tabs tabs={tabs} value={activeTab} onChange={setTab} right={<>
          <button className="h-8 w-8 rounded-md border border-slate-200 flex items-center justify-center disabled:opacity-40" disabled={idx <= 0} onClick={() => setTab(tabs[idx - 1].value)}><ChevronLeft className="h-4 w-4" /></button>
          <button className="h-8 w-8 rounded-md border border-slate-200 flex items-center justify-center disabled:opacity-40" disabled={idx >= tabs.length - 1} onClick={() => setTab(tabs[idx + 1].value)}><ChevronRight className="h-4 w-4" /></button>
          <Button size="sm" icon={Maximize2} onClick={() => setFull((f) => !f)}>{full ? 'Exit' : 'Fullscreen'}</Button>
        </>} />
        <div className="px-4 pt-2 pb-1 text-[12px] font-semibold text-slate-500">
          {{ trend: '30-day activity trend', cash: '6-month inflow vs outflow (ledger)', pipeline: 'Lead funnel – last 90 days (click to open board)', stock: 'Real-time ready-for-delivery stock by showroom', models: 'Most booked models – last 30 days', sources: 'Where leads come from – last 30 days' }[activeTab]}
        </div>
        <div className="p-3 pt-0">{chart}</div>
      </div>
      {full && <div className="fixed inset-0 bg-slate-900/40 z-40" onClick={() => setFull(false)} />}

      <div className="grid xl:grid-cols-3 gap-5">
        <Card perm="dashboard.alerts" title="Action alerts" subtitle="Escalations raised by database triggers" className="xl:col-span-1" pad={false}
          actions={k.pending_approvals > 0 && can('approvals') && <Button size="sm" icon={ShieldCheck} onClick={() => nav('/approvals')}>{k.pending_approvals} approvals</Button>}>
          <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
            {!data.alerts.length && <Empty text="No open alerts" />}
            {data.alerts.map((a) => (
              <div key={a.id} className="px-4 py-2.5 flex gap-3">
                <AlertTriangle className={cx('h-4 w-4 mt-0.5 shrink-0', a.severity === 'Critical' ? 'text-rose-500' : a.severity === 'Warning' ? 'text-amber-500' : 'text-brand-500')} />
                <div className="min-w-0"><div className="text-[12.5px] font-semibold text-slate-800">{a.title}</div><div className="text-[11.5px] text-slate-500 truncate">{a.message}</div><div className="text-[10.5px] text-slate-400 flex items-center gap-1.5">{a.alert_type} · <When d={a.created_at} date={false} /></div></div>
              </div>
            ))}
          </div>
        </Card>

        <Card perm="dashboard.recent" title={isSales ? 'My latest leads' : 'Latest inquiries'} subtitle="Live — updates as leads arrive" className="xl:col-span-2" pad={false}
          actions={<Button size="sm" onClick={() => nav('/crm/inquiries')}>View all</Button>}>
          <div className="divide-y divide-slate-100">
            {data.recent.map((r) => (
              <button key={r.id} onClick={() => nav(`/crm/inquiries?open=${r.id}`)} className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-slate-50 text-left">
                <div className="h-9 w-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-[11px] font-bold shrink-0">{r.inquiry_type.slice(0, 2).toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-slate-800 truncate">{r.customer_name} <span className="text-slate-400 font-normal">· {r.make ? `${r.make} ${r.model}` : r.inquiry_type}</span></div>
                  <div className="text-[11.5px] text-slate-500 truncate">{r.inquiry_no} · {r.branch_name} · {r.consultant_name || 'Unassigned'}</div>
                </div>
                <StatusBadge status={r.priority} />
                <StatusBadge status={r.status} />
                <span className="w-28 text-right"><When d={r.created_at} date={false} /></span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {data.me && can('dashboard.performance') && (
        <div className="grid lg:grid-cols-3 gap-5">
          <Card title="My performance" subtitle="Commission is earned on delivery">
            <div className="grid grid-cols-2 gap-4">
              <div><div className="text-[11px] uppercase font-bold text-slate-400">Bookings this month</div><div className="text-2xl font-extrabold">{data.me.bookings_this_month}<span className="text-sm text-slate-400 font-semibold"> / {data.me.monthly_target}</span></div>
                <Progress className="mt-2" value={(data.me.bookings_this_month / data.me.monthly_target) * 100} tone="green" /></div>
              <div><div className="text-[11px] uppercase font-bold text-slate-400">Commission earned</div><div className="text-2xl font-extrabold">{pkr(data.me.commission_earned, { compact: true })}</div></div>
              <div><div className="text-[11px] uppercase font-bold text-slate-400">Active leads</div><div className="text-lg font-bold">{data.me.active_leads}</div></div>
              <div><div className="text-[11px] uppercase font-bold text-slate-400">Avg. response</div><div className="text-lg font-bold">{data.me.avg_response_min ?? '—'} min</div></div>
            </div>
          </Card>
          <Card title="Upcoming test drives" className="lg:col-span-2" pad={false}>
            {!data.me.upcoming.length ? <Empty text="No test drives scheduled" icon={Calendar} /> : (
              <div className="divide-y divide-slate-100">{data.me.upcoming.map((t) => (
                <div key={t.id} className="px-4 py-2.5 flex items-center gap-3 text-[13px]"><Calendar className="h-4 w-4 text-violet-500" /><b>{t.customer_name}</b><span className="text-slate-500">{t.make} {t.model}</span><span className="ml-auto text-slate-600">{dt(t.scheduled_at)}</span></div>
              ))}</div>
            )}
          </Card>
        </div>
      )}

      <NewInquiryModal open={newInq} onClose={() => setNewInq(false)} />
      <NewExpenseModal open={newExp} onClose={() => setNewExp(false)} />
    </div>
  );
}
