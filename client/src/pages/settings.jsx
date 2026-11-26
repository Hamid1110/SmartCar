import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Radio, Wrench, Archive, MapPinned, Cpu } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta } from '../lib/auth.jsx';
import { num } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Field, Input, Textarea, Stat, Note, useAction, Tabs, When, Term, cx } from '../components/ui.jsx';
import { Branding } from './security-extra.jsx';

const NETWORKS = ['Jazz', 'Zong', 'Telenor', 'Ufone', 'Onic'];

function TrackerDevices() {
  const meta = useMeta();
  const nav = useNavigate();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState({});
  const [edit, setEdit] = useState(null);
  const { data, loading, reload } = useApi('/trackers', f, { topics: ['trackers', 'rentals', 'tracking'] });
  const C = Object.fromEntries((data?.counts || []).map((c) => [c.status, Number(c.count)]));
  const save = () => run(() => (edit.id ? api(`/trackers/${edit.id}`, { method: 'PATCH', body: edit }) : api('/trackers', { method: 'POST', body: edit })),
    (t) => (edit.id ? `${t.device_code} updated` : `Tracker ${t.device_code} added — it can now be chosen when renting out a car`)).then((r) => { if (r) { setEdit(null); reload(true); } });
  const setStatus = (t, status) => run(() => api(`/trackers/${t.id}`, { method: 'PATCH', body: { status } }), `${t.device_code} marked ${status}`).then(() => reload(true));
  return (
    <>
      <div className="p-4 border-b border-slate-100 space-y-3">
        <Note>Register every GPS <Term k="Tracker">tracker</Term> the company owns. When a car is given out on rent the staff must pick one <b>Available</b> tracker; it then shows live on the <b>Live Fleet Map</b> until the car comes back.</Note>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Available (ready to fit)" value={num(C.Available || 0)} icon={Radio} tone="green" onClick={() => setF({ ...f, status: 'Available' })} />
          <Stat label="Fitted / on the road" value={num(C.Assigned || 0)} icon={MapPinned} tone="blue" onClick={() => setF({ ...f, status: 'Assigned' })} />
          <Stat label="Faulty / in repair" value={num(C.Faulty || 0)} icon={Wrench} tone="rose" onClick={() => setF({ ...f, status: 'Faulty' })} />
          <Stat label="Retired" value={num(C.Retired || 0)} icon={Archive} onClick={() => setF({ ...f, status: 'Retired' })} />
        </div>
      </div>
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Device code, IMEI, SIM, vehicle" />
        <Select className="w-36" value={f.status || ''} onChange={(e) => setF({ ...f, status: e.target.value })} placeholder="Any status" options={['Available', 'Assigned', 'Faulty', 'Retired']} />
        <Select className="w-40" value={f.provider || ''} onChange={(e) => setF({ ...f, provider: e.target.value })} placeholder="All providers" options={data?.providers || []} />
        <Select className="w-48" value={f.branch_id || ''} onChange={(e) => setF({ ...f, branch_id: e.target.value })} placeholder="All branches" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} />
        <Button className="ml-auto" perm="settings.trackers.edit" variant="primary" icon={Plus} onClick={() => setEdit({ provider: 'TPL Trakker', sim_network: 'Jazz', branch_id: '' })}>Add tracker</Button>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} empty="No trackers match" rowClass={(t) => (t.status === 'Faulty' ? 'bg-rose-50/40' : '')} columns={[
        { key: 'device_code', label: 'Tracker', render: (t) => <div className="flex items-center gap-2"><Cpu className="h-4 w-4 text-slate-400" /><div><div className="font-semibold font-mono">{t.device_code}</div><div className="text-[11px] text-slate-400">{t.model}</div></div></div> },
        { key: 'imei', label: 'IMEI', render: (t) => <span className="font-mono text-[12px]">{t.imei}</span> },
        { key: 'sim', label: 'SIM', render: (t) => <div className="text-[12px]"><div>{t.sim_number || '—'}</div><div className="text-slate-400">{t.sim_network}</div></div> },
        { key: 'provider', label: 'Provider' },
        { key: 'branch_name', label: 'Kept at', render: (t) => t.branch_name || <span className="text-slate-400">HQ</span> },
        { key: 'unit', label: 'Fitted to', render: (t) => t.unit_label
          ? <button className="text-left hover:text-brand-700" onClick={() => nav('/fleet')}><div className="font-medium">{t.unit_label}</div><div className="text-[11px] text-slate-400">{t.rental_no ? `Rental ${t.rental_no}` : t.unit_type} · ping <When d={t.last_ping} date={false} /></div></button>
          : <span className="text-slate-400">— not fitted —</span> },
        { key: 'status', label: 'Status', render: (t) => <StatusBadge status={t.status} /> },
        { key: 'a', label: '', render: (t) => can('settings.trackers.edit') && (
          <div className="flex gap-1 justify-end">
            <Button size="xs" onClick={() => setEdit({ ...t })}>Edit</Button>
            {t.status === 'Available' && <Button size="xs" variant="ghost" className="text-rose-600" onClick={() => setStatus(t, 'Faulty')}>Faulty</Button>}
            {t.status === 'Faulty' && <Button size="xs" variant="ghost" className="text-emerald-700" onClick={() => setStatus(t, 'Available')}>Repaired</Button>}
            {['Available', 'Faulty'].includes(t.status) && <Button size="xs" variant="ghost" onClick={() => setStatus(t, 'Retired')}>Retire</Button>}
          </div>) },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit tracker ${edit.device_code}` : 'Add tracker device'}
        subtitle="IMEI is printed on the device label (15 digits)"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{edit?.id ? 'Save' : 'Add tracker'}</Button></>}>
        {edit && <div className="grid grid-cols-2 gap-3">
          <Field label="Device code" hint={edit.id ? '' : 'Leave blank to auto-number (TRK-00xx)'}><Input value={edit.device_code || ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, device_code: e.target.value })} /></Field>
          <Field label="IMEI" required><Input value={edit.imei || ''} maxLength={15} onChange={(e) => setEdit({ ...edit, imei: e.target.value.replace(/\D/g, '') })} placeholder="356938035643809" /></Field>
          <Field label="Provider" required><Select value={edit.provider} onChange={(e) => setEdit({ ...edit, provider: e.target.value })} options={data?.providers || []} /></Field>
          <Field label="Model"><Input value={edit.model || ''} onChange={(e) => setEdit({ ...edit, model: e.target.value })} placeholder="e.g. Teltonika FMB920" /></Field>
          <Field label="SIM number"><Input value={edit.sim_number || ''} onChange={(e) => setEdit({ ...edit, sim_number: e.target.value })} placeholder="+92300…" /></Field>
          <Field label="SIM network"><Select value={edit.sim_network || ''} onChange={(e) => setEdit({ ...edit, sim_network: e.target.value })} options={NETWORKS} /></Field>
          <Field label="Kept at branch" className="col-span-2"><Select value={edit.branch_id || ''} onChange={(e) => setEdit({ ...edit, branch_id: e.target.value })} placeholder="HQ / unassigned" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} /></Field>
          <Field label="Notes" className="col-span-2"><Textarea value={edit.notes || ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        </div>}
      </Modal>
    </>
  );
}

export default function Settings() {
  const [tab, setTab] = useState('trackers');
  return (
    <div>
      <PageHeader title="Settings" subtitle="Tracker devices used for rentals and the live map, and company branding" />
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'trackers', label: 'Tracker devices', perm: 'settings.trackers.view' }, { value: 'branding', label: 'Company branding', perm: 'security.branding.view' }]} />
        {tab === 'trackers' && <TrackerDevices />}
        {tab === 'branding' && <Branding />}
      </Card>
    </div>
  );
}
