import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Megaphone, Plus, Pin, PinOff, Trash2, Sparkles, Bot, User, Code2, Radio, Pencil } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta, useBrand } from '../lib/auth.jsx';
import { WhatsAppPhone } from './security-extra.jsx';
import { pkr, num, dt, ago, date, today, waLink } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Field, Input, Textarea, Loading, Stat, Note, useAction, cx, Tabs, Empty, Money, When, SortToggle } from '../components/ui.jsx';
import { Bars } from '../components/charts.jsx';
import { useList } from './crm.jsx';

// ======================== WHATSAPP / SMS =================================
function CustomerPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const { data } = useApi(q.length >= 2 ? '/customers' : null, { q, pageSize: 8 }, { skip: q.length < 2 });
  return (
    <div className="relative">
      <Input value={value ? `${value.full_name} · ${value.phone}` : q} onChange={(e) => { onChange(null); setQ(e.target.value); }} placeholder="Search customer by name / phone" />
      {!value && q.length >= 2 && data?.rows?.length > 0 && (
        <div className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
          {data.rows.map((c) => <button key={c.id} onClick={() => { onChange(c); setQ(''); }} className="w-full text-left px-3 py-2 hover:bg-slate-50 text-[13px]"><b>{c.full_name}</b> <span className="text-slate-500">{c.phone} · {c.city}</span></button>)}
        </div>
      )}
    </div>
  );
}

