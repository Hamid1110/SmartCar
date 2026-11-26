import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, UserCog, CarFront, Wrench, Landmark, Receipt, BookOpen, BarChart3, ShieldCheck, Lock, Sparkles,
  ChevronDown, PanelLeftClose, PanelLeftOpen, Search, Bell, Calendar, Calculator, NotebookPen, LogOut, Menu, X, Radio, Database, MapPinned, FileBadge, HelpCircle, Settings2,
} from 'lucide-react';
import { useAuth, useBrand } from '../lib/auth.jsx';
import { HelpContent } from '../pages/help.jsx';
import { api, useApi, useLiveStatus } from '../lib/api.js';
import { cx, IconButton, Modal, Field, Input, Select, Badge, Drawer, Gate } from './ui.jsx';
import { initials, pkr, ago } from '../lib/format.js';

export const NAV = [
  { section: 'Operations' },
  { label: 'Dashboard', icon: LayoutDashboard, to: '/', module: 'dashboard', perm: 'dashboard.view', title: 'Dashboard', sub: 'Operations overview' },
  { label: 'Inquiries & Bookings', icon: Users, module: 'crm', children: [
    { label: 'Inquiries', to: '/crm/inquiries', perm: 'crm.inquiries.view', sub: 'CRM · lead pipeline' },
    { label: 'Pipeline Board', to: '/crm/pipeline', perm: 'crm.pipeline.view', sub: 'CRM · kanban view' },
    { label: 'Bookings (PBO)', to: '/crm/bookings', perm: 'crm.bookings.view', sub: 'CRM · provisional booking orders' },
    { label: 'Test Drives', to: '/crm/test-drives', perm: 'crm.test_drives.view', sub: 'CRM · scheduled drives' },
    { label: 'Customers', to: '/crm/customers', perm: 'crm.customers.view', sub: 'CRM · customer master' },
    { label: 'Payments & Invoices', to: '/crm/payments', perm: 'crm.payments.view', sub: 'CRM · payment records & invoices' },
  ] },
  { label: 'Sales Team', icon: UserCog, module: 'sales_team', children: [
    { label: 'Consultants', to: '/team', perm: 'team.consultants.view', sub: 'Sales team · workload & status' },
    { label: 'Leaderboard', to: '/team/leaderboard', perm: 'team.leaderboard.view', sub: 'Sales team · performance' },
  ] },
  { label: 'Car & Parts Stock', icon: CarFront, module: 'inventory', children: [
    { label: 'Vehicles', to: '/stock/vehicles', perm: 'stock.vehicles.view', sub: 'Inventory · VIN-level stock' },
    { label: 'Live Branch Stock', to: '/stock/live', perm: 'stock.live.view', sub: 'Inventory · real-time matrix' },
    { label: 'Transfers', to: '/stock/transfers', perm: 'stock.transfers.view', sub: 'Inventory · inter-branch movement' },
    { label: 'Spare Parts', to: '/stock/parts', perm: 'stock.parts.view', sub: 'Inventory · OEM parts' },
    { label: 'Accessories', to: '/stock/accessories', perm: 'stock.accessories.view', sub: 'Inventory · add-ons' },
    { label: 'Trade-Ins', to: '/stock/trade-ins', perm: 'stock.tradeins.view', sub: 'Inventory · used car valuations' },
    { label: 'Purchase Orders', to: '/stock/purchase-orders', perm: 'stock.po.view', sub: 'Inventory · procurement' },
    { label: 'Stock Movements', to: '/stock/movements', perm: 'stock.movements.view', sub: 'Inventory · audit of every unit' },
    { label: 'Car Rentals', to: '/stock/rentals', perm: 'rentals.view', sub: 'Inventory · rent out with tracker' },
  ] },
  { label: 'Service Workshop', icon: Wrench, module: 'workshop', children: [
    { label: 'Bay Board', to: '/workshop', perm: 'workshop.board.view', sub: 'Workshop · live bays' },
    { label: 'Job Cards', to: '/workshop/jobs', perm: 'workshop.jobs.view', sub: 'Workshop · repairs & services' },
    { label: 'Mechanics', to: '/workshop/mechanics', perm: 'workshop.mechanics.view', sub: 'Workshop · technicians' },
  ] },
  { label: 'Live Fleet Map', icon: MapPinned, to: '/fleet', module: 'tracking', perm: 'tracking.view', sub: 'Carriers, test drives & trackers' },
  { label: 'Installments & Recovery', icon: Landmark, to: '/recovery', module: 'installments', perm: 'recovery.view', sub: 'Late customers, follow-up & EMI' },
  { label: 'Registration & Docs', icon: FileBadge, to: '/registration', module: 'registration', perm: 'registration.view', sub: 'Excise, taxes & compliance' },
  { label: 'Showroom Expenses', icon: Receipt, to: '/expenses', module: 'expenses', perm: 'expenses.view', sub: 'Kharcha & budgets' },
  { label: 'Accounts & Ledger', icon: BookOpen, to: '/accounts', module: 'accounts', perm: 'accounts.view', sub: 'Payments, invoices & ledger' },
  { label: 'MIS Reports & Speed Test', icon: BarChart3, to: '/reports', module: 'reports', perm: 'reports.view', sub: 'Analytics & DB benchmarks' },
  { section: 'Administration & Tools' },
  { label: 'Settings', icon: Settings2, to: '/settings', module: 'tracking', perm: 'settings.view', sub: 'Tracker devices & branding' },
  { label: 'Approvals Center', icon: ShieldCheck, to: '/approvals', module: 'approvals', perm: 'approvals.view', sub: 'Maker-checker workflow', badge: 'approvals' },
  { label: 'Users, Roles & Security', icon: Lock, to: '/security', module: 'security', sub: 'RBAC, audit & backups' },
  { label: 'Smart Tools', icon: Sparkles, module: 'tools', children: [
    { label: 'Company WhatsApp', to: '/tools/messages', perm: 'tools.messages.view', sub: 'Smart tools · branded messaging' },
    { label: 'Campaigns', to: '/tools/campaigns', perm: 'tools.campaigns.view', sub: 'Smart tools · advertiser' },
    { label: 'Daily Log', to: '/tools/daily-log', perm: 'tools.dailylog.view', sub: 'Smart tools · personal book' },
    { label: 'AI Assistant', to: '/tools/assistant', perm: 'tools.assistant.view', sub: 'Smart tools · ask the MIS' },
  ] },
  { label: 'Help & Glossary', icon: HelpCircle, to: '/help', module: 'tools', perm: 'help.view', sub: 'Colour legend & key terms' },
];

