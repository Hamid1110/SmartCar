import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Truck, Car, Wrench, Radio, Gauge, WifiOff, Crosshair, Route as RouteIcon, X, AlertTriangle, MapPin } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHeader, Button, Badge, Stat, Select, SearchInput, StatusBadge, KV, When, cx, Gate, Empty } from '../components/ui.jsx';

const TYPE = {
  'Car Carrier': { color: '#2563eb', label: 'Car carrier', icon: Truck, glyph: '🚚' },
  'Test Drive': { color: '#7c3aed', label: 'Test-drive car', icon: Car, glyph: '🚗' },
  'Customer Car': { color: '#059669', label: 'Customer car (tracker)', icon: Car, glyph: '🚙' },
  'Workshop Van': { color: '#d97706', label: 'Workshop pick & drop', icon: Wrench, glyph: '🛻' },
  'Rental Car': { color: '#db2777', label: 'Rented-out car', icon: Car, glyph: '🔑' },
  'Demo Car': { color: '#0891b2', label: 'Demo car', icon: Car, glyph: '🚘' },
};
const CITY_VIEW = { 'All Pakistan': [[29.8, 70.4], 6], Karachi: [[24.86, 67.05], 11], Lahore: [[31.5, 74.36], 11], Islamabad: [[33.69, 73.05], 11] };
const BRANCH_POS = { 1: [33.7104, 73.057], 2: [31.5204, 74.3487], 3: [31.4628, 74.408], 4: [24.8735, 67.0815], 5: [24.8138, 67.03], 6: [31.40, 74.21] };
const limitFor = (u) => (u.unit_type === 'Car Carrier' ? 110 : 80);

