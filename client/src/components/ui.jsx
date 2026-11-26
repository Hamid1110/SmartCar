import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X, Loader2, ChevronLeft, ChevronRight, Search, Inbox, AlertTriangle, CheckCircle2, Info, ArrowUpDown, Download, ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { useCan } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { GLOSSARY } from '../lib/glossary.js';

export const cx = (...a) => a.filter(Boolean).join(' ');

// ---------------- Buttons ------------------------------------------------
const BTN = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 border border-brand-600 shadow-sm',
  outline: 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300',
  ghost: 'bg-transparent text-slate-600 hover:bg-slate-100 border border-transparent',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 border border-rose-600',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 border border-emerald-600',
  dark: 'bg-slate-900 text-white hover:bg-slate-800 border border-slate-900',
};
export function Button({ variant = 'outline', size = 'md', icon: Icon, loading, className, children, perm, ...p }) {
  const can = useCan();
  if (perm && !can(perm)) return null;
  const sz = size === 'sm' ? 'h-8 px-2.5 text-xs gap-1.5' : size === 'xs' ? 'h-7 px-2 text-[11px] gap-1' : 'h-9 px-3.5 text-[13px] gap-2';
  return (
    <button {...p} disabled={p.disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap', sz, BTN[variant], className)}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} /> : null}
      {children}
    </button>
  );
}
export function IconButton({ icon: Icon, className, badge, perm, ...p }) {
  const can = useCan();
  if (perm && !can(perm)) return null;
  return (
    <button {...p} className={cx('relative h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50', className)}>
      <Icon className="h-4 w-4" />
      {badge ? <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">{badge > 99 ? '99+' : badge}</span> : null}
    </button>
  );
}

// ---------------- Layout pieces -----------------------------------------
export function PageHeader({ title, subtitle, actions, children }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between mb-5">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="text-[14px] text-slate-500 mt-0.5">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function Card({ className, children, title, subtitle, actions, pad = true, perm }) {
  const can = useCan();
  if (perm && !can(perm)) return null;
  return (
    <div className={cx('bg-white border border-slate-200/80 rounded-xl shadow-card', className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5 border-b border-slate-100">
          <div className="min-w-0">
            {title && <h3 className="text-[14px] font-semibold text-slate-800 truncate">{title}</h3>}
            {subtitle && <p className="text-[12px] text-slate-500 truncate">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </div>
  );
}

// KPI hero — the 4 tinted panels from the National Bricks dashboard
const TINT = { green: 'bg-tint-green', sand: 'bg-tint-sand', blue: 'bg-tint-blue', rose: 'bg-tint-rose' };
const TINT_ICON = { green: 'text-emerald-600', sand: 'text-emerald-700', blue: 'text-brand-600', rose: 'text-rose-500' };
export function KpiHero({ panels: all }) {
  const can = useCan();
  const panels = all.filter((p) => !p.perm || can(p.perm));
  if (!panels.length) return null;
  return (
    <div className={cx('rounded-2xl overflow-hidden border border-slate-200/70 grid grid-cols-1 sm:grid-cols-2', panels.length >= 4 ? 'xl:grid-cols-4' : panels.length === 3 ? 'xl:grid-cols-3' : '')}>
      {panels.map((p, i) => (
        <div key={i} className={cx('p-5 min-h-[178px] flex flex-col', TINT[p.tint || 'green'])}>
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            {p.icon && <p.icon className={cx('h-4 w-4', TINT_ICON[p.tint || 'green'])} />} {p.label}
          </div>
          <div className="mt-3 text-[30px] leading-none font-extrabold text-slate-900 tracking-tight">{p.value}</div>
          {p.sub && <div className="text-[12.5px] text-slate-600 mt-2">{p.sub}</div>}
          {p.rows && (
            <div className="mt-3 space-y-1.5 text-[12px]">
              {p.rows.map((r, k) => (
                <div key={k} className={cx('flex items-center justify-between', r.total && 'border-t border-slate-400/30 pt-1.5 font-semibold')}>
                  <span className="flex items-center gap-2 text-slate-700">{r.dot && <span className="h-2 w-2 rounded-full" style={{ background: r.dot }} />}{r.label}</span>
                  <span className={cx('font-semibold', r.tone === 'green' ? 'text-emerald-700' : r.tone === 'red' ? 'text-rose-600' : 'text-slate-800')}>{r.value}</span>
                </div>
              ))}
            </div>
          )}
          {p.progress !== undefined && (
            <div className="mt-auto pt-3">
              <div className="h-1.5 rounded-full bg-white/70 overflow-hidden"><div className="h-full rounded-full bg-slate-700/70" style={{ width: `${Math.min(100, p.progress)}%` }} /></div>
            </div>
          )}
          {p.footer && <div className="mt-auto pt-3 text-[11px] text-slate-500">{p.footer}</div>}
        </div>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, icon: Icon, tone = 'slate', onClick, perm, valueClass }) {
  const can = useCan();
  if (perm && !can(perm)) return null;
  const tones = { slate: 'text-slate-600 bg-slate-100', blue: 'text-brand-600 bg-brand-50', green: 'text-emerald-600 bg-emerald-50', amber: 'text-amber-600 bg-amber-50', rose: 'text-rose-600 bg-rose-50', violet: 'text-violet-600 bg-violet-50' };
  return (
    <div onClick={onClick} className={cx('bg-white border border-slate-200/80 rounded-xl p-4 shadow-card flex items-start gap-3', onClick && 'cursor-pointer hover:border-slate-300')}>
      {Icon && <div className={cx('h-9 w-9 rounded-lg flex items-center justify-center shrink-0', tones[tone])}><Icon className="h-[18px] w-[18px]" /></div>}
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 truncate">{label}</div>
        <div className={cx('text-[20px] font-bold leading-tight mt-0.5 truncate', valueClass || 'text-slate-900')}>{value}</div>
        {sub && <div className="text-[12px] text-slate-500 mt-0.5 truncate">{sub}</div>}
      </div>
    </div>
  );
}

// ---------------- Tabs (black pill like reference) -----------------------
export function Tabs({ tabs: all, value, onChange, className, right }) {
  const can = useCan();
  const tabs = all.filter((t) => typeof t === 'string' || !t.perm || can(t.perm));
  return (
    <div className={cx('flex items-center gap-2 border-b border-slate-100 px-3 py-2.5 overflow-x-auto', className)}>
      <div className="flex items-center gap-1">
        {tabs.map((t) => {
          const v = typeof t === 'string' ? t : t.value;
          const label = typeof t === 'string' ? t : t.label;
          const active = v === value;
          return (
            <button key={v} onClick={() => onChange(v)}
              className={cx('h-8 px-3 rounded-md text-[12.5px] font-semibold whitespace-nowrap transition-colors',
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}>
              {label}{t.count !== undefined && <span className={cx('ml-1.5 text-[10.5px] px-1.5 rounded-full', active ? 'bg-white/20' : 'bg-slate-100 text-slate-500')}>{t.count}</span>}
            </button>
          );
        })}
      </div>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

// ---------------- Badges --------------------------------------------------
const TONES = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200', blue: 'bg-blue-50 text-blue-700 ring-blue-200', sky: 'bg-sky-50 text-sky-700 ring-sky-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200', rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200', indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200', dark: 'bg-slate-800 text-white ring-slate-800',
};
const STATUS_TONE = {
  New: 'blue', Contacted: 'sky', 'Test Drive': 'violet', Negotiation: 'amber', Booked: 'indigo', Delivered: 'green', Lost: 'slate',
  Hot: 'rose', Warm: 'amber', Cold: 'sky',
  Available: 'green', Reserved: 'amber', 'In Transit': 'violet', Sold: 'indigo', 'On Rent': 'sky', Faulty: 'rose', Retired: 'slate', Returned: 'green', Overdue: 'rose',
  Pending: 'amber', 'Pending Approval': 'amber', Approved: 'green', Rejected: 'rose', Applied: 'indigo', 'Added to Stock': 'green', Received: 'green',
  Free: 'green', Occupied: 'rose', Maintenance: 'slate', Queued: 'amber', 'In Progress': 'blue', Completed: 'green', Cancelled: 'slate',
  Paid: 'green', Partial: 'amber', Issued: 'blue', Consumed: 'slate', Returned: 'violet',
  Busy: 'rose', Assigned: 'blue', 'Off Duty': 'slate', Active: 'green', Paused: 'amber', Ended: 'slate', Defaulted: 'rose',
  Critical: 'rose', Warning: 'amber', Info: 'blue', Urgent: 'rose', Normal: 'slate',
  Sent: 'green', Failed: 'rose', Verified: 'green', Created: 'blue', In: 'green', Out: 'rose', New_: 'blue', Used: 'violet',
  Scheduled: 'blue', 'No Show': 'rose', INSERT: 'green', UPDATE: 'blue', DELETE: 'rose', None: 'slate',
};
export function Badge({ tone = 'slate', children, className, dot }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap', TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}
export const StatusBadge = ({ status, className }) => (status ? <Badge tone={STATUS_TONE[status] || 'slate'} className={className} dot>{status}</Badge> : <span className="text-slate-400">—</span>);

// ---------------- Form controls ------------------------------------------
export function Field({ label, hint, error, children, className, required }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-[12px] font-semibold text-slate-600 mb-1">{label}{required && <span className="text-rose-500"> *</span>}</span>}
      {children}
      {hint && !error && <span className="block text-[11px] text-slate-400 mt-1">{hint}</span>}
      {error && <span className="block text-[11px] text-rose-600 mt-1">{error}</span>}
    </label>
  );
}
const INPUT = 'h-9 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 disabled:bg-slate-50';
const W = (c) => (/(^|\s)w-/.test(c || '') ? '' : 'w-full');
export const Input = ({ className, ...p }) => <input {...p} className={cx(INPUT, W(className), className)} />;
export const Textarea = ({ className, ...p }) => <textarea {...p} className={cx(INPUT, 'w-full h-auto min-h-[76px] py-2', className)} />;
export function Select({ options = [], placeholder, className, ...p }) {
  return (
    <select {...p} className={cx(INPUT, W(className), 'pr-8 appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 20 20%27 fill=%27%2394a3b8%27%3E%3Cpath d=%27M5.5 7.5l4.5 4.5 4.5-4.5%27/%3E%3C/svg%3E")] bg-[length:16px] bg-[right_8px_center] bg-no-repeat', className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'object' ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o} value={o}>{o}</option>))}
    </select>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', className }) {
  const [v, setV] = useState(value || '');
  const t = useRef();
  useEffect(() => { setV(value || ''); }, [value]);
  return (
    <div className={cx('relative', className)}>
      <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
      <input value={v} placeholder={placeholder} onChange={(e) => { setV(e.target.value); clearTimeout(t.current); const x = e.target.value; t.current = setTimeout(() => onChange(x), 300); }}
        className={cx(INPUT, 'pl-8 w-full sm:w-64')} />
    </div>
  );
}
export function Toggle({ checked, onChange, disabled }) {
  return (
    <button type="button" disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300', disabled && 'opacity-40')}>
      <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

// ---------------- Modal & Drawer -----------------------------------------
export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-8 overflow-y-auto">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]" onClick={onClose} />
      <div className={cx('relative w-full bg-white rounded-2xl shadow-2xl my-auto', w)}>
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-slate-100">
          <div><h2 className="text-[16px] font-bold text-slate-900">{title}</h2>{subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}</div>
          <button onClick={onClose} className="h-8 w-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-5 py-4 max-h-[72vh] overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2 bg-slate-50/60 rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  );
}
export function Drawer({ open, onClose, title, subtitle, children, actions, width = 'max-w-2xl' }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <div className={cx('absolute right-0 top-0 h-full w-full bg-slate-50 shadow-2xl flex flex-col', width)}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 bg-white border-b border-slate-200">
          <div className="min-w-0"><h2 className="text-[17px] font-bold text-slate-900 truncate">{title}</h2>{subtitle && <div className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</div>}</div>
          <div className="flex items-center gap-2 shrink-0">{actions}<button onClick={onClose} className="h-8 w-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500"><X className="h-4 w-4" /></button></div>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

// ---------------- Data table ---------------------------------------------
export function DataTable({ columns: all, rows, loading, onRowClick, empty = 'No records found', sort, onSort, rowClass, dense }) {
  const can = useCan();
  const columns = all.filter((c) => !c.perm || can(c.perm));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200">
            {columns.map((c) => (
              <th key={c.key} className={cx('px-3 py-2.5 font-semibold whitespace-nowrap', c.className, c.align === 'right' && 'text-right')}>
                {c.sortable && onSort ? (
                  <button className="inline-flex items-center gap-1 hover:text-slate-800" onClick={() => onSort(sort === c.key ? `-${c.key}` : c.key)}>
                    {c.label}<ArrowUpDown className={cx('h-3 w-3', (sort === c.key || sort === `-${c.key}`) ? 'text-brand-600' : 'opacity-40')} />
                  </button>
                ) : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && !rows?.length ? (
            [...Array(6)].map((_, i) => <tr key={i} className="border-b border-slate-100">{columns.map((c) => <td key={c.key} className="px-3 py-3"><div className="h-3 rounded bg-slate-100 animate-pulse" /></td>)}</tr>)
          ) : !rows?.length ? (
            <tr><td colSpan={columns.length}><Empty text={empty} /></td></tr>
          ) : rows.map((r, i) => (
            <tr key={r.id ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={cx('border-b border-slate-100 last:border-0', onRowClick && 'cursor-pointer hover:bg-brand-50/40', loading && 'opacity-60', rowClass?.(r))}>
              {columns.map((c) => (
                <td key={c.key} className={cx('px-3', dense ? 'py-1.5' : 'py-2.5', 'align-middle', c.tdClass, c.align === 'right' && 'text-right tabular-nums whitespace-nowrap', columns[0] === c && 'whitespace-nowrap')}>
                  {c.render ? c.render(r) : r[c.key] ?? <span className="text-slate-300">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pagination({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize));
  if (!total) return null;
  return (
    <div className="flex items-center justify-between px-3 py-2.5 border-t border-slate-100 text-[12px] text-slate-500">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {Number(total).toLocaleString()}</span>
      <div className="flex items-center gap-1">
        <IconButton icon={ChevronLeft} className="h-7 w-7" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <span className="px-2 font-semibold text-slate-700">{page} / {pages}</span>
        <IconButton icon={ChevronRight} className="h-7 w-7" disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
    </div>
  );
}
export function Empty({ text = 'Nothing here yet', icon: Icon = Inbox }) {
  return <div className="py-12 flex flex-col items-center text-slate-400 gap-2"><Icon className="h-8 w-8" /><span className="text-[13px]">{text}</span></div>;
}
export const Spinner = ({ className }) => <Loader2 className={cx('h-5 w-5 animate-spin text-slate-400', className)} />;
export const Loading = () => <div className="py-16 flex justify-center"><Spinner className="h-6 w-6" /></div>;
export const ErrorBox = ({ error }) => error ? <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 text-[13px] flex items-start gap-2"><AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />{error}</div> : null;
export const Note = ({ children, tone = 'blue' }) => (
  <div className={cx('rounded-lg px-3 py-2 text-[12.5px] flex items-start gap-2 border', tone === 'blue' ? 'bg-brand-50 border-brand-100 text-brand-700' : tone === 'amber' ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800')}>
    <Info className="h-4 w-4 mt-0.5 shrink-0" /><div>{children}</div>
  </div>
);
export function KV({ items, cols = 2 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', cols === 3 ? 'grid-cols-2 md:grid-cols-3' : 'grid-cols-2')}>
      {items.filter(Boolean).map(([k, v], i) => (
        <div key={i} className="min-w-0"><dt className="text-[11px] uppercase tracking-wide font-semibold text-slate-400">{k}</dt><dd className="text-[13px] text-slate-800 font-medium mt-0.5 break-words">{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}
export function Progress({ value, tone = 'blue', className }) {
  const c = { blue: 'bg-brand-600', green: 'bg-emerald-500', amber: 'bg-amber-500', rose: 'bg-rose-500' }[tone];
  return <div className={cx('h-1.5 rounded-full bg-slate-100 overflow-hidden', className)}><div className={cx('h-full rounded-full', c)} style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} /></div>;
}
export function Timeline({ items }) {
  return (
    <ol className="relative border-l border-slate-200 ml-2 space-y-4">
      {items.map((it, i) => (
        <li key={i} className="ml-4">
          <span className={cx('absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white', it.color || 'bg-brand-600')} />
          <div className="text-[13px] font-semibold text-slate-800">{it.title}</div>
          <div className="text-[11.5px] text-slate-500">{it.sub}</div>
        </li>
      ))}
    </ol>
  );
}

// ---------------- Toasts & confirm ---------------------------------------
const ToastCtx = createContext(null);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, tone = 'success') => {
    const id = Math.random();
    setItems((x) => [...x, { id, msg, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  const api = { success: (m) => push(m, 'success'), error: (m) => push(m, 'error'), info: (m) => push(m, 'info') };
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] space-y-2 w-[340px] max-w-[calc(100vw-2rem)]">
        {items.map((t) => (
          <div key={t.id} className={cx('rounded-xl shadow-lg border px-3.5 py-2.5 text-[13px] flex items-start gap-2 bg-white',
            t.tone === 'error' ? 'border-rose-200 text-rose-700' : t.tone === 'info' ? 'border-brand-100 text-brand-700' : 'border-emerald-200 text-emerald-700')}>
            {t.tone === 'error' ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> : t.tone === 'info' ? <Info className="h-4 w-4 mt-0.5 shrink-0" /> : <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />}
            <span className="text-slate-700">{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Runs an async action with toast feedback. Returns result or undefined on error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, success) => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast.success(typeof success === 'function' ? success(r) : success);
      return r ?? true;
    } catch (e) {
      toast.error(e.message);
      return undefined;
    } finally { setBusy(false); }
  }, [toast]);
  return [run, busy];
}

/** Section title inside drawers */
export const Section = ({ title, children, actions }) => (
  <div className="bg-white border border-slate-200/80 rounded-xl">
    <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100"><h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-500">{title}</h4>{actions}</div>
    <div className="p-4">{children}</div>
  </div>
);

export const Toolbar = ({ children }) => <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-slate-100">{children}</div>;


// ======================== Permission gate =================================
export function Gate({ f, children, fallback = null }) {
  const can = useCan();
  return !f || can(f) ? children : fallback;
}

// ======================== Colour language ================================
// in = green (money received) · out = red (money paid / lost) · due = amber (pending) · overdue = red bold · total = blue
const MONEY = { in: 'text-emerald-700', out: 'text-rose-600', due: 'text-amber-600', overdue: 'text-rose-600 font-bold', total: 'text-brand-700', neutral: 'text-slate-800', muted: 'text-slate-500' };
const fmtPkr = (v, compact) => {
  const n = Math.abs(Number(v) || 0);
  if (compact) { if (n >= 1e9) return `${(n / 1e9).toFixed(2)} Arb`; if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`; if (n >= 1e5) return `${(n / 1e5).toFixed(1)} Lac`; }
  return n.toLocaleString('en-PK', { maximumFractionDigits: 0 });
};
export function Money({ v, kind = 'neutral', compact, sign, className, bold }) {
  if (v === null || v === undefined || v === '') return <span className="text-slate-300">—</span>;
  const s = sign ? (kind === 'out' ? '−' : kind === 'in' ? '+' : Number(v) < 0 ? '−' : '') : Number(v) < 0 ? '−' : '';
  return <span className={cx('tabular-nums whitespace-nowrap', MONEY[kind], bold && 'font-semibold', className)} title={`Rs ${Number(v).toLocaleString('en-PK')}`}>{s}Rs {fmtPkr(v, compact)}</span>;
}

/** Recency: green = latest (24h) → blue = this week → grey = month → amber = old → red = oldest (>90d). */
export function recency(d) {
  if (!d) return null;
  const days = (Date.now() - new Date(d).getTime()) / 864e5;
  if (days < 0) return { tone: 'bg-brand-500', label: 'Upcoming' };
  if (days < 1) return { tone: 'bg-emerald-500', label: 'Latest' };
  if (days < 7) return { tone: 'bg-brand-500', label: 'This week' };
  if (days < 30) return { tone: 'bg-slate-400', label: 'This month' };
  if (days < 90) return { tone: 'bg-amber-500', label: 'Old' };
  return { tone: 'bg-rose-500', label: 'Oldest' };
}
export function When({ d, date: showDate = true, className }) {
  if (!d) return <span className="text-slate-300">—</span>;
  const r = recency(d);
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  const a = Math.abs(s);
  const rel = a < 60 ? 'just now' : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap', className)} title={`${r.label} · ${new Date(d).toLocaleString('en-PK')}`}>
      <span className={cx('h-2 w-2 rounded-full shrink-0', r.tone)} />
      {showDate && <span className="text-[12.5px] text-slate-700">{new Date(d).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: '2-digit' })}</span>}
      <span className="text-[11px] text-slate-400">{rel === 'just now' ? rel : s < 0 ? `in ${rel}` : `${rel} ago`}</span>
    </span>
  );
}

/** Glossary term with hover definition. */
export function Term({ k, children }) {
  const g = GLOSSARY[k];
  if (!g) return children || k;
  return (
    <span className="relative group/term cursor-help border-b border-dotted border-current">
      {children || k}
      <span className="pointer-events-none absolute left-0 top-full mt-1.5 z-50 hidden group-hover/term:block w-72 rounded-lg bg-slate-900 text-white text-[12px] font-normal normal-case tracking-normal leading-snug p-2.5 shadow-xl text-left">
        <b className="block text-[12.5px] mb-0.5">{g.term}</b>{g.def}
      </span>
    </span>
  );
}

const LATE = { Regular: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Late: 'bg-amber-50 text-amber-700 ring-amber-200', 'Very Late': 'bg-orange-50 text-orange-700 ring-orange-200',
  'Extra Late': 'bg-rose-50 text-rose-700 ring-rose-200', Critical: 'bg-rose-700 text-white ring-rose-700' };
export const LATE_DOT = { Regular: 'bg-emerald-500', Late: 'bg-amber-400', 'Very Late': 'bg-orange-500', 'Extra Late': 'bg-rose-500', Critical: 'bg-rose-800' };
export const LateChip = ({ c, days }) => (
  <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold ring-1 ring-inset whitespace-nowrap', LATE[c])}>{c}{days > 0 ? ` · ${days}d` : ''}</span>
);

export function RiskMeter({ score }) {
  const tone = score >= 70 ? 'bg-rose-600' : score >= 40 ? 'bg-orange-500' : score >= 20 ? 'bg-amber-400' : 'bg-emerald-500';
  return (
    <div className="flex items-center gap-1.5" title="Risk score (0–100)">
      <div className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={cx('h-full', tone)} style={{ width: `${score}%` }} /></div>
      <span className="text-[11px] font-bold text-slate-600 tabular-nums">{score}</span>
    </div>
  );
}

/** Latest-first / oldest-first switch. */
export function SortToggle({ value = 'desc', onChange, labels = ['Latest first', 'Oldest first'] }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
      {[['desc', labels[0], ArrowDownWideNarrow], ['asc', labels[1], ArrowUpNarrowWide]].map(([v, l, I]) => (
        <button key={v} onClick={() => onChange(v)} className={cx('h-7 px-2 rounded-md text-[12px] font-semibold inline-flex items-center gap-1', value === v ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50')}>
          <I className="h-3.5 w-3.5" />{l}
        </button>
      ))}
    </div>
  );
}

/** Downloads the current filtered list (up to 5,000 rows) as CSV. */
export function ExportButton({ path, query = {}, columns, name = 'export', perm, rowsKey = 'rows' }) {
  const can = useCan();
  const [busy, setBusy] = useState(false);
  if (perm && !can(perm)) return null;
  const run = async () => {
    setBusy(true);
    try {
      const d = await api(path, { query: { ...query, page: 1, pageSize: 5000 } });
      const rows = d[rowsKey] || [];
      const cols = columns.filter((c) => c.csv !== false && (!c.perm || can(c.perm)));
      const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const csv = [cols.map((c) => esc(typeof c.label === 'string' ? c.label : c.key)).join(','), ...rows.map((r) => cols.map((c) => esc(typeof c.csv === 'function' ? c.csv(r) : r[c.key])).join(','))].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
    } finally { setBusy(false); }
  };
  return <Button size="sm" icon={Download} loading={busy} onClick={run}>Export CSV</Button>;
}
