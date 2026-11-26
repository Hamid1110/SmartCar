import { useMemo, useState } from 'react';
import { BookOpenText, Palette, Lightbulb } from 'lucide-react';
import { GLOSSARY, COLOR_RULES } from '../lib/glossary.js';
import { PageHeader, Card, Money, When, LateChip, StatusBadge, SearchInput, Badge, cx } from '../components/ui.jsx';

const TIPS = [
  ['Hover any dotted-underlined word', 'to see what it means in plain language.'],
  ['Green money is coming in, red money is going out.', 'Amber means it is pending or due soon.'],
  ['The coloured dot before every date tells its age:', 'green = today, blue = this week, grey = this month, amber = old, red = oldest.'],
  ['Use “Latest first / Oldest first”', 'on lists to flip the order — oldest first is the fastest way to find forgotten work.'],
  ['Red rows need action now', '(overdue jobs, late customers, low stock). Amber rows need attention soon.'],
  ['Buttons you do not see are switched off for your role.', 'Ask the administrator to enable them in Users, Roles & Security → Feature permissions.'],
];

export function HelpContent({ compact }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const cats = [...new Set(Object.values(GLOSSARY).map((g) => g.cat))];
  const terms = useMemo(() => Object.entries(GLOSSARY).filter(([k, g]) => (!cat || g.cat === cat) && (!q || `${k} ${g.term} ${g.def}`.toLowerCase().includes(q.toLowerCase()))), [q, cat]);
  const now = Date.now();
  return (
    <div className="space-y-4">
      <Card title={<span className="flex items-center gap-2"><Lightbulb className="h-4 w-4 text-amber-500" />How to read this system</span>}>
        <ul className="space-y-2 text-[13px] text-slate-700">{TIPS.map(([a, b], i) => <li key={i} className="flex gap-2"><span className="h-5 w-5 rounded-full bg-brand-50 text-brand-700 text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span><span><b>{a}</b> {b}</span></li>)}</ul>
      </Card>
      <Card title={<span className="flex items-center gap-2"><Palette className="h-4 w-4 text-brand-600" />Colour legend</span>}>
        <div className={cx('grid gap-5', compact ? 'grid-cols-1' : 'md:grid-cols-2 xl:grid-cols-3')}>
          {COLOR_RULES.map((g) => (
            <div key={g.group}>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">{g.group}</div>
              <div className="space-y-1.5">
                {g.items.map(([cls, name, desc]) => (
                  <div key={name} className="flex items-start gap-2.5 text-[12.5px]">
                    {cls.startsWith('text-') ? <span className={cx('font-bold w-16 shrink-0', cls)}>Rs 1,000</span> : <span className={cx('h-3 w-3 rounded-full mt-0.5 shrink-0', cls)} />}
                    <span><b className="text-slate-800">{name}</b> <span className="text-slate-500">— {desc}</span></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 pt-4 border-t border-slate-100">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Live examples</div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 items-center text-[12.5px]">
            <Money v={2500000} kind="in" sign /> <Money v={850000} kind="out" sign /> <Money v={320000} kind="due" /> <Money v={145000} kind="overdue" /> <Money v={10450000} kind="total" bold />
            <When d={new Date(now - 3 * 36e5)} /> <When d={new Date(now - 4 * 864e5)} /> <When d={new Date(now - 50 * 864e5)} /> <When d={new Date(now - 200 * 864e5)} />
            <LateChip c="Late" days={12} /> <LateChip c="Extra Late" days={74} /> <LateChip c="Critical" days={120} />
            <StatusBadge status="Hot" /> <StatusBadge status="Available" /> <StatusBadge status="Reserved" /> <StatusBadge status="Pending" />
          </div>
        </div>
      </Card>
      <Card title={<span className="flex items-center gap-2"><BookOpenText className="h-4 w-4 text-violet-600" />Glossary · key terminology</span>} subtitle={`${terms.length} terms`}>
        <div className="flex flex-wrap gap-2 mb-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search a word e.g. KIBOR, PBO" />
          <div className="flex flex-wrap gap-1">{['', ...cats].map((c) => <button key={c} onClick={() => setCat(c)} className={cx('h-8 px-2.5 rounded-md text-[12px] font-semibold', cat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>{c || 'All'}</button>)}</div>
        </div>
        <div className={cx('grid gap-3', compact ? 'grid-cols-1' : 'md:grid-cols-2')}>
          {terms.map(([k, g]) => (
            <div key={k} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-center gap-2"><b className="text-[13.5px] text-slate-900">{g.term}</b><Badge tone="slate" className="ml-auto">{g.cat}</Badge></div>
              <p className="text-[12.5px] text-slate-600 mt-1 leading-relaxed">{g.def}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function Help() {
  return (
    <div>
      <PageHeader title="Help & Glossary" subtitle="The colour language and the words used across the ERP — written for everyone, not just accountants" />
      <HelpContent />
    </div>
  );
}