function icon(u, selected) {
  const t = TYPE[u.unit_type] || TYPE['Demo Car'];
  const off = u.status === 'Offline';
  const fast = u.speed_kmh > limitFor(u) + 5;
  const bg = off ? '#94a3b8' : fast ? '#e11d48' : t.color;
  const size = selected ? 40 : u.unit_type === 'Car Carrier' ? 34 : 28;
  const moving = u.status === 'Moving' && !off;
  return L.divIcon({
    className: '',
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px">
      ${moving ? `<div style="position:absolute;inset:-6px;border-radius:999px;background:${bg};opacity:.18;animation:scmPulse 1.6s infinite"></div>` : ''}
      <div style="position:absolute;inset:0;border-radius:999px;background:${bg};border:3px solid ${selected ? '#0f172a' : '#fff'};box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-size:${size * 0.45}px">${t.glyph}</div>
      ${moving ? `<div style="position:absolute;left:50%;top:50%;width:0;height:0;transform:translate(-50%,-50%) rotate(${u.heading || 0}deg) translateY(-${size / 2 + 6}px);border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:8px solid ${bg}"></div>` : ''}
    </div>`,
  });
}

function FlyTo({ view }) {
  const map = useMap();
  useEffect(() => { if (view) map.flyTo(view[0], view[1], { duration: 0.8 }); }, [view, map]);
  return null;
}

export default function FleetMap() {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => Number(new URLSearchParams(location.search).get('unit')) || null);
  const [jumped, setJumped] = useState(false);
  const [detail, setDetail] = useState(null);
  const [view, setView] = useState(null);
  const [follow, setFollow] = useState(false);
  const [tilesOk, setTilesOk] = useState(true);
  const selRef = useRef(sel);
  selRef.current = sel;

  useEffect(() => {
    let alive = true;
    const load = () => api('/tracking/units').then((d) => { if (alive) { setData(d); setErr(null); } }).catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 2500);
    return () => { alive = false; clearInterval(t); };
  }, []);
  useEffect(() => {
    if (!sel) return setDetail(null);
    let alive = true;
    const load = () => api(`/tracking/units/${sel}`).then((d) => alive && setDetail(d)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [sel]);

  const units = data?.units || [];
  const list = useMemo(() => units.filter((u) => (!type || u.unit_type === type) && (!status || u.status === status || (status === 'Overspeed' && u.speed_kmh > limitFor(u) + 5))
    && (!q || `${u.label} ${u.unit_code} ${u.device_code || ''} ${u.imei || ''} ${u.vin || ''} ${u.driver_name || ''}`.toLowerCase().includes(q.toLowerCase()))), [units, type, status, q]);
  const selUnit = units.find((u) => u.id === sel);
  useEffect(() => { if (!jumped && selUnit) { setView([[selUnit.lat, selUnit.lng], 13]); setJumped(true); } }, [selUnit, jumped]);
  useEffect(() => { if (follow && selUnit) setView([[selUnit.lat, selUnit.lng], 12]); }, [follow, selUnit?.lat, selUnit?.lng]); // eslint-disable-line
  const count = (fn) => units.filter(fn).length;

  return (
    <div>
      <PageHeader title="Live Fleet Map" subtitle="Car carriers on the motorways, rented-out cars, test-drive cars, tracker-fitted leased cars and workshop vans — positions refresh every few seconds"
        actions={<div className="flex flex-wrap gap-1.5">{Object.keys(CITY_VIEW).map((c) => <Button key={c} size="sm" icon={MapPin} onClick={() => setView(CITY_VIEW[c])}>{c}</Button>)}</div>} />
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4">
        <Stat label="Tracked units" value={units.length} icon={Radio} tone="blue" />
        <Stat label="Moving" value={count((u) => u.status === 'Moving')} tone="green" onClick={() => setStatus('Moving')} />
        <Stat label="Idle / parked" value={count((u) => ['Idle', 'Stopped', 'Arrived'].includes(u.status))} tone="amber" onClick={() => setStatus('Idle')} />
        <Stat label="Offline trackers" value={count((u) => u.status === 'Offline')} tone="slate" icon={WifiOff} onClick={() => setStatus('Offline')} />
        <Stat label="Over-speeding now" value={count((u) => u.speed_kmh > limitFor(u) + 5)} tone="rose" icon={Gauge} onClick={() => setStatus('Overspeed')} />
        <Stat label="Carriers on road" value={count((u) => u.unit_type === 'Car Carrier' && u.status === 'Moving')} icon={Truck} tone="violet" onClick={() => setType('Car Carrier')} />
      </div>
      {err && <div className="text-rose-600 text-sm mb-2">{err}</div>}
      <div className="grid lg:grid-cols-[340px_1fr] gap-4">
        <div className="bg-white border border-slate-200 rounded-xl shadow-card flex flex-col h-[calc(100vh-290px)] min-h-[520px]">
          <div className="p-3 border-b border-slate-100 space-y-2">
            <SearchInput value={q} onChange={setQ} placeholder="Unit, VIN, driver…" className="w-full" />
            <div className="grid grid-cols-2 gap-2">
              <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="All types" options={Object.keys(TYPE).filter((t) => t !== 'Customer Car' || can('tracking.customer_cars'))} />
              <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={['Moving', 'Idle', 'Arrived', 'Offline', 'Overspeed']} />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {!list.length && <Empty text="No units match" />}
            {list.map((u) => {
              const t = TYPE[u.unit_type];
              const fast = u.speed_kmh > limitFor(u) + 5;
              return (
                <button key={u.id} onClick={() => { setSel(u.id); setView([[u.lat, u.lng], u.unit_type === 'Car Carrier' ? 9 : 13]); }}
                  className={cx('w-full text-left px-3 py-2.5 hover:bg-slate-50 flex gap-3', sel === u.id && 'bg-brand-50')}>
                  <span className="h-8 w-8 rounded-full flex items-center justify-center text-[15px] shrink-0" style={{ background: u.status === 'Offline' ? '#e2e8f0' : `${t.color}22` }}>{t.glyph}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><b className="text-[12.5px] text-slate-800 truncate">{u.label}</b></span>
                    <span className="block text-[11px] text-slate-500 truncate">{u.device_code ? `📡 ${u.device_code}` : u.unit_code} · {u.branch_name || '—'}</span>
                    <span className="flex items-center gap-2 mt-1">
                      <StatusBadge status={u.status === 'Arrived' ? 'Received' : u.status === 'Moving' ? 'Active' : u.status === 'Offline' ? 'Cancelled' : 'Pending'} />
                      <span className={cx('text-[11.5px] font-bold tabular-nums', fast ? 'text-rose-600' : 'text-slate-600')}>{Math.round(u.speed_kmh)} km/h</span>
                      {u.progress != null && <span className="text-[11px] text-slate-400">{u.progress}% of trip</span>}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="relative rounded-xl overflow-hidden border border-slate-200 shadow-card h-[calc(100vh-290px)] min-h-[520px] bg-[#dfe7ee]">
          <style>{'@keyframes scmPulse{0%{transform:scale(.8);opacity:.35}100%{transform:scale(1.9);opacity:0}}'}</style>
          <MapContainer center={[29.8, 70.4]} zoom={6} className="h-full w-full" zoomControl preferCanvas={false}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" eventHandlers={{ tileerror: () => setTilesOk(false), tileload: () => setTilesOk(true) }} />
            <FlyTo view={view} />
            {(data?.branches || []).filter((b) => BRANCH_POS[b.id]).map((b) => (
              <CircleMarker key={b.id} center={BRANCH_POS[b.id]} radius={7} pathOptions={{ color: '#0f172a', fillColor: '#fff', fillOpacity: 1, weight: 3 }}>
                <Tooltip direction="top" offset={[0, -6]}>🏢 {b.name}</Tooltip>
              </CircleMarker>
            ))}
            {detail?.route && <Polyline positions={detail.route} pathOptions={{ color: '#64748b', weight: 3, dashArray: '6 8', opacity: 0.7 }} />}
            {detail?.trail?.length > 1 && <Polyline positions={detail.trail.map((p) => [p[0], p[1]])} pathOptions={{ color: TYPE[detail.unit_type]?.color, weight: 5, opacity: 0.85 }} />}
            {list.filter((u) => u.lat).map((u) => (
              <Marker key={u.id} position={[u.lat, u.lng]} icon={icon(u, u.id === sel)} eventHandlers={{ click: () => setSel(u.id) }}>
                <Tooltip direction="top" offset={[0, -14]}>{u.label} · {Math.round(u.speed_kmh)} km/h</Tooltip>
              </Marker>
            ))}
          </MapContainer>
          {!tilesOk && <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[500] bg-amber-50 border border-amber-200 text-amber-800 text-[12px] rounded-lg px-3 py-1.5">Map tiles need internet — vehicle positions still update live.</div>}
          <div className="absolute bottom-3 left-3 z-[500] bg-white/95 rounded-lg shadow border border-slate-200 p-2.5 text-[11.5px] space-y-1">
            {Object.entries(TYPE).filter(([k]) => k !== 'Demo Car').map(([k, t]) => <div key={k} className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: t.color }} />{t.label}</div>)}
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-rose-600" />Over-speeding</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-slate-400" />Tracker offline</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full border-[3px] border-slate-900 bg-white" />Showroom</div>
          </div>
          {selUnit && detail && (
            <div className="absolute top-3 right-3 z-[500] w-[330px] max-h-[calc(100%-24px)] overflow-y-auto bg-white rounded-xl shadow-2xl border border-slate-200">
              <div className="flex items-start gap-2 p-3 border-b border-slate-100">
                <span className="text-[22px]">{TYPE[detail.unit_type]?.glyph}</span>
                <div className="min-w-0 flex-1"><div className="font-bold text-[13.5px] text-slate-900">{detail.label}</div><div className="text-[11.5px] text-slate-500">{detail.device_code ? <>📡 <b className="font-mono">{detail.device_code}</b> · </> : ''}{detail.tracker_provider}</div></div>
                <button onClick={() => setSel(null)} className="text-slate-400"><X className="h-4 w-4" /></button>
              </div>
              <div className="p-3 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-50 p-2"><div className={cx('text-[18px] font-extrabold', selUnit.speed_kmh > limitFor(selUnit) + 5 ? 'text-rose-600' : 'text-slate-900')}>{Math.round(selUnit.speed_kmh)}</div><div className="text-[10px] uppercase font-bold text-slate-400">km/h</div></div>
                  <div className="rounded-lg bg-slate-50 p-2"><div className="text-[13px] font-bold mt-1">{selUnit.status}</div><div className="text-[10px] uppercase font-bold text-slate-400">status</div></div>
                  <div className="rounded-lg bg-slate-50 p-2"><div className="text-[13px] font-bold mt-1">{selUnit.progress != null ? `${selUnit.progress}%` : `${Number(selUnit.odometer_km).toLocaleString()} km`}</div><div className="text-[10px] uppercase font-bold text-slate-400">{selUnit.progress != null ? 'trip' : 'odometer'}</div></div>
                </div>
                <KV items={[
                  detail.device_code && ['Tracker', <span className="font-mono text-[12px]">{detail.device_code} · IMEI {detail.imei}{detail.sim_number ? ` · ${detail.sim_network || ''} ${detail.sim_number}` : ''}</span>],
                  detail.rental_no && ['Rental', <span>{detail.rental_no} · due back <When d={detail.rental_due} /></span>],
                  detail.cargo && !detail.rental_no && ['Cargo', detail.cargo], detail.vin && ['Vehicle', `${detail.make} ${detail.model} · ${detail.color}`], detail.vin && ['VIN', <span className="font-mono text-[12px]">{detail.vin}</span>],
                  detail.owner_name && detail.unit_type === 'Customer Car' && ['Owner', `${detail.owner_name} · ${detail.booking_no}`], detail.transfer_no && ['Transfer', `${detail.transfer_no} · ${detail.from_name} → ${detail.to_name}`],
                  can('tracking.driver') && detail.driver_name && ['Driver', `${detail.driver_name}${detail.driver_phone ? ` · ${detail.driver_phone}` : ''}`], ['Branch', detail.branch_name],
                  ['Last ping', <When d={selUnit.last_ping} date={false} />], ['Position', `${Number(selUnit.lat).toFixed(4)}, ${Number(selUnit.lng).toFixed(4)}`],
                ]} />
                {detail.alerts?.length > 0 && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 p-2 space-y-1">
                    {detail.alerts.slice(0, 4).map((a) => <div key={a.id} className="text-[11.5px] text-rose-700 flex gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />{a.message}</div>)}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" icon={Crosshair} variant={follow ? 'dark' : 'outline'} onClick={() => setFollow((f) => !f)}>{follow ? 'Following' : 'Follow'}</Button>
                  <Gate f="tracking.trail"><span className="text-[11px] text-slate-500 flex items-center gap-1"><RouteIcon className="h-3.5 w-3.5" />Solid = travelled · dashed = planned</span></Gate>
                  <Button size="sm" perm="tracking.manage" onClick={() => api(`/tracking/units/${sel}/toggle`, { method: 'POST', body: { offline: selUnit.status !== 'Offline' } })}>{selUnit.status === 'Offline' ? 'Bring online' : 'Mark offline'}</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <p className="text-[11.5px] text-slate-400 mt-2">Demo positions are simulated in time-lapse along M-9, N-5/M-5, M-4 and M-2. In production they arrive from the tracker provider API (TPL Trakker etc.). Speed limits: 80 km/h in city, 110 km/h for heavy carriers on motorways. Test-drive cars raise a geofence alert beyond 6 km from the showroom.</p>
    </div>
  );
}
