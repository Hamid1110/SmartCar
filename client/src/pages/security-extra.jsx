import { useEffect, useMemo, useState } from 'react';
import { Save, RotateCcw, ToggleLeft, Upload, BadgeCheck, MessageCircle, Palette } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useBrand, applyBrandColor } from '../lib/auth.jsx';
import { Button, Badge, Toolbar, SearchInput, Select, Field, Input, Textarea, Toggle, Note, useAction, cx, Empty, Loading } from '../components/ui.jsx';

const KIND_TONE = { page: 'blue', tab: 'violet', button: 'slate', column: 'amber', widget: 'green', field: 'sky' };

// ======================== FEATURE PERMISSIONS ============================
export function FeaturePermissions() {
  const { can } = useAuth();
  const [run, busy] = useAction();
  const { data, reload } = useApi('/features');
  const { data: users } = useApi('/users');
  const [mode, setMode] = useState('role');
  const [roleId, setRoleId] = useState(2);
  const [userId, setUserId] = useState('');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [onlyOff, setOnlyOff] = useState(false);
  const [changes, setChanges] = useState({});
  const { data: uf, reload: reloadUser } = useApi(mode === 'user' && userId ? `/users/${userId}/features` : null, null, { skip: !(mode === 'user' && userId) });
  useEffect(() => { setChanges({}); }, [roleId, userId, mode]);
  if (!data) return <Loading />;
  const editable = can('security.features.edit');
  const role = data.roles.find((r) => r.id === Number(roleId));
  const isAdmin = mode === 'role' ? role?.code === 'admin' : uf?.user?.role_code === 'admin';

  const valueOf = (key) => {
    if (key in changes) {
      const c = changes[key];
      if (c !== null) return { on: c, state: 'changed' };
      const base = mode === 'role' ? role.values[key].def : uf.values[key].role;
      return { on: base, state: 'changed' };
    }
    if (mode === 'role') { const v = role.values[key]; return { on: v.effective, state: v.override === null ? 'default' : 'override' }; }
    if (!uf) return { on: false, state: 'default' };
    const v = uf.values[key]; return { on: v.effective, state: v.override === null ? 'default' : 'override' };
  };
  const moduleOff = (f) => mode === 'role' && role.code !== 'admin' && !role.moduleRead[f.module];
  const items = data.catalog.filter((f) => (!kind || f.kind === kind) && (!q || `${f.label} ${f.key} ${f.page}`.toLowerCase().includes(q.toLowerCase())) && (!onlyOff || !valueOf(f.key).on));
  const pages = [...new Set(items.map((f) => f.page))];
  const set = (key, v) => setChanges((c) => ({ ...c, [key]: v }));
  const save = () => run(() => api(mode === 'role' ? `/roles/${roleId}/features` : `/users/${userId}/features`, { method: 'PUT', body: { changes } }), `${Object.keys(changes).length} permission change(s) saved — applied live`)
    .then((r) => { if (r) { setChanges({}); reload(true); reloadUser(true); } });
  const total = data.catalog.length;
  const onCount = data.catalog.filter((f) => valueOf(f.key).on).length;

  return (
    <div>
      <div className="p-4 border-b border-slate-100 space-y-3">
        <Note>Switch every page, tab, button, column and widget on or off — per role, and override for a single user. A switched-off element disappears from the screen <b>and</b> the server refuses the action. Admin accounts always keep security settings so nobody gets locked out.</Note>
        <div className="flex flex-wrap items-end gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
            {[['role', 'By role'], ['user', 'By user (override)']].map(([v, l]) => <button key={v} onClick={() => setMode(v)} className={cx('h-8 px-3 rounded-md text-[12.5px] font-semibold', mode === v ? 'bg-slate-900 text-white' : 'text-slate-600')}>{l}</button>)}
          </div>
          {mode === 'role' ? (
            <div className="flex flex-wrap gap-1">{data.roles.map((r) => <button key={r.id} onClick={() => setRoleId(r.id)} className={cx('h-8 px-3 rounded-md text-[12.5px] font-semibold border', Number(roleId) === r.id ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-200 text-slate-600')}>{r.name}</button>)}</div>
          ) : (
            <Select className="w-72" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Choose a user" options={(users?.rows || []).map((u) => ({ value: u.id, label: `${u.full_name} · ${u.role_name}` }))} />
          )}
          <span className="text-[12.5px] text-slate-500">{(mode === 'role' || uf) && <><b className="text-emerald-700">{onCount}</b> on · <b className="text-rose-600">{total - onCount}</b> off of {total}</>}</span>
          {Object.keys(changes).length > 0 && editable && <div className="ml-auto flex gap-2"><Button icon={RotateCcw} onClick={() => setChanges({})}>Discard</Button><Button variant="primary" icon={Save} loading={busy} onClick={save}>Save {Object.keys(changes).length} change(s)</Button></div>}
        </div>
      </div>
      {mode === 'user' && !userId ? <Empty text="Pick a user to override individual permissions" icon={ToggleLeft} /> : (
        <>
          <Toolbar>
            <SearchInput value={q} onChange={setQ} placeholder="Search e.g. export, discount, cost" />
            <Select className="w-36" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="All element types" options={['page', 'tab', 'button', 'column', 'widget', 'field']} />
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={onlyOff} onChange={(e) => setOnlyOff(e.target.checked)} />Show only switched-off</label>
            {isAdmin && <Badge tone="dark">Administrator — everything on</Badge>}
          </Toolbar>
          <div className="divide-y divide-slate-100">
            {pages.map((pg) => {
              const list = items.filter((f) => f.page === pg);
              return (
                <div key={pg} className="px-4 py-3">
                  <div className="flex items-center gap-2 mb-2">
                    <h4 className="text-[13px] font-bold text-slate-800">{pg}</h4><span className="text-[11px] text-slate-400">{list.filter((f) => valueOf(f.key).on).length}/{list.length} on</span>
                    {editable && !isAdmin && <div className="ml-auto flex gap-1">
                      <Button size="xs" onClick={() => list.forEach((f) => !moduleOff(f) && set(f.key, true))}>All on</Button>
                      <Button size="xs" onClick={() => list.forEach((f) => set(f.key, false))}>All off</Button>
                      <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => list.forEach((f) => set(f.key, null))}>Reset</Button></div>}
                  </div>
                  <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1">
                    {list.map((f) => {
                      const v = valueOf(f.key);
                      const off = moduleOff(f);
                      return (
                        <div key={f.key} className={cx('flex items-center gap-2.5 py-1.5 px-2 rounded-lg', v.state === 'changed' ? 'bg-amber-50' : v.state === 'override' ? 'bg-brand-50/60' : '')}>
                          <Toggle checked={v.on && !off} disabled={!editable || isAdmin || off} onChange={(x) => set(f.key, x)} />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] text-slate-800 truncate">{f.label}</div>
                            <div className="text-[10.5px] text-slate-400 font-mono truncate">{f.key}</div>
                          </div>
                          <Badge tone={KIND_TONE[f.kind]}>{f.kind}</Badge>
                          {off ? <span className="text-[10px] text-rose-500 w-14 text-right">module off</span> : v.state === 'override' ? <button title="Reset to default" disabled={!editable} onClick={() => set(f.key, null)} className="text-[10px] text-brand-600 w-14 text-right font-semibold">custom ↺</button> : <span className="text-[10px] text-slate-400 w-14 text-right">{v.state === 'changed' ? 'unsaved' : 'default'}</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ======================== COMPANY BRANDING ===============================
export function Branding() {
  const brand = useBrand();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState(null);
  useEffect(() => { if (brand.company_name && !f) setF(brand); }, [brand, f]);
  if (!f) return <Loading />;
  const edit = can('security.branding.edit');
  const s = (k, v) => setF({ ...f, [k]: v });
  const logo = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 300000) return alert('Please use an image under 300 KB');
    const r = new FileReader();
    r.onload = () => s('logo_data', r.result);
    r.readAsDataURL(file);
  };
  const save = () => run(() => api('/settings', { method: 'PUT', body: Object.fromEntries(Object.entries(f).filter(([k]) => !['id', 'updated_at', 'reload'].includes(k))) }), 'Branding saved — applied everywhere').then(() => brand.reload?.());
  const sample = `Assalam-o-Alaikum Ahmed! Your booking BK-001602 for Honda Civic RS is confirmed.\n${f.message_signature || ''}`;
  return (
    <div className="p-4 grid xl:grid-cols-[1fr_360px] gap-5">
      <div className="space-y-5">
        <section>
          <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-400 mb-2">Identity</h4>
          <div className="grid md:grid-cols-3 gap-3">
            <Field label="Registered company name" className="md:col-span-2"><Input value={f.company_name || ''} disabled={!edit} onChange={(e) => s('company_name', e.target.value)} /></Field>
            <Field label="Sidebar name"><Input value={f.short_name || ''} disabled={!edit} onChange={(e) => s('short_name', e.target.value.toUpperCase())} /></Field>
            <Field label="Logo letters" hint="Shown when no logo image"><Input maxLength={4} value={f.logo_text || ''} disabled={!edit} onChange={(e) => s('logo_text', e.target.value.toUpperCase())} /></Field>
            <Field label="Tagline" className="md:col-span-2"><Input value={f.tagline || ''} disabled={!edit} onChange={(e) => s('tagline', e.target.value)} /></Field>
            <Field label="Brand colour"><div className="flex gap-2"><input type="color" disabled={!edit} value={f.primary_color} onChange={(e) => { s('primary_color', e.target.value); applyBrandColor(e.target.value); }} className="h-9 w-12 rounded border border-slate-200" /><Input value={f.primary_color} disabled={!edit} onChange={(e) => s('primary_color', e.target.value)} /></div></Field>
            <Field label="Logo image (PNG/JPG, < 300 KB)" className="md:col-span-2">
              <div className="flex items-center gap-3">
                {f.logo_data ? <img src={f.logo_data} className="h-10 w-10 rounded-lg object-cover border" alt="" /> : <div className="h-10 w-10 rounded-lg bg-brand-600 text-white font-extrabold flex items-center justify-center">{f.logo_text}</div>}
                {edit && <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold cursor-pointer hover:bg-slate-50"><Upload className="h-4 w-4" />Upload<input type="file" accept="image/*" className="hidden" onChange={logo} /></label>}
                {edit && f.logo_data && <Button size="sm" variant="ghost" onClick={() => s('logo_data', null)}>Remove</Button>}
              </div>
            </Field>
          </div>
        </section>
        <section>
          <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-400 mb-2">Tax & contact (printed on invoices)</h4>
          <div className="grid md:grid-cols-3 gap-3">
            <Field label="NTN"><Input value={f.ntn || ''} disabled={!edit} onChange={(e) => s('ntn', e.target.value)} /></Field>
            <Field label="STRN"><Input value={f.strn || ''} disabled={!edit} onChange={(e) => s('strn', e.target.value)} /></Field>
            <Field label="UAN"><Input value={f.uan || ''} disabled={!edit} onChange={(e) => s('uan', e.target.value)} /></Field>
            <Field label="Head office" className="md:col-span-2"><Input value={f.head_office || ''} disabled={!edit} onChange={(e) => s('head_office', e.target.value)} /></Field>
            <Field label="Email"><Input value={f.email || ''} disabled={!edit} onChange={(e) => s('email', e.target.value)} /></Field>
            <Field label="Website"><Input value={f.website || ''} disabled={!edit} onChange={(e) => s('website', e.target.value)} /></Field>
            <Field label="Invoice footer" className="md:col-span-2"><Input value={f.invoice_footer || ''} disabled={!edit} onChange={(e) => s('invoice_footer', e.target.value)} /></Field>
          </div>
        </section>
        <section>
          <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-400 mb-2">Company WhatsApp</h4>
          <div className="grid md:grid-cols-3 gap-3">
            <Field label="WhatsApp business number"><Input value={f.whatsapp_number || ''} disabled={!edit} onChange={(e) => s('whatsapp_number', e.target.value)} /></Field>
            <Field label="Display name"><Input value={f.whatsapp_display_name || ''} disabled={!edit} onChange={(e) => s('whatsapp_display_name', e.target.value)} /></Field>
            <Field label="Business hours"><Input value={f.whatsapp_hours || ''} disabled={!edit} onChange={(e) => s('whatsapp_hours', e.target.value)} /></Field>
            <Field label="About" className="md:col-span-2"><Input value={f.whatsapp_about || ''} disabled={!edit} onChange={(e) => s('whatsapp_about', e.target.value)} /></Field>
            <label className="flex items-center gap-3 text-[13px] mt-6"><Toggle checked={!!f.whatsapp_verified} disabled={!edit} onChange={(v) => s('whatsapp_verified', v)} />Verified business badge</label>
            <Field label="Signature added to every message" className="md:col-span-3"><Input value={f.message_signature || ''} disabled={!edit} onChange={(e) => s('message_signature', e.target.value)} /></Field>
          </div>
        </section>
        <section>
          <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-400 mb-2">Finance policy</h4>
          <div className="grid md:grid-cols-4 gap-3">
            <Field label="KIBOR (6-month) %"><Input type="number" step="0.01" value={f.kibor_rate} disabled={!edit} onChange={(e) => s('kibor_rate', e.target.value)} /></Field>
            <Field label="Late-delivery spread %" hint="KIBOR + this"><Input type="number" step="0.01" value={f.late_delivery_spread} disabled={!edit} onChange={(e) => s('late_delivery_spread', e.target.value)} /></Field>
            <Field label="Late charge % per day"><Input type="number" step="0.001" value={f.late_fee_daily_pct} disabled={!edit} onChange={(e) => s('late_fee_daily_pct', e.target.value)} /></Field>
            <Field label="Grace days"><Input type="number" value={f.grace_days} disabled={!edit} onChange={(e) => s('grace_days', e.target.value)} /></Field>
          </div>
        </section>
        {edit && <Button variant="primary" icon={Save} loading={busy} onClick={save}>Save branding</Button>}
      </div>
      <div className="space-y-4">
        <div className="text-[12px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"><Palette className="h-3.5 w-3.5" />Live preview</div>
        <div className="rounded-xl bg-navy-900 p-4 flex items-center gap-3">
          {f.logo_data ? <img src={f.logo_data} className="h-9 w-9 rounded-lg object-cover bg-white" alt="" /> : <div className="h-9 w-9 rounded-lg flex items-center justify-center text-white font-extrabold text-[13px]" style={{ background: f.primary_color }}>{f.logo_text}</div>}
          <div><div className="text-white font-extrabold">{f.short_name}</div><div className="text-[10px] font-bold tracking-[0.18em]" style={{ color: f.primary_color }}>ERP SYSTEM</div></div>
        </div>
        <WhatsAppPhone brand={f} messages={[{ text: sample, out: true }]} />
      </div>
    </div>
  );
}

/** WhatsApp-style business chat preview, branded with the company profile. */
export function WhatsAppPhone({ brand, messages = [], title }) {
  return (
    <div className="rounded-[26px] border-[6px] border-slate-800 overflow-hidden shadow-xl bg-[#efe7dd] max-w-[340px]">
      <div className="bg-[#075e54] text-white px-3 py-2.5 flex items-center gap-2.5">
        {brand.logo_data ? <img src={brand.logo_data} className="h-9 w-9 rounded-full object-cover bg-white" alt="" /> : <div className="h-9 w-9 rounded-full flex items-center justify-center font-extrabold text-[12px]" style={{ background: brand.primary_color }}>{brand.logo_text}</div>}
        <div className="min-w-0">
          <div className="font-semibold text-[14px] flex items-center gap-1 truncate">{title || brand.whatsapp_display_name}{brand.whatsapp_verified && <BadgeCheck className="h-4 w-4 text-[#25d366] fill-white shrink-0" />}</div>
          <div className="text-[11px] text-emerald-100 truncate">{brand.whatsapp_verified ? 'Official business account' : 'Business account'} · {brand.whatsapp_number}</div>
        </div>
        <MessageCircle className="h-5 w-5 ml-auto opacity-80" />
      </div>
      <div className="px-3 py-3 space-y-2 min-h-[220px] max-h-[440px] overflow-y-auto">
        <div className="mx-auto w-fit bg-[#fff5c4] text-[10.5px] text-slate-600 rounded-md px-2 py-1 text-center max-w-[90%]">{brand.whatsapp_about}<br />{brand.whatsapp_hours}</div>
        {messages.map((m, i) => (
          <div key={i} className={cx('max-w-[85%] rounded-lg px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap shadow-sm', m.out ? 'ml-auto bg-[#dcf8c6]' : 'bg-white')}>
            {m.text}
            <div className="text-[9.5px] text-slate-500 text-right mt-0.5">{m.time || 'now'} {m.out && <span className="text-sky-500">✓✓</span>}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