export function Messages() {
  const meta = useMeta();
  const { user } = useAuth();
  const [f, set] = useList({ pageSize: 40 });
  const [compose, setCompose] = useState(null);
  const [blast, setBlast] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/messages', f, { topics: ['tools', 'crm', 'installments'] });
  const brand = useBrand();
  const [tplEdit, setTplEdit] = useState(null);
  const { data: tpls, reload: reloadT } = useApi('/messages/templates', null, { topics: ['tools'] });
  const tpl = (tpls?.rows || meta.templates).find((t) => t.code === compose?.template_code);
  const preview = compose ? (compose.body || (tpl ? tpl.body.replace('{name}', compose.customer?.full_name || 'Customer').replace('{branch}', user.branch_name || 'Smart Car') : '')) : '';
  return (
    <div>
      <PageHeader title="Company WhatsApp & SMS" subtitle="Automated booking confirmations, test-drive reminders, receipts, installment reminders and ‘car ready’ alerts"
        actions={<><Button perm="tools.messages.broadcast" icon={Megaphone} onClick={() => setBlast({ priority: 'Hot', body: 'Assalam-o-Alaikum {name}! Exclusive month-end offer at Smart Car — free 1-year PPF on bookings this week. Reply YES to schedule a visit.' })}>Broadcast</Button>
          <Button perm="tools.messages.send" variant="primary" icon={MessageCircle} onClick={() => setCompose({ channel: 'WhatsApp', template_code: '' })}>New message</Button></>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="Sent today" value={num(data?.stats?.today)} icon={Send} tone="blue" /><Stat label="WhatsApp" value={num(data?.stats?.whatsapp)} icon={MessageCircle} tone="green" />
        <Stat label="SMS" value={num(data?.stats?.sms)} tone="violet" /><Stat label="Failed" value={num(data?.stats?.failed)} tone="rose" />
      </div>
      <div className="grid xl:grid-cols-[1fr_320px] gap-4">
        <Card pad={false}>
          <Toolbar>
            <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Message, phone, customer" />
            <Select className="w-32" value={f.channel || ''} onChange={(e) => set('channel', e.target.value)} placeholder="Channel" options={['WhatsApp', 'SMS']} />
            <Select className="w-52" value={f.template || ''} onChange={(e) => set('template', e.target.value)} placeholder="All templates" options={(tpls?.rows || meta.templates).map((t) => ({ value: t.code, label: t.name }))} />
            <SortToggle value={f.order || 'desc'} onChange={(v) => set('order', v)} />
          </Toolbar>
          <DataTable dense loading={loading} rows={data?.rows} columns={[
            { key: 'created_at', label: 'Sent', render: (r) => <div className="text-[12px]"><When d={r.created_at} /><div className="text-slate-400">{r.sent_by_name || 'Automated'}</div></div> },
            { key: 'channel', label: 'Channel', render: (r) => <Badge tone={r.channel === 'WhatsApp' ? 'green' : 'blue'}>{r.channel}</Badge> },
            { key: 'to', label: 'To', render: (r) => <div className="text-[12px]"><div className="font-semibold">{r.customer_name || '—'}</div><div className="text-slate-400">{r.to_phone}</div></div> },
            { key: 'body', label: 'Message', render: (r) => <div className="text-[12px] text-slate-600 max-w-lg line-clamp-2">{r.body}</div> },
            { key: 'template_code', label: 'Template', render: (r) => r.template_code ? <span className="font-mono text-[11px]">{r.template_code}</span> : '—' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]} />
          <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
        </Card>
        <div className="space-y-4">
        <WhatsAppPhone brand={brand} messages={(data?.rows || []).filter((m) => m.channel === 'WhatsApp').slice(0, 4).reverse().map((m) => ({ text: m.body, out: true, time: new Date(m.created_at).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' }) }))} />
        <Card title="Templates" subtitle="Used automatically by workflows · company signature is added to every message">
          <div className="space-y-3">{(tpls?.rows || meta.templates).map((t) => (
            <div key={t.code} className="rounded-lg border border-slate-200 p-2.5"><div className="flex items-center gap-2"><Badge tone={t.channel === 'WhatsApp' ? 'green' : 'blue'}>{t.channel}</Badge><span className="text-[12.5px] font-semibold">{t.name}</span></div><p className="text-[11.5px] text-slate-500 mt-1.5">{t.body}</p><Button perm="tools.templates.edit" size="xs" className="mt-1.5" onClick={() => setTplEdit({ ...t })}>Edit</Button></div>
          ))}</div>
        </Card>
        </div>
      </div>
      <Modal open={!!compose} onClose={() => setCompose(null)} title="Send message"
        footer={<><Button onClick={() => setCompose(null)}>Cancel</Button><Button variant="primary" icon={Send} loading={busy} onClick={() => run(() => api('/messages', { method: 'POST', body: { channel: compose.channel, customer_id: compose.customer?.id, to_phone: compose.customer ? undefined : compose.to_phone, template_code: compose.body ? undefined : compose.template_code, body: compose.body || undefined } }), 'Message logged').then((r) => { if (r) { if (compose.channel === 'WhatsApp') window.open(r.wa_link, '_blank'); setCompose(null); reload(true); } })}>Send{compose?.channel === 'WhatsApp' ? ' via WhatsApp' : ''}</Button></>}>
        {compose && <div className="space-y-3">
          <Field label="Channel"><Select value={compose.channel} onChange={(e) => setCompose({ ...compose, channel: e.target.value })} options={['WhatsApp', 'SMS']} /></Field>
          <Field label="Customer"><CustomerPicker value={compose.customer} onChange={(c) => setCompose({ ...compose, customer: c })} /></Field>
          {!compose.customer && <Field label="…or phone number"><Input value={compose.to_phone || ''} onChange={(e) => setCompose({ ...compose, to_phone: e.target.value })} placeholder="+923001234567" /></Field>}
          <Field label="Template"><Select value={compose.template_code} onChange={(e) => setCompose({ ...compose, template_code: e.target.value, body: '' })} placeholder="Free text" options={meta.templates.map((t) => ({ value: t.code, label: t.name }))} /></Field>
          <Field label="Message"><Textarea value={compose.body || preview} onChange={(e) => setCompose({ ...compose, body: e.target.value })} className="min-h-[110px]" /></Field>
          <Note>WhatsApp opens <code>wa.me</code> with the text pre-filled (Business API gateway can replace this in production); every message is logged against the customer.</Note>
        </div>}
      </Modal>
      <Modal open={!!tplEdit} onClose={() => setTplEdit(null)} title={`Edit template · ${tplEdit?.name}`} subtitle="Placeholders like {name}, {booking_no}, {amount} are filled automatically"
        footer={<><Button onClick={() => setTplEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api(`/messages/templates/${tplEdit.code}`, { method: 'PUT', body: tplEdit }), 'Template saved').then((r) => { if (r) { setTplEdit(null); reloadT(true); } })}>Save</Button></>}>
        {tplEdit && <div className="space-y-3"><Field label="Name"><Input value={tplEdit.name} onChange={(e) => setTplEdit({ ...tplEdit, name: e.target.value })} /></Field><Field label="Message"><Textarea className="min-h-[140px]" value={tplEdit.body} onChange={(e) => setTplEdit({ ...tplEdit, body: e.target.value })} /></Field>
          <WhatsAppPhone brand={brand} messages={[{ text: `${tplEdit.body}\n${brand.message_signature || ''}`, out: true }]} /></div>}
      </Modal>
      <Modal open={!!blast} onClose={() => setBlast(null)} title="Broadcast to open leads" subtitle="Personalised with {name}"
        footer={<><Button onClick={() => setBlast(null)}>Cancel</Button><Button variant="primary" icon={Megaphone} loading={busy} onClick={() => run(() => api('/messages/broadcast', { method: 'POST', body: blast }), (r) => `Sent to ${r.sent} customer(s)`).then((r) => { if (r) { setBlast(null); reload(true); } })}>Send broadcast</Button></>}>
        {blast && <div className="grid grid-cols-2 gap-3">
          <Field label="Priority"><Select value={blast.priority || ''} onChange={(e) => setBlast({ ...blast, priority: e.target.value })} placeholder="All" options={['Hot', 'Warm', 'Cold']} /></Field>
          <Field label="Model interest"><Select value={blast.model_id || ''} onChange={(e) => setBlast({ ...blast, model_id: e.target.value })} placeholder="Any model" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
          {!user.branch_id && <Field label="Branch" className="col-span-2"><Select value={blast.branch_id || ''} onChange={(e) => setBlast({ ...blast, branch_id: e.target.value })} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>}
          <Field label="Message" className="col-span-2"><Textarea value={blast.body} onChange={(e) => setBlast({ ...blast, body: e.target.value })} className="min-h-[110px]" /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== CAMPAIGNS ======================================
export function Campaigns() {
  const meta = useMeta();
  const { can } = useAuth();
  const [run, busy] = useAction();
  const [add, setAdd] = useState(null);
  const { data, reload } = useApi('/campaigns', null, { topics: ['tools', 'crm'] });
  return (
    <div>
      <PageHeader title="Campaigns & Ad Tracker" subtitle="Lead sources (PakWheels, Meta, YouTube, walk-in…) → cost per lead and conversion per campaign"
        actions={<Button perm="tools.campaigns.create" variant="primary" icon={Plus} onClick={() => setAdd({ source: 'Facebook', start_date: today(), budget: 300000 })}>New campaign</Button>} />
      {data && <>
        <div className="grid xl:grid-cols-2 gap-4 mb-5">
          <Card title="Leads by source · 90 days"><Bars data={data.sources} x="source" height={240} series={[{ key: 'leads', label: 'Leads' }, { key: 'converted', label: 'Converted', color: '#059669' }]} /></Card>
          <Card title="Conversion rate by source" pad={false}><DataTable dense rows={data.sources} columns={[{ key: 'source', label: 'Source' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' }, { key: 'conversion', label: 'Rate', align: 'right', render: (r) => <b>{r.conversion}%</b> }]} /></Card>
        </div>
        <Card title="Campaigns" pad={false}>
          <DataTable rows={data.rows} columns={[
            { key: 'name', label: 'Campaign', render: (r) => <div><div className="font-semibold">{r.name}</div><div className="text-[11px] text-slate-400">{date(r.start_date)} → {date(r.end_date)}</div></div> },
            { key: 'source', label: 'Source', render: (r) => <Badge tone="sky">{r.source}</Badge> }, { key: 'target', label: 'Target', render: (r) => r.model ? `${r.make} ${r.model}` : r.branch_name || 'All' },
            { key: 'spend', label: 'Spend / budget', render: (r) => <span className="text-[12px]"><Money v={r.spend} kind="out" compact /> / <Money v={r.budget} kind="muted" compact /></span> },
            { key: 'leads', label: 'Leads', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' },
            { key: 'cpl', label: 'Cost / lead', align: 'right', render: (r) => r.cpl ? pkr(r.cpl) : '—' },
            { key: 'roi', label: 'ROI*', align: 'right', render: (r) => r.roi != null ? <b className={r.roi >= 1 ? 'text-emerald-700' : 'text-rose-600'}>{r.roi}×</b> : '—' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'a', label: '', render: (r) => r.status !== 'Ended' && <Button perm="tools.campaigns.toggle" size="xs" onClick={() => run(() => api(`/campaigns/${r.id}`, { method: 'PATCH', body: { status: r.status === 'Active' ? 'Paused' : 'Active' } })).then(() => reload(true))}>{r.status === 'Active' ? 'Pause' : 'Resume'}</Button> },
          ]} />
          <p className="text-[11px] text-slate-400 px-4 py-2">*ROI = estimated dealer margin (6%) on delivered revenue ÷ spend</p>
        </Card>
      </>}
      <Modal open={!!add} onClose={() => setAdd(null)} title="New campaign"
        footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/campaigns', { method: 'POST', body: add }), 'Campaign created').then((r) => { if (r) { setAdd(null); reload(true); } })}>Create</Button></>}>
        {add && <div className="grid grid-cols-2 gap-3">
          <Field label="Name" className="col-span-2"><Input value={add.name || ''} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
          <Field label="Source"><Select value={add.source} onChange={(e) => setAdd({ ...add, source: e.target.value })} options={meta.enums.sources} /></Field>
          <Field label="Model"><Select value={add.model_id || ''} onChange={(e) => setAdd({ ...add, model_id: e.target.value })} placeholder="All models" options={meta.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model} ${m.variant}` }))} /></Field>
          <Field label="Budget"><Input type="number" value={add.budget} onChange={(e) => setAdd({ ...add, budget: e.target.value })} /></Field>
          <Field label="Branch"><Select value={add.branch_id || ''} onChange={(e) => setAdd({ ...add, branch_id: e.target.value })} placeholder="All" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} /></Field>
          <Field label="Start"><Input type="date" value={add.start_date} onChange={(e) => setAdd({ ...add, start_date: e.target.value })} /></Field>
          <Field label="End"><Input type="date" value={add.end_date || ''} onChange={(e) => setAdd({ ...add, end_date: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== DAILY LOG (Personal Book) =======================
const TAG_TONE = { Handover: 'blue', 'VIP Client': 'amber', Issue: 'rose', Reminder: 'violet', General: 'slate' };
export function DailyLog() {
  const [tag, setTag] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const { data, reload } = useApi('/daily-logs', { tag, q }, { topics: ['tools'] });
  const save = () => run(() => edit.id ? api(`/daily-logs/${edit.id}`, { method: 'PATCH', body: edit }) : api('/daily-logs', { method: 'POST', body: edit }), 'Saved').then((r) => { if (r) { setEdit(null); reload(true); } });
  return (
    <div>
      <PageHeader title="Manager Daily Log" subtitle="Private shift notebook — handover notes are shared with your branch"
        actions={<Button perm="tools.dailylog.create" variant="primary" icon={Plus} onClick={() => setEdit({ title: '', body: '', tag: 'General', log_date: today() })}>New note</Button>} />
      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search notes" />
        {['', 'Handover', 'VIP Client', 'Issue', 'Reminder', 'General'].map((t) => <Button key={t} size="sm" variant={tag === t ? 'dark' : 'outline'} onClick={() => setTag(t)}>{t || 'All'}</Button>)}
      </div>
      {!data ? <Loading /> : !data.rows.length ? <Card><Empty text="No notes yet" /></Card> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {data.rows.map((n) => (
            <div key={n.id} className={cx('rounded-xl border p-4 bg-white shadow-card flex flex-col', n.is_pinned ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200')}>
              <div className="flex items-center gap-2"><Badge tone={TAG_TONE[n.tag]}>{n.tag}</Badge><span className="text-[11px] text-slate-400">{date(n.log_date)}</span>
                {n.mine && <div className="ml-auto flex gap-1">
                  <button className="text-slate-400 hover:text-amber-600" onClick={() => run(() => api(`/daily-logs/${n.id}`, { method: 'PATCH', body: { is_pinned: !n.is_pinned } })).then(() => reload(true))}>{n.is_pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}</button>
                  <button className="text-slate-400 hover:text-brand-600" onClick={() => setEdit({ ...n })}><Pencil className="h-4 w-4" /></button>
                  <button className="text-slate-400 hover:text-rose-600" onClick={() => run(() => api(`/daily-logs/${n.id}`, { method: 'DELETE' }), 'Deleted').then(() => reload(true))}><Trash2 className="h-4 w-4" /></button></div>}
              </div>
              <div className="font-bold text-slate-800 mt-2">{n.title}</div>
              <p className="text-[13px] text-slate-600 mt-1 whitespace-pre-wrap flex-1">{n.body}</p>
              <div className="text-[11px] text-slate-400 mt-3">{n.author}{n.branch_name ? ` · ${n.branch_name}` : ''}</div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit note' : 'New note'} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!edit?.title} onClick={save}>Save</Button></>}>
        {edit && <div className="space-y-3">
          <Field label="Title"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Tag"><Select value={edit.tag} onChange={(e) => setEdit({ ...edit, tag: e.target.value })} options={Object.keys(TAG_TONE)} /></Field>
            {!edit.id && <Field label="Date"><Input type="date" value={edit.log_date} onChange={(e) => setEdit({ ...edit, log_date: e.target.value })} /></Field>}</div>
          <Field label="Details"><Textarea value={edit.body || ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} className="min-h-[140px]" /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ======================== AI ASSISTANT ===================================
const SUGGEST = ['Show available Honda Civic RS units in Islamabad', 'How many hot leads in Lahore this week?', 'Low stock oil filters', 'Overdue installments in Karachi',
  'Sales this month Toyota', 'Top consultants', 'Aged stock Corolla', 'Workshop load', 'Pending approvals', 'Overdue deliveries', 'Available white Alto VXR in Karachi'];
export function Assistant() {
  const [msgs, setMsgs] = useState([{ role: 'bot', text: 'Assalam-o-Alaikum! Ask me about stock, leads, sales, recovery, parts, workshop or approvals. I only read from role-safe database views — I can never change data.' }]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs]);
  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (!question) return;
    setQ(''); setMsgs((m) => [...m, { role: 'user', text: question }]); setBusy(true);
    try { const r = await api('/assistant', { method: 'POST', body: { question } }); setMsgs((m) => [...m, { role: 'bot', ...r, text: r.answer }]); }
    catch (e) { setMsgs((m) => [...m, { role: 'bot', text: e.message, error: true }]); }
    finally { setBusy(false); }
  };
  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader title="Smart MIS Assistant" subtitle="Natural-language, read-only questions answered from authorised database views" />
      <Card pad={false}>
        <div className="h-[calc(100vh-330px)] min-h-[380px] overflow-y-auto p-4 space-y-4 bg-slate-50/50">
          {msgs.map((m, i) => (
            <div key={i} className={cx('flex gap-3', m.role === 'user' && 'flex-row-reverse')}>
              <div className={cx('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', m.role === 'user' ? 'bg-slate-800 text-white' : 'bg-brand-600 text-white')}>{m.role === 'user' ? <User className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}</div>
              <div className={cx('max-w-[85%] rounded-xl px-3.5 py-2.5 text-[13.5px]', m.role === 'user' ? 'bg-slate-800 text-white' : m.error ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-white border border-slate-200 text-slate-800')}>
                {m.intent && <Badge tone="blue" className="mb-1.5">{m.intent}</Badge>}
                <div className="font-medium">{m.text}</div>
                {m.rows?.length > 0 && (
                  <div className="mt-2 max-h-72 overflow-auto border border-slate-100 rounded-lg">
                    <table className="text-[12px] w-full"><thead className="bg-slate-50 sticky top-0"><tr>{m.columns.map((c) => <th key={c} className="px-2 py-1.5 text-left font-semibold text-slate-500 whitespace-nowrap">{c.replace(/_/g, ' ')}</th>)}</tr></thead>
                      <tbody>{m.rows.map((r, k) => <tr key={k} className="border-t border-slate-100">{m.columns.map((c) => <td key={c} className="px-2 py-1 whitespace-nowrap">{typeof r[c] === 'number' && r[c] > 99999 ? pkr(r[c]) : /_at$|date|due/.test(c) && r[c] ? date(r[c]) : String(r[c] ?? '—')}</td>)}</tr>)}</tbody></table>
                  </div>
                )}
                {m.sql && <details className="mt-2"><summary className="text-[11px] text-brand-600 font-semibold cursor-pointer flex items-center gap-1"><Code2 className="h-3 w-3 inline" /> Show SQL</summary><pre className="mt-1 text-[11px] bg-slate-900 text-slate-100 rounded-lg p-2 whitespace-pre-wrap">{m.sql}{'\n'}-- params: {JSON.stringify(m.params)}</pre></details>}
              </div>
            </div>
          ))}
          {busy && <div className="text-[12px] text-slate-400 ml-11">Querying views…</div>}
          <div ref={end} />
        </div>
        <div className="border-t border-slate-100 p-3">
          <div className="flex flex-wrap gap-1.5 mb-2">{SUGGEST.map((s) => <button key={s} onClick={() => ask(s)} className="text-[11.5px] px-2 py-1 rounded-md bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-600">{s}</button>)}</div>
          <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Show available Kia Sportage in Lahore" /><Button variant="primary" icon={Send} loading={busy}>Ask</Button></form>
        </div>
      </Card>
    </div>
  );
}
