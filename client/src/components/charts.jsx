import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { pkr } from '../lib/format.js';

export const PALETTE = ['#2563eb', '#0d9488', '#f59e0b', '#e11d48', '#7c3aed', '#0891b2', '#65a30d', '#db2777', '#475569', '#ea580c'];
const grid = <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />;
const tip = { contentStyle: { borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12, boxShadow: '0 8px 24px rgba(15,23,42,.08)' } };
const money = (v) => pkr(v, { compact: true });
const axisMoney = (v) => (Math.abs(v) >= 1e7 ? `${(v / 1e7).toFixed(0)}Cr` : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(0)}L` : v);

export function TrendArea({ data, x, series, height = 280, isMoney }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: -8, bottom: 0 }}>
        <defs>{series.map((s, i) => (
          <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color || PALETTE[i]} stopOpacity={0.22} /><stop offset="100%" stopColor={s.color || PALETTE[i]} stopOpacity={0} /></linearGradient>
        ))}</defs>
        {grid}
        <XAxis dataKey={x} tickLine={false} axisLine={false} minTickGap={18} />
        <YAxis tickLine={false} axisLine={false} tickFormatter={isMoney ? axisMoney : undefined} width={isMoney ? 48 : 36} />
        <Tooltip {...tip} formatter={isMoney ? money : undefined} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color || PALETTE[i]} strokeWidth={2} fill={`url(#g-${s.key})`} />)}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, x, series, height = 280, isMoney, horizontal, stacked, onClick }) {
  const tilt = data.length > 8 || data.some((d) => String(d[x] ?? '').length > 12);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 10, right: 12, left: horizontal ? 8 : -8, bottom: 0 }}>
        {horizontal ? <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" horizontal={false} /> : grid}
        {horizontal ? <><XAxis type="number" tickLine={false} axisLine={false} tickFormatter={isMoney ? axisMoney : undefined} /><YAxis type="category" dataKey={x} tickLine={false} axisLine={false} width={150} /></>
          : <><XAxis dataKey={x} tickLine={false} axisLine={false} interval={0} angle={tilt ? -25 : 0} textAnchor={tilt ? 'end' : 'middle'} height={tilt ? 70 : 30} /><YAxis tickLine={false} axisLine={false} tickFormatter={isMoney ? axisMoney : undefined} width={isMoney ? 48 : 36} /></>}
        <Tooltip {...tip} formatter={isMoney ? money : undefined} cursor={{ fill: '#f1f5f9' }} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s, i) => <Bar key={s.key} isAnimationActive={false} dataKey={s.key} name={s.label} stackId={stacked ? 'a' : undefined} fill={s.color || PALETTE[i]} radius={stacked ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={38}
          onClick={onClick ? (d) => onClick(d) : undefined} style={onClick ? { cursor: 'pointer' } : undefined} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Lines({ data, x, series, height = 260, isMoney }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 10, right: 8, left: -8, bottom: 0 }}>
        {grid}
        <XAxis dataKey={x} tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} tickFormatter={isMoney ? axisMoney : undefined} width={isMoney ? 48 : 36} />
        <Tooltip {...tip} formatter={isMoney ? money : undefined} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color || PALETTE[i]} strokeWidth={2.2} dot={false} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, nameKey, valueKey, height = 240, isMoney, colors }) {
  const total = data.reduce((s, d) => s + Number(d[valueKey] || 0), 0);
  return (
    <div className="flex items-center gap-4">
      <div style={{ width: height, height }} className="shrink-0 relative">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none">
              {data.map((d, i) => <Cell key={i} fill={(colors && colors[d[nameKey]]) || PALETTE[i % PALETTE.length]} />)}
            </Pie>
            <Tooltip {...tip} formatter={isMoney ? money : undefined} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-[18px] font-extrabold text-slate-900">{isMoney ? money(total) : Number(total).toLocaleString()}</div>
          <div className="text-[10.5px] uppercase font-semibold text-slate-400">Total</div>
        </div>
      </div>
      <div className="flex-1 space-y-1.5 min-w-0">
        {data.map((d, i) => (
          <div key={i} className="flex items-center gap-2 text-[12.5px]">
            <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: (colors && colors[d[nameKey]]) || PALETTE[i % PALETTE.length] }} />
            <span className="truncate text-slate-600">{d[nameKey]}</span>
            <span className="ml-auto font-semibold text-slate-800 tabular-nums">{isMoney ? money(d[valueKey]) : Number(d[valueKey]).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
