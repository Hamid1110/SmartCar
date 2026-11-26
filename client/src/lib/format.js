export const pkr = (n, { compact = false } = {}) => {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  if (compact) {
    const a = Math.abs(v);
    if (a >= 1e9) return `Rs ${(v / 1e9).toFixed(2)} Arb`;
    if (a >= 1e7) return `Rs ${(v / 1e7).toFixed(2)} Cr`;
    if (a >= 1e5) return `Rs ${(v / 1e5).toFixed(1)} Lac`;
  }
  return `Rs ${v.toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
};
export const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-PK', { maximumFractionDigits: 1 }));
export const dt = (d) => (d ? new Date(d).toLocaleString('en-PK', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const date = (d) => (d ? new Date(d).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-PK', { day: '2-digit', month: 'short' }) : '—');
export const ago = (d) => {
  if (!d) return '—';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  const f = s < 0 ? 'in ' : '';
  const a = Math.abs(s);
  const p = a < 60 ? `${Math.round(a)}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return s < 0 ? `${f}${p}` : `${p} ago`;
};
export const mins = (m) => (m === null || m === undefined ? '—' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} d`);
export const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
export const waLink = (phone, text = '') => `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
