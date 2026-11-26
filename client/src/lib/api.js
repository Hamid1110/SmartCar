import { useCallback, useEffect, useRef, useState } from 'react';

const TOKEN_KEY = 'scm_token';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  let url = `/api${path}`;
  if (query) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/auth/login') {
    setToken(null);
    window.dispatchEvent(new Event('scm:logout'));
  }
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data;
}

export const download = (path) => {
  const sep = path.includes('?') ? '&' : '?';
  window.open(`/api${path}${sep}token=${encodeURIComponent(getToken() || '')}`, '_blank');
};

// ---------- real-time: one shared SSE connection, topic subscriptions -------
const listeners = new Set();
let es = null;
let connected = false;
const statusListeners = new Set();
export function startLive() {
  if (es || !getToken() || /^\/(invoice|receipt)\//.test(location.pathname)) return;
  es = new EventSource(`/api/events?token=${encodeURIComponent(getToken())}`);
  es.addEventListener('hello', () => { connected = true; statusListeners.forEach((f) => f(true)); });
  es.addEventListener('change', (e) => {
    try { const d = JSON.parse(e.data); listeners.forEach((fn) => fn(d.topics || [])); } catch { /* ignore */ }
  });
  es.onerror = () => { connected = false; statusListeners.forEach((f) => f(false)); };
}
export function stopLive() { es?.close(); es = null; connected = false; }
export function useLiveStatus() {
  const [s, setS] = useState(connected);
  useEffect(() => { statusListeners.add(setS); return () => statusListeners.delete(setS); }, []);
  return s;
}
export function useLive(topics, fn) {
  const ref = useRef(fn);
  ref.current = fn;
  const key = Array.isArray(topics) ? topics.join(',') : topics;
  useEffect(() => {
    const want = key.split(',');
    let t = null;
    const h = (got) => {
      if (got.some((x) => want.includes(x))) { clearTimeout(t); t = setTimeout(() => ref.current(), 350); }
    };
    listeners.add(h);
    return () => { listeners.delete(h); clearTimeout(t); };
  }, [key]);
}

/** Data hook: fetch + loading/error + live refresh on topics. */
export function useApi(path, query, { topics = [], skip = false } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!skip);
  const qkey = JSON.stringify(query || {});
  const seq = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (skip || !path) return;
    const my = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const d = await api(path, { query: query || undefined });
      if (my === seq.current) { setData(d); setError(null); }
    } catch (e) {
      if (my === seq.current) setError(e.message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, qkey, skip]);
  useEffect(() => { load(); }, [load]);
  useLive(topics.length ? topics : ['__none__'], () => load(true));
  return { data, error, loading, reload: load, setData };
}