function flat() {
  const out = [];
  for (const n of NAV) {
    if (n.children) n.children.forEach((c) => out.push({ ...c, parent: n.label }));
    else if (n.to) out.push(n);
  }
  return out;
}
const FLAT = flat();

function Sidebar({ collapsed, mobileOpen, onClose, pending }) {
  const { can, dbMode } = useAuth();
  const brand = useBrand();
  const loc = useLocation();
  const live = useLiveStatus();
  const [open, setOpen] = useState(() => Object.fromEntries(NAV.filter((n) => n.children).map((n) => [n.label, n.children.some((c) => loc.pathname.startsWith(c.to) && c.to !== '/')])));
  useEffect(() => {
    const p = NAV.find((n) => n.children?.some((c) => (c.to === loc.pathname) || (c.to !== '/' && loc.pathname.startsWith(c.to + '/'))));
    if (p) setOpen((o) => ({ ...o, [p.label]: true }));
  }, [loc.pathname]);

  const show = (n) => can(n.module) && (!n.perm || can(n.perm)) && (!n.children || n.children.some((c) => !c.perm || can(c.perm)));
  const visible = NAV.map((n) => (n.children ? { ...n, children: n.children.filter((c) => !c.perm || can(c.perm)) } : n)).filter((n, i) => {
    if (n.section) {
      const rest = NAV.slice(i + 1);
      const end = rest.findIndex((x) => x.section);
      return (end === -1 ? rest : rest.slice(0, end)).some(show);
    }
    return show(n);
  });

  const item = 'group flex items-center gap-3 rounded-lg px-2.5 h-10 text-[13.5px] font-medium transition-colors';
  return (
    <>
      {mobileOpen && <div className="fixed inset-0 bg-slate-900/50 z-30 lg:hidden" onClick={onClose} />}
      <aside className={cx('fixed lg:sticky top-0 z-40 h-screen bg-navy-900 text-slate-300 flex flex-col transition-all duration-200 shrink-0',
        collapsed ? 'w-[72px]' : 'w-[248px]', mobileOpen ? 'left-0' : '-left-[260px] lg:left-0')}>
        <div className="h-[72px] flex items-center gap-3 px-4 border-b border-white/5 shrink-0">
          {brand.logo_data ? <img src={brand.logo_data} alt="" className="h-9 w-9 rounded-lg object-cover bg-white shrink-0" />
            : <div className="h-9 w-9 rounded-lg bg-brand-600 flex items-center justify-center text-white font-extrabold text-[13px] shrink-0">{brand.logo_text || 'SC'}</div>}
          {!collapsed && <div className="leading-tight min-w-0"><div className="text-white font-extrabold text-[15px] tracking-wide truncate">{brand.short_name || 'SMART CAR'}</div><div className="text-[10px] font-bold tracking-[0.18em] text-brand-500">ERP SYSTEM</div></div>}
          <button onClick={onClose} className="ml-auto lg:hidden text-slate-400"><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5 sidebar-scroll">
          {visible.map((n, i) => {
            if (n.section) return collapsed ? <div key={i} className="h-px bg-white/5 my-3" /> : <div key={i} className="px-2.5 pt-4 pb-1.5 text-[10.5px] font-bold tracking-[0.14em] text-slate-500 uppercase">{n.section}</div>;
            if (!n.children) {
              return (
                <NavLink key={n.label} to={n.to} end={n.to === '/'} onClick={onClose} title={collapsed ? n.label : undefined}
                  className={({ isActive }) => cx(item, isActive ? 'bg-white/[0.06] text-white' : 'hover:bg-white/[0.04] hover:text-white')}>
                  {({ isActive }) => (<>
                    <span className={cx('h-8 w-8 rounded-lg flex items-center justify-center shrink-0 -ml-1', isActive ? 'bg-brand-600 text-white' : 'text-slate-400 group-hover:text-slate-200')}><n.icon className="h-[17px] w-[17px]" /></span>
                    {!collapsed && <span className="truncate">{n.label}</span>}
                    {!collapsed && n.badge === 'approvals' && pending > 0 && <span className="ml-auto text-[10px] font-bold bg-amber-500 text-white rounded-full px-1.5 py-0.5">{pending}</span>}
                  </>)}
                </NavLink>
              );
            }
            const active = n.children.some((c) => loc.pathname === c.to || loc.pathname.startsWith(c.to + '/'));
            return (
              <div key={n.label}>
                <button onClick={() => setOpen((o) => ({ ...o, [n.label]: !o[n.label] }))} title={collapsed ? n.label : undefined}
                  className={cx(item, 'w-full', active ? 'text-white' : 'hover:bg-white/[0.04] hover:text-white')}>
                  <span className={cx('h-8 w-8 rounded-lg flex items-center justify-center shrink-0 -ml-1', active ? 'bg-brand-600 text-white' : 'text-slate-400 group-hover:text-slate-200')}><n.icon className="h-[17px] w-[17px]" /></span>
                  {!collapsed && <><span className="truncate">{n.label}</span><ChevronDown className={cx('h-4 w-4 ml-auto text-slate-500 transition-transform', open[n.label] && 'rotate-180')} /></>}
                </button>
                {open[n.label] && !collapsed && (
                  <div className="ml-[22px] pl-4 border-l border-white/10 my-1 space-y-0.5">
                    {n.children.map((c) => (
                      <NavLink key={c.to} to={c.to} end onClick={onClose}
                        className={({ isActive }) => cx('block rounded-md px-2.5 py-1.5 text-[13px]', isActive ? 'text-white bg-white/[0.06] font-semibold' : 'text-slate-400 hover:text-white')}>
                        {c.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="p-3 shrink-0">
          <div className={cx('rounded-xl bg-white/[0.05] px-3 py-2.5', collapsed && 'px-2')}>
            <div className="flex items-center gap-2 text-[12px] font-semibold text-white">
              <span className={cx('h-2 w-2 rounded-full', live ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400')} />
              {!collapsed && <>{live ? 'Live sync' : 'Reconnecting…'}</>}
            </div>
            {!collapsed && <div className="text-[10.5px] text-slate-400 mt-0.5 flex items-center gap-1"><Database className="h-3 w-3" />{dbMode === 'postgres' ? 'PostgreSQL server' : 'Embedded PostgreSQL'} · real-time</div>}
          </div>
        </div>
      </aside>
    </>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useRef();
  useEffect(() => {
    const k = (e) => { if (e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); ref.current?.focus(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    if (q.length < 2) return setRes([]);
    const t = setTimeout(() => api('/search', { query: { q } }).then((r) => setRes(r.results)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="relative hidden md:block">
      <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder="Search…" className="h-9 w-[230px] rounded-lg border border-slate-200 bg-white pl-9 pr-16 text-[13px] focus:outline-none focus:ring-2 focus:ring-brand-500/30" />
      <span className="absolute right-2 top-1/2 -translate-y-1/2 flex gap-1"><kbd className="text-[10px] border border-slate-200 rounded px-1 text-slate-400">Alt</kbd><kbd className="text-[10px] border border-slate-200 rounded px-1 text-slate-400">S</kbd></span>
      {open && q.length >= 2 && (
        <div className="absolute top-11 right-0 w-[380px] bg-white border border-slate-200 rounded-xl shadow-xl z-50 py-1 max-h-96 overflow-y-auto">
          {!res.length && <div className="px-3 py-4 text-[12.5px] text-slate-400">No matches for “{q}”</div>}
          {res.map((r, i) => (
            <button key={i} onMouseDown={() => { nav(r.link); setQ(''); }} className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-3">
              <Badge tone="blue">{r.type}</Badge><div className="min-w-0"><div className="text-[13px] font-semibold text-slate-800 truncate">{r.title}</div><div className="text-[11.5px] text-slate-500 truncate">{r.subtitle}</div></div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertsMenu() {
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi('/alerts', { unread: 1 }, { topics: ['alerts', 'approvals', 'stock', 'workshop', 'expenses'] });
  const read = async (id) => { await api(`/alerts/${id}/read`, { method: 'POST' }); reload(true); };
  const all = async () => { await api('/alerts/read-all', { method: 'POST' }); reload(true); };
  return (
    <div className="relative">
      <IconButton icon={Bell} badge={data?.unread} onClick={() => setOpen((o) => !o)} />
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 w-[380px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-xl z-50">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100"><span className="text-[13px] font-bold">Alerts</span><button onClick={all} className="text-[12px] text-brand-600 font-semibold">Mark all read</button></div>
            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
              {!data?.rows?.length && <div className="p-6 text-center text-[12.5px] text-slate-400">All caught up</div>}
              {data?.rows?.slice(0, 40).map((a) => (
                <div key={a.id} className="px-4 py-2.5 flex gap-3 hover:bg-slate-50">
                  <span className={cx('mt-1.5 h-2 w-2 rounded-full shrink-0', a.severity === 'Critical' ? 'bg-rose-500' : a.severity === 'Warning' ? 'bg-amber-500' : 'bg-brand-500')} />
                  <div className="min-w-0 flex-1"><div className="text-[12.5px] font-semibold text-slate-800">{a.title}</div><div className="text-[11.5px] text-slate-500 line-clamp-2">{a.message}</div><div className="text-[10.5px] text-slate-400 mt-0.5">{a.alert_type} · {ago(a.created_at)}</div></div>
                  <button onClick={() => read(a.id)} className="text-[11px] text-slate-400 hover:text-slate-700 self-start">✓</button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function EmiCalculator({ open, onClose }) {
  const { models, banks } = useAuthMeta();
  const [m, setM] = useState('');
  const [price, setPrice] = useState(6849000);
  const [down, setDown] = useState(30);
  const [rate, setRate] = useState(17);
  const [years, setYears] = useState(5);
  const principal = price * (1 - down / 100);
  const r = rate / 1200, n = years * 12;
  const emi = r ? (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : principal / n;
  return (
    <Modal open={open} onClose={onClose} title="Car Financing / EMI Calculator" subtitle="Bank leasing (Ijarah / conventional) estimate — KIBOR + spread" size="md">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Model" className="col-span-2"><Select value={m} onChange={(e) => { setM(e.target.value); const x = models.find((k) => String(k.id) === e.target.value); if (x) setPrice(x.base_price); }} placeholder="Custom price" options={models.map((x) => ({ value: x.id, label: `${x.make} ${x.model} ${x.variant}` }))} /></Field>
        <Field label="Vehicle price (PKR)"><Input type="number" value={price} onChange={(e) => setPrice(+e.target.value)} /></Field>
        <Field label="Down payment %"><Input type="number" value={down} min={10} max={90} onChange={(e) => setDown(+e.target.value)} /></Field>
        <Field label="Annual rate % (KIBOR+spread)"><Input type="number" value={rate} step="0.25" onChange={(e) => setRate(+e.target.value)} /></Field>
        <Field label="Tenure (years)"><Select value={years} onChange={(e) => setYears(+e.target.value)} options={[1, 2, 3, 4, 5, 6, 7].map((y) => ({ value: y, label: `${y} year${y > 1 ? 's' : ''}` }))} /></Field>
      </div>
      <div className="mt-4 rounded-xl bg-tint-blue p-4 grid grid-cols-3 gap-3 text-center">
        <div><div className="text-[11px] uppercase font-bold text-slate-500">Down payment</div><div className="text-[16px] font-bold">{pkr(price * down / 100)}</div></div>
        <div><div className="text-[11px] uppercase font-bold text-slate-500">Monthly EMI</div><div className="text-[20px] font-extrabold text-brand-700">{pkr(emi)}</div></div>
        <div><div className="text-[11px] uppercase font-bold text-slate-500">Total markup</div><div className="text-[16px] font-bold">{pkr(emi * n - principal)}</div></div>
      </div>
      <p className="text-[11px] text-slate-400 mt-3">Partner banks: {banks.join(' · ')}</p>
    </Modal>
  );
}
function useAuthMeta() { const { meta } = useAuth(); return meta || { models: [], banks: [] }; }

function QuickNote({ open, onClose }) {
  const [t, setT] = useState(''); const [b, setB] = useState(''); const [tag, setTag] = useState('General'); const [saving, setSaving] = useState(false);
  const save = async () => { setSaving(true); try { await api('/daily-logs', { method: 'POST', body: { title: t, body: b, tag } }); setT(''); setB(''); onClose(); } finally { setSaving(false); } };
  return (
    <Modal open={open} onClose={onClose} title="Quick note → Daily Log" size="sm"
      footer={<><button className="h-9 px-3 rounded-lg border text-[13px] font-semibold" onClick={onClose}>Cancel</button><button disabled={!t || saving} onClick={save} className="h-9 px-3 rounded-lg bg-brand-600 text-white text-[13px] font-semibold disabled:opacity-50">Save note</button></>}>
      <div className="space-y-3">
        <Field label="Title"><Input value={t} onChange={(e) => setT(e.target.value)} placeholder="e.g. VIP client visiting at 4pm" /></Field>
        <Field label="Tag"><Select value={tag} onChange={(e) => setTag(e.target.value)} options={['General', 'Handover', 'VIP Client', 'Issue', 'Reminder']} /></Field>
        <Field label="Details"><textarea value={b} onChange={(e) => setB(e.target.value)} className="w-full min-h-[90px] rounded-lg border border-slate-200 px-3 py-2 text-[13px]" /></Field>
      </div>
    </Modal>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);
  const [calc, setCalc] = useState(false);
  const [note, setNote] = useState(false);
  const [help, setHelp] = useState(false);
  const brand = useBrand();
  const { data: apr } = useApi('/approvals', { status: 'Pending', pageSize: 1 }, { topics: ['approvals'] });
  const current = useMemo(() => FLAT.filter((f) => f.to === loc.pathname || (f.to !== '/' && loc.pathname.startsWith(f.to + '/'))).sort((a, b) => b.to.length - a.to.length)[0] || FLAT[0], [loc.pathname]);
  useEffect(() => { document.title = `${current.label} · ${brand.short_name ? brand.short_name.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()) : 'Smart Car'} ERP`; }, [current, brand.short_name]);
  const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <div className="flex min-h-screen bg-[#f6f7f9]">
      <Sidebar collapsed={collapsed} mobileOpen={mobile} onClose={() => setMobile(false)} pending={apr?.total || 0} />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[72px] bg-white border-b border-slate-200 flex items-center gap-3 px-4 lg:px-6 sticky top-0 z-20">
          <button className="lg:hidden h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200" onClick={() => setMobile(true)}><Menu className="h-4 w-4" /></button>
          <button className="hidden lg:flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100" onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
          </button>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-slate-900 truncate">{current.parent ? current.label : current.title || current.label}</div>
            <div className="text-[10.5px] font-semibold tracking-[0.12em] uppercase text-slate-400 truncate">{current.sub}</div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Gate f="topbar.search"><GlobalSearch /></Gate>
            <IconButton icon={HelpCircle} perm="topbar.help" title="Help, colour legend & glossary" onClick={() => setHelp(true)} className="hidden sm:inline-flex" />
            <IconButton icon={NotebookPen} perm="topbar.quick_note" title="Quick note" onClick={() => setNote(true)} className="hidden sm:inline-flex" />
            <IconButton icon={Calculator} perm="topbar.emi_calc" title="EMI calculator" onClick={() => setCalc(true)} className="hidden sm:inline-flex" />
            <div className="hidden md:flex h-9 items-center gap-2 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700"><Calendar className="h-4 w-4 text-slate-400" />{todayStr}</div>
            <Gate f="topbar.alerts"><AlertsMenu /></Gate>
            <div className="relative">
              <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2.5 pl-1 pr-1.5 h-10 rounded-lg hover:bg-slate-50">
                <span className="h-9 w-9 rounded-lg bg-brand-600 text-white text-[12px] font-bold flex items-center justify-center">{initials(user.full_name)}</span>
                <span className="hidden sm:block text-left leading-tight"><span className="block text-[13px] font-bold text-slate-800">{user.full_name}</span><span className="block text-[11px] text-slate-500">{user.role_name}</span></span>
                <ChevronDown className="h-4 w-4 text-slate-400 hidden sm:block" />
              </button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                  <div className="absolute right-0 top-12 w-64 bg-white border border-slate-200 rounded-xl shadow-xl z-50 p-1.5">
                    <div className="px-3 py-2"><div className="text-[13px] font-bold">{user.full_name}</div><div className="text-[11.5px] text-slate-500">{user.email}</div>
                      <div className="mt-1.5 flex gap-1.5 flex-wrap"><Badge tone="blue">{user.role_name}</Badge><Badge>{user.branch_name || 'All branches (HQ)'}</Badge></div></div>
                    <div className="h-px bg-slate-100 my-1" />
                    <button onClick={logout} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-rose-600 hover:bg-rose-50 rounded-lg"><LogOut className="h-4 w-4" />Sign out</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-7 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
      <EmiCalculator open={calc} onClose={() => setCalc(false)} />
      <QuickNote open={note} onClose={() => setNote(false)} />
      <Drawer open={help} onClose={() => setHelp(false)} title="Help · colour legend & glossary" subtitle="What the colours and words in this system mean" width="max-w-xl"><HelpContent compact /></Drawer>
    </div>
  );
}
