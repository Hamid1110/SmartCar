import { useState } from 'react';
import { CarFront, ShieldCheck, Wrench, Landmark, Boxes, Loader2 } from 'lucide-react';
import { useAuth, useBrand } from '../lib/auth.jsx';

const DEMO = [
  { role: 'Administrator', email: 'admin@smartcar.pk', icon: ShieldCheck },
  { role: 'Sales Consultant', email: 'sales@smartcar.pk', icon: CarFront },
  { role: 'Workshop Manager', email: 'workshop@smartcar.pk', icon: Wrench },
  { role: 'Inventory Manager', email: 'inventory@smartcar.pk', icon: Boxes },
  { role: 'Finance Officer', email: 'finance@smartcar.pk', icon: Landmark },
];

export default function Login() {
  const { login } = useAuth();
  const brand = useBrand();
  const [email, setEmail] = useState('admin@smartcar.pk');
  const [password, setPassword] = useState('Smart@123');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    try { await login(email, password); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr] bg-white">
      <div className="hidden lg:flex flex-col justify-between bg-navy-900 text-white p-12 relative overflow-hidden">
        <div className="flex items-center gap-3">
          {brand.logo_data ? <img src={brand.logo_data} alt="" className="h-11 w-11 rounded-xl object-cover bg-white" /> : <div className="h-11 w-11 rounded-xl bg-brand-600 flex items-center justify-center font-extrabold">{brand.logo_text || 'SC'}</div>}
          <div><div className="font-extrabold tracking-wide text-lg">{brand.short_name || 'SMART CAR'}</div><div className="text-[11px] font-bold tracking-[0.2em] text-brand-500">ERP SYSTEM</div></div>
        </div>
        <div className="relative z-10 max-w-lg">
          <h1 className="text-4xl font-extrabold leading-tight">Showroom, workshop & finance —<br />one secure system.</h1>
          <p className="text-slate-400 mt-4 text-[15px] leading-relaxed">CNIC-locked PBO bookings, chassis-level row locking, maker-checker approvals, trigger-guarded parts stock and live branch inventory across Islamabad, Lahore and Karachi.</p>
          <div className="grid grid-cols-3 gap-3 mt-8">
            {[['5', 'Showrooms'], ['24', 'Models'], ['12', 'Modules']].map(([n, l]) => (
              <div key={l} className="rounded-xl bg-white/[0.05] p-4"><div className="text-2xl font-extrabold">{n}</div><div className="text-[12px] text-slate-400">{l}</div></div>
            ))}
          </div>
        </div>
        <div className="text-[12px] text-slate-500">{brand.company_name} · {brand.tagline} · UAN {brand.uan} · a Bunyyad product</div>
        <div className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-brand-600/10" />
        <div className="absolute right-24 top-24 h-40 w-40 rounded-full bg-brand-600/10" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="h-10 w-10 rounded-xl bg-brand-600 text-white flex items-center justify-center font-extrabold">SC</div>
            <div><div className="font-extrabold tracking-wide">SMART CAR</div><div className="text-[10px] font-bold tracking-[0.2em] text-brand-600">ERP SYSTEM</div></div>
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Sign in</h2>
          <p className="text-slate-500 text-[14px] mt-1">Use your Smart Car staff account.</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <label className="block"><span className="text-[12px] font-semibold text-slate-600">Email</span>
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required className="mt-1 w-full h-11 rounded-lg border border-slate-200 px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-500/30" /></label>
            <label className="block"><span className="text-[12px] font-semibold text-slate-600">Password</span>
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required className="mt-1 w-full h-11 rounded-lg border border-slate-200 px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-500/30" /></label>
            {err && <div className="text-[13px] text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</div>}
            <button disabled={busy} className="w-full h-11 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold text-[14px] flex items-center justify-center gap-2 disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}Sign in
            </button>
          </form>
          <div className="mt-8">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Demo accounts · password Smart@123</div>
            <div className="grid grid-cols-1 gap-1.5">
              {DEMO.map((d) => (
                <button key={d.email} onClick={() => { setEmail(d.email); setPassword('Smart@123'); }}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg border text-left ${email === d.email ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                  <d.icon className="h-4 w-4 text-brand-600" /><span className="text-[13px] font-semibold text-slate-800">{d.role}</span><span className="ml-auto text-[11.5px] text-slate-500">{d.email}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
